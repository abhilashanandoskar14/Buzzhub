import importlib.util
import json
import sys
import time
from decimal import Decimal
from pathlib import Path
from types import ModuleType
from unittest.mock import MagicMock

import pytest

SUB="00000000-0000-4000-8000-000000000001";TARGET="00000000-0000-4000-8000-000000000002";OP="00000000-0000-4000-8000-000000000003"
PROFILE={"entityType":"USER","status":"ACTIVE","role":"Administrator","teamId":"finserv","email":"admin@forbesadvisor.com","emailNormalized":"admin@forbesadvisor.com","fullName":"Admin"}

@pytest.fixture
def api(monkeypatch):
    for key,value in {"TABLE_NAME":"access","AUDIT_TABLE_NAME":"audit","USER_POOL_ID":"pool","CLIENT_ID":"client","JWT_ISSUER":"https://issuer"}.items():monkeypatch.setenv(key,value)
    fake=ModuleType("boto3");fake.resource=MagicMock();fake.client=MagicMock();monkeypatch.setitem(sys.modules,"boto3",fake)
    config=ModuleType("botocore.config");config.Config=MagicMock();monkeypatch.setitem(sys.modules,"botocore.config",config)
    exceptions=ModuleType("botocore.exceptions")
    class ClientError(Exception):
        def __init__(self,response=None,*args):self.response=response or {}
    exceptions.ClientError=ClientError;monkeypatch.setitem(sys.modules,"botocore.exceptions",exceptions)
    spec=importlib.util.spec_from_file_location("mfa_handler",Path(__file__).parents[2]/"lambda/mfa_management/handler.py")
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.access,module.audit,module.cognito=MagicMock(),MagicMock(),MagicMock()
    return module

def event(role="Administrators",iat=None,auth_time=None):
    now=int(time.time())
    claims={"sub":SUB,"token_use":"access","iss":"https://issuer","client_id":"client","cognito:groups":[role],"iat":iat or now,"auth_time":auth_time or now}
    return {"headers":{"authorization":"Bearer token"},"requestContext":{"authorizer":{"jwt":{"claims":claims}}}}

def configure_actor(api,profile=None):
    profile=dict(PROFILE if profile is None else profile)
    def get_item(**kwargs):
        return {"Item":profile} if kwargs["Key"]["SK"]=="PROFILE" else {"Item":{"teamId":"finserv","active":True}}
    api.access.get_item.side_effect=get_item
    api.cognito.get_user.return_value={"Username":"admin-name","UserAttributes":[{"Name":k,"Value":v} for k,v in {"sub":SUB,"email":"admin@forbesadvisor.com","email_verified":"true","custom:team_id":"finserv"}.items()]}

def test_active_consistent_administrator_is_derived_server_side(api):
    configure_actor(api)
    actor=api.auth(event())
    assert actor["sub"]==SUB and actor["role"]=="Administrator" and actor["username"]=="admin-name"

@pytest.mark.parametrize("claim", ["[Administrators]", '["Administrators"]', ["Administrators"]])
def test_self_change_accepts_actual_single_group_claim_forms_before_creating_operation(api,claim):
    configure_actor(api)
    api.target_by_sub=MagicMock(return_value=(PROFILE,{},"admin-name"))
    request=event();request["requestContext"]["authorizer"]["jwt"]["claims"]["cognito:groups"]=claim
    request.update(routeKey="POST /app/mfa/self-change",body=json.dumps({"targetUserId":SUB,"reason":"DEVICE_REPLACEMENT"}))
    response=api.lambda_handler(request,None)
    assert response["statusCode"]==200
    assert json.loads(response["body"])["operationId"]
    api.access.put_item.assert_called_once()
    api.cognito.admin_initiate_auth.assert_not_called()

@pytest.mark.parametrize("claim", ["[Administrators,AssistantManagers]", "[Administrators", "[]"])
def test_self_change_rejects_ambiguous_or_malformed_group_claims(api,claim):
    configure_actor(api)
    request=event();request["requestContext"]["authorizer"]["jwt"]["claims"]["cognito:groups"]=claim
    request.update(routeKey="POST /app/mfa/self-change",body=json.dumps({"targetUserId":SUB,"reason":"DEVICE_REPLACEMENT"}))
    response=api.lambda_handler(request,None)
    assert response["statusCode"]==403
    assert json.loads(response["body"])["code"]=="PROFILE_INCONSISTENT"
    api.access.put_item.assert_not_called()

@pytest.mark.parametrize("change,group",[({"status":"INACTIVE"},"Administrators"),({"role":"AssistantManager"},"Administrators"),({},"AssistantManagers")])
def test_inactive_and_role_group_mismatch_are_rejected(api,change,group):
    configure_actor(api,{**PROFILE,**change})
    with pytest.raises(api.Reject):api.auth(event(group))

def test_stale_session_and_replacement_required_block_normal_access(api):
    cutoff=int(time.time())
    configure_actor(api,{**PROFILE,"sessionValidAfter":cutoff})
    with pytest.raises(api.Reject) as stale:api.auth(event(iat=cutoff+30,auth_time=cutoff-30));assert stale.value.code=="STALE_SESSION"
    configure_actor(api,{**PROFILE,"mfaReplacementRequired":True,"mfaOperationId":OP,"mfaRecoveryState":"REENROLLMENT_REQUIRED"})
    with pytest.raises(api.Reject) as blocked:api.auth(event());assert blocked.value.code=="MFA_REPLACEMENT_REQUIRED"
    assert api.auth(event(),True)["sub"]==SUB

def test_password_only_step_up_is_rejected(api):
    api.access.get_item.return_value={"Item":{"actorUserId":SUB,"phase":"CREATED","expiresAt":int(time.time())+60}}
    api.cognito.admin_initiate_auth.return_value={"AuthenticationResult":{"AccessToken":"not-enough"}}
    with pytest.raises(api.Reject) as rejected:api.step_start({"body":json.dumps({"password":"synthetic"})},{"sub":SUB,"username":"admin"},OP)
    assert rejected.value.code=="MFA_CHALLENGE_REQUIRED"

def test_step_up_uses_valid_cognito_request_shape_and_stores_challenge_hash(api):
    api.access.get_item.return_value={"Item":{"actorUserId":SUB,"phase":"CREATED","expiresAt":int(time.time())+60}}
    api.cognito.admin_initiate_auth.return_value={"ChallengeName":"SOFTWARE_TOKEN_MFA","Session":"synthetic-session"}
    result=api.step_start({"body":json.dumps({"password":"synthetic-password"})},{"sub":SUB,"username":"admin-name"},OP)
    assert result["session"]=="synthetic-session"
    request=api.cognito.admin_initiate_auth.call_args.kwargs
    assert request["AuthFlow"]=="ADMIN_USER_PASSWORD_AUTH"
    assert set(request)=={"UserPoolId","ClientId","AuthFlow","AuthParameters"}
    assert api.access.update_item.call_args.kwargs["ExpressionAttributeValues"][":h"]==api.hashlib.sha256(b"synthetic-session").hexdigest()

def test_step_up_route_serializes_dynamodb_expiry_after_challenge_creation(api):
    api.auth=MagicMock(return_value={"sub":SUB,"username":"admin-name","role":"Administrator"})
    api.access.get_item.return_value={"Item":{"actorUserId":SUB,"phase":"CREATED","expiresAt":Decimal(int(time.time())+60)}}
    api.cognito.admin_initiate_auth.return_value={"ChallengeName":"SOFTWARE_TOKEN_MFA","Session":"synthetic-session"}
    request={"routeKey":"POST /app/mfa/operations/{operationId}/step-up/start","pathParameters":{"operationId":OP},"body":json.dumps({"password":"synthetic-password"})}
    response=api.lambda_handler(request,None)
    assert response["statusCode"]==200
    assert isinstance(json.loads(response["body"])["expiresAt"],int)
    api.access.update_item.assert_called_once()

def test_self_change_to_current_authenticator_prompt_with_dynamodb_round_trip(api):
    cutoff=int(time.time())-10
    completed_profile={**PROFILE,"sessionValidAfter":Decimal(cutoff)}
    configure_actor(api,completed_profile)
    operation_records={}
    original_get_item=api.access.get_item.side_effect
    def get_item(**kwargs):
        key=kwargs["Key"]
        if key["PK"].startswith("MFAOP#"):
            return {"Item":operation_records.get(key["PK"])}
        return original_get_item(**kwargs)
    def put_item(**kwargs):
        item=dict(kwargs["Item"])
        item["expiresAt"]=Decimal(item["expiresAt"])
        operation_records[item["PK"]]=item
    api.access.get_item.side_effect=get_item
    api.access.put_item.side_effect=put_item
    api.target_by_sub=MagicMock(return_value=(completed_profile,{},"admin-name"))
    api.cognito.admin_initiate_auth.return_value={"ChallengeName":"SOFTWARE_TOKEN_MFA","Session":"synthetic-session"}
    request=event(iat=cutoff+2,auth_time=cutoff+1);request["requestContext"]["authorizer"]["jwt"]["claims"]["cognito:groups"]="[Administrators]"
    request.update(routeKey="POST /app/mfa/self-change",body=json.dumps({"targetUserId":SUB,"reason":"DEVICE_REPLACEMENT"}))
    created=api.lambda_handler(request,None)
    assert created["statusCode"]==200
    operation_id=json.loads(created["body"])["operationId"]
    request.update(routeKey="POST /app/mfa/operations/{operationId}/step-up/start",pathParameters={"operationId":operation_id},body=json.dumps({"password":"synthetic-password"}))
    challenge=api.lambda_handler(request,None)
    assert challenge["statusCode"]==200
    assert json.loads(challenge["body"])["session"]=="synthetic-session"
    assert isinstance(json.loads(challenge["body"])["expiresAt"],int)
    created_state=next(iter(operation_records.values()))
    assert created_state["previousSessionCutoffPresent"] is True
    assert created_state["previousSessionValidAfter"]==cutoff
    api.access.update_item.assert_called_once()
    api.audit.put_item.assert_not_called()

@pytest.mark.parametrize("invalid", [Decimal("123.5"), -1, True, "123"])
def test_session_cutoff_snapshot_accepts_only_exact_nonnegative_dynamodb_numbers(api,invalid):
    assert api.session_cutoff_snapshot({"sessionValidAfter":Decimal("123")})==(True,123)
    with pytest.raises(api.Reject) as rejected:
        api.session_cutoff_snapshot({"sessionValidAfter":invalid})
    assert rejected.value.code=="TARGET_INELIGIBLE"

@pytest.mark.parametrize("expiry", [None, "unexpected", Decimal("123.5"), True])
def test_malformed_operation_expiry_fails_closed(api,expiry):
    api.access.get_item.return_value={"Item":{"actorUserId":SUB,"phase":"CREATED","expiresAt":expiry}}
    with pytest.raises(api.Reject) as rejected:
        api.get_op(OP)
    assert rejected.value.code=="INVALID_OPERATION"
    api.cognito.admin_initiate_auth.assert_not_called()

def test_step_up_requires_actual_totp_challenge_and_binds_returned_identity(api):
    digest=api.hashlib.sha256(b"session").hexdigest()
    api.access.get_item.return_value={"Item":{"actorUserId":SUB,"phase":"CHALLENGE","sessionHash":digest,"attempts":0,"expiresAt":int(time.time())+60}}
    api.cognito.admin_respond_to_auth_challenge.return_value={"AuthenticationResult":{"AccessToken":"verified-access","RefreshToken":"short-lived-refresh"}}
    api.cognito.get_user.return_value={"UserAttributes":[{"Name":"sub","Value":SUB}]}
    result=api.step_complete({"body":json.dumps({"session":"session","code":"123456"})},{"sub":SUB,"username":"admin-name"},OP)
    assert len(result["approval"])>=20
    call=api.cognito.admin_respond_to_auth_challenge.call_args.kwargs
    assert call["ChallengeName"]=="SOFTWARE_TOKEN_MFA" and call["ChallengeResponses"]["USERNAME"]=="admin-name"
    api.cognito.revoke_token.assert_called_once_with(Token="short-lived-refresh",ClientId="client")

def test_wrong_actor_session_and_replay_are_rejected(api):
    digest=api.hashlib.sha256(b"session").hexdigest();approval=api.hashlib.sha256(b"approval").hexdigest()
    api.access.get_item.return_value={"Item":{"actorUserId":SUB,"targetUserId":TARGET,"operation":"ADMIN_RESET","phase":"APPROVED","approvalHash":approval,"expiresAt":int(time.time())+60}}
    with pytest.raises(api.Reject):api.execute_reset({"body":json.dumps({"approval":"wrong"})},{"sub":SUB,"role":"Administrator"},OP)
    api.access.get_item.return_value={"Item":{"actorUserId":"other","phase":"CHALLENGE","sessionHash":digest,"expiresAt":int(time.time())+60}}
    with pytest.raises(api.Reject):api.step_complete({"body":json.dumps({"session":"session","code":"123456"})},{"sub":SUB,"username":"admin"},OP)

def test_self_reset_endpoint_cannot_target_actor(api):
    configure_actor(api)
    with pytest.raises(api.Reject) as rejected:api.create_op({"body":json.dumps({"targetUserId":SUB,"reason":"DEVICE_REPLACEMENT"})},{"sub":SUB,"role":"Administrator"})
    assert rejected.value.code=="USE_SELF_CHANGE"

def test_no_sensitive_values_are_emitted_by_safe_error_boundary(api):
    result=api.lambda_handler({"routeKey":"POST /app/admin/mfa/resets","body":json.dumps({"password":"secret","code":"123456"})},None)
    serialized=json.dumps(result)
    assert "secret" not in serialized and "123456" not in serialized and json.loads(result["body"])["code"] in {"UNAUTHORIZED","SERVICE_UNAVAILABLE"}

def test_internal_error_log_contains_only_safe_exception_metadata(api,capsys):
    api.auth=MagicMock(side_effect=RuntimeError("synthetic-password synthetic-session"))
    response=api.lambda_handler({"routeKey":"POST /app/mfa/self-change","body":"synthetic-code"},None)
    output=capsys.readouterr().out
    assert response["statusCode"]==503
    assert json.loads(response["body"])["code"]=="SERVICE_UNAVAILABLE"
    assert json.loads(output)=={"event":"MFA_INTERNAL_ERROR","exceptionType":"RuntimeError","awsCode":None}
    assert "synthetic-password" not in output and "synthetic-session" not in output and "synthetic-code" not in output

def approved_state(api):
    approval="synthetic-approval-value-long-enough"
    return approval,{"actorUserId":SUB,"targetUserId":TARGET,"targetUsername":"target-name","operation":"ADMIN_RESET","phase":"APPROVED","approvalHash":api.hashlib.sha256(approval.encode()).hexdigest(),"reason":"DEVICE_REPLACEMENT","previousSessionCutoffPresent":False,"previousSessionValidAfter":0,"expiresAt":int(time.time())+60}

def test_audit_intent_failure_stops_before_any_cognito_mutation(api):
    approval,state=approved_state(api);api.access.get_item.return_value={"Item":state};api.target_by_sub=MagicMock(return_value=(PROFILE, {}, "target-name"));api.audit.put_item.side_effect=RuntimeError("synthetic audit failure")
    with pytest.raises(RuntimeError):api.execute_reset({"body":json.dumps({"approval":approval})},{"sub":SUB,"role":"Administrator"},OP)
    api.cognito.admin_user_global_sign_out.assert_not_called();api.cognito.admin_delete_software_token.assert_not_called()

def test_partial_cognito_failure_reports_reconciliation_and_does_not_retry_delete(api):
    approval,state=approved_state(api);api.access.get_item.return_value={"Item":state};api.target_by_sub=MagicMock(return_value=(PROFILE, {}, "target-name"));api.cognito.admin_user_global_sign_out.side_effect=RuntimeError("synthetic partial")
    with pytest.raises(api.Reject) as rejected:api.execute_reset({"body":json.dumps({"approval":approval})},{"sub":SUB,"role":"Administrator"},OP)
    assert rejected.value.code=="RECONCILIATION_REQUIRED";api.cognito.admin_delete_software_token.assert_not_called()
    assert any(call.kwargs["Item"]["eventType"]=="MFA_RESET_PARTIAL" for call in api.audit.put_item.call_args_list)

def test_stale_approved_reset_cannot_remove_newly_enrolled_token(api):
    approval,state=approved_state(api);api.access.get_item.return_value={"Item":state}
    api.target_by_sub=MagicMock(return_value=({"sessionValidAfter":int(time.time())},{},"target-name"))
    with pytest.raises(api.Reject) as rejected:api.execute_reset({"body":json.dumps({"approval":approval})},{"sub":SUB,"role":"Administrator"},OP)
    assert rejected.value.code=="TARGET_STATE_CHANGED"
    api.audit.put_item.assert_not_called();api.access.update_item.assert_not_called()
    api.cognito.admin_delete_software_token.assert_not_called()

def test_concurrent_target_change_cannot_be_overwritten_by_reset(api):
    approval,state=approved_state(api);api.access.get_item.return_value={"Item":state}
    api.target_by_sub=MagicMock(return_value=(PROFILE, {}, "target-name"))
    api.access.update_item.side_effect=api.ClientError({"Error":{"Code":"ConditionalCheckFailedException"}},"UpdateItem")
    with pytest.raises(api.Reject) as rejected:api.execute_reset({"body":json.dumps({"approval":approval})},{"sub":SUB,"role":"Administrator"},OP)
    assert rejected.value.code=="TARGET_STATE_CHANGED"
    condition=api.access.update_item.call_args.kwargs["ConditionExpression"]
    assert "attribute_not_exists(mfaReplacementRequired)" in condition
    assert "attribute_not_exists(sessionValidAfter)" in condition
    assert "attribute_exists(PK)" in condition and "#rl=:role" in condition
    assert any(call.kwargs["Item"]["outcome"]=="DENIED" for call in api.audit.put_item.call_args_list)
    api.cognito.admin_user_global_sign_out.assert_not_called()
    api.cognito.admin_delete_software_token.assert_not_called()

def test_browser_cannot_forge_enrollment_completion(api):
    actor={"sub":TARGET,"username":"target-name","profile":{"mfaReplacementRequired":True,"mfaOperationId":OP,"mfaRecoveryState":"REENROLLMENT_REQUIRED"}}
    api.cognito.admin_get_user.return_value={"UserMFASettingList":[]}
    with pytest.raises(api.Reject) as rejected:api.recovery_complete({},actor)
    assert rejected.value.code=="ENROLLMENT_NOT_VERIFIED";api.access.update_item.assert_not_called()

def test_partial_reset_state_cannot_be_cleared_as_completed_enrollment(api):
    actor={"sub":TARGET,"username":"target-name","profile":{"mfaReplacementRequired":True,"mfaOperationId":OP,"mfaRecoveryState":"RESET_PENDING"}}
    api.cognito.admin_get_user.return_value={"UserMFASettingList":["SOFTWARE_TOKEN_MFA"]}
    with pytest.raises(api.Reject) as rejected:api.recovery_complete({},actor)
    assert rejected.value.code=="NO_RECOVERY";api.access.update_item.assert_not_called()

def self_change_state(api):
    return {"actorUserId":SUB,"targetUserId":SUB,"targetUsername":"admin-name","operation":"SELF_CHANGE","phase":"ASSOCIATED","previousSessionValidAfter":7,"reason":"DEVICE_REPLACEMENT","expiresAt":int(time.time())+60}

def test_self_change_verifies_without_deleting_existing_token_and_requires_fresh_sign_in(api):
    api.access.get_item.return_value={"Item":self_change_state(api)}
    api.cognito.verify_software_token.return_value={"Status":"SUCCESS"}
    result=api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert result=={"status":"FRESH_SIGN_IN_REQUIRED"}
    api.cognito.admin_delete_software_token.assert_not_called()
    api.cognito.set_user_mfa_preference.assert_called_once()
    api.cognito.admin_user_global_sign_out.assert_called_once()
    updates=[call.kwargs for call in api.access.update_item.call_args_list if call.kwargs["Key"].get("PK")==f"USER#{SUB}"]
    assert updates[0]["ExpressionAttributeValues"][":s"]=="RESET_PENDING"
    assert updates[1]["ExpressionAttributeValues"][":s"]=="FRESH_SIGN_IN_REQUIRED"

def test_known_invalid_replacement_code_restores_preverification_state(api):
    api.access.get_item.return_value={"Item":self_change_state(api)}
    api.cognito.verify_software_token.side_effect=api.ClientError({"Error":{"Code":"CodeMismatchException"}},"VerifySoftwareToken")
    with pytest.raises(api.Reject) as rejected:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert rejected.value.code=="VERIFICATION_FAILED"
    profile_updates=[call.kwargs for call in api.access.update_item.call_args_list if call.kwargs["Key"].get("PK")==f"USER#{SUB}"]
    assert profile_updates[-1]["ExpressionAttributeValues"][":n"]==7
    assert "REMOVE mfaReplacementRequired" in profile_updates[-1]["UpdateExpression"]
    api.cognito.admin_user_global_sign_out.assert_not_called()

def test_post_verification_failure_remains_restricted_for_reconciliation(api):
    api.access.get_item.return_value={"Item":self_change_state(api)}
    api.cognito.verify_software_token.return_value={"Status":"SUCCESS"}
    api.cognito.set_user_mfa_preference.side_effect=RuntimeError("synthetic later failure")
    with pytest.raises(api.Reject) as rejected:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert rejected.value.code=="RECONCILIATION_REQUIRED"
    profile_updates=[call.kwargs for call in api.access.update_item.call_args_list if call.kwargs["Key"].get("PK")==f"USER#{SUB}"]
    assert len(profile_updates)==1 and profile_updates[0]["ExpressionAttributeValues"][":s"]=="RESET_PENDING"
    assert any(call.kwargs["Item"]["eventType"]=="MFA_SELF_REPLACEMENT_PARTIAL" for call in api.audit.put_item.call_args_list)
    api.cognito.admin_delete_software_token.assert_not_called()

def test_durable_intent_and_both_state_claims_precede_cognito_verification(api):
    timeline=[];api.access.get_item.return_value={"Item":self_change_state(api)}
    api.audit.put_item.side_effect=lambda **kwargs:timeline.append(("audit",kwargs["Item"]["eventType"],kwargs["Item"]["outcome"]))
    api.access.update_item.side_effect=lambda **kwargs:timeline.append(("ddb",kwargs["Key"]["PK"],kwargs.get("ExpressionAttributeValues",{}).get(":s") or kwargs.get("ExpressionAttributeValues",{}).get(":p")))
    api.cognito.verify_software_token.side_effect=lambda **kwargs:(timeline.append(("cognito","verify")) or {"Status":"SUCCESS"})
    api.cognito.set_user_mfa_preference.side_effect=lambda **kwargs:timeline.append(("cognito","preference"))
    api.cognito.admin_user_global_sign_out.side_effect=lambda **kwargs:timeline.append(("cognito","signout"))
    api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    verify_index=timeline.index(("cognito","verify"))
    assert timeline.index(("audit","MFA_SELF_REPLACEMENT_VERIFY_REQUESTED","PENDING"))<verify_index
    assert timeline.index(("ddb",f"USER#{SUB}","RESET_PENDING"))<verify_index
    assert timeline.index(("ddb",f"MFAOP#{OP}","VERIFYING"))<verify_index

@pytest.mark.parametrize("failed_update",[1,2])
def test_failure_to_record_profile_or_operation_state_prevents_cognito_mutation(api,failed_update):
    api.access.get_item.return_value={"Item":self_change_state(api)};calls=0
    def update(**kwargs):
        nonlocal calls;calls+=1
        if calls==failed_update:raise RuntimeError("synthetic state write failure")
    api.access.update_item.side_effect=update
    with pytest.raises((RuntimeError,api.Reject)):
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    api.cognito.verify_software_token.assert_not_called()

def test_conflicting_operation_cannot_claim_already_restricted_profile(api):
    api.access.get_item.return_value={"Item":self_change_state(api)}
    api.access.update_item.side_effect=api.ClientError({"Error":{"Code":"ConditionalCheckFailedException"}},"UpdateItem")
    with pytest.raises(api.ClientError):
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    profile_call=api.access.update_item.call_args.kwargs
    assert "attribute_not_exists(mfaReplacementRequired)" in profile_call["ConditionExpression"]
    api.cognito.verify_software_token.assert_not_called()

@pytest.mark.parametrize("error_code",["ExpiredCodeException","EnableSoftwareTokenMFAException","TooManyRequestsException","NotAuthorizedException","InternalErrorException"])
def test_nondefinitive_cognito_errors_remain_fail_closed(api,error_code):
    api.access.get_item.return_value={"Item":self_change_state(api)}
    api.cognito.verify_software_token.side_effect=api.ClientError({"Error":{"Code":error_code}},"VerifySoftwareToken")
    with pytest.raises(api.Reject) as rejected:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert rejected.value.code=="RECONCILIATION_REQUIRED"
    profile_updates=[call.kwargs for call in api.access.update_item.call_args_list if call.kwargs["Key"].get("PK")==f"USER#{SUB}"]
    assert len(profile_updates)==1 and "REMOVE" not in profile_updates[0]["UpdateExpression"]

@pytest.mark.parametrize("failure",[TimeoutError("synthetic timeout"),ConnectionError("synthetic connection failure")])
def test_transport_uncertainty_remains_fail_closed(api,failure):
    api.access.get_item.return_value={"Item":self_change_state(api)};api.cognito.verify_software_token.side_effect=failure
    with pytest.raises(api.Reject) as rejected:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert rejected.value.code=="RECONCILIATION_REQUIRED"
    assert any(call.kwargs["Item"]["eventType"]=="MFA_SELF_REPLACEMENT_PARTIAL" for call in api.audit.put_item.call_args_list)

def test_self_change_audit_intent_failure_stops_before_cognito(api):
    api.access.get_item.return_value={"Item":self_change_state(api)};api.audit.put_item.side_effect=RuntimeError("synthetic audit failure")
    with pytest.raises(RuntimeError):
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    api.access.update_item.assert_not_called();api.cognito.verify_software_token.assert_not_called()

@pytest.mark.parametrize("failure_stage",["profile_finalize","success_audit","global_signout"])
def test_failures_after_cognito_success_never_report_success_or_restore_old_state(api,failure_stage):
    api.access.get_item.return_value={"Item":self_change_state(api)};api.cognito.verify_software_token.return_value={"Status":"SUCCESS"}
    if failure_stage=="profile_finalize":
        calls=0
        def update(**kwargs):
            nonlocal calls;calls+=1
            if calls==4:raise RuntimeError("synthetic profile finalization failure")
        api.access.update_item.side_effect=update
    elif failure_stage=="success_audit":
        def audit(**kwargs):
            if kwargs["Item"]["eventType"]=="MFA_SELF_REPLACEMENT_VERIFIED":raise RuntimeError("synthetic success audit failure")
        api.audit.put_item.side_effect=audit
    else:api.cognito.admin_user_global_sign_out.side_effect=RuntimeError("synthetic signout failure")
    with pytest.raises(api.Reject) as rejected:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert rejected.value.code=="RECONCILIATION_REQUIRED"
    profile_updates=[call.kwargs for call in api.access.update_item.call_args_list if call.kwargs["Key"].get("PK")==f"USER#{SUB}"]
    assert profile_updates and all("REMOVE mfaReplacementRequired" not in call["UpdateExpression"] for call in profile_updates)
    assert api.cognito.verify_software_token.call_count==1

def test_explicit_error_status_is_definitive_and_rolls_back(api):
    api.access.get_item.return_value={"Item":self_change_state(api)};api.cognito.verify_software_token.return_value={"Status":"ERROR"}
    with pytest.raises(api.Reject) as rejected:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert rejected.value.code=="VERIFICATION_FAILED"
    assert "REMOVE mfaReplacementRequired" in api.access.update_item.call_args_list[-2].kwargs["UpdateExpression"]

def test_replay_and_expired_operation_cannot_verify_again(api):
    state=self_change_state(api);state["phase"]="VERIFIED";api.access.get_item.return_value={"Item":state}
    with pytest.raises(api.Reject) as replay:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert replay.value.code=="INVALID_OPERATION";api.cognito.verify_software_token.assert_not_called()
    state["phase"]="ASSOCIATED";state["expiresAt"]=int(time.time())-1;api.access.get_item.return_value={"Item":state}
    with pytest.raises(api.Reject) as expired:
        api.self_verify({"body":json.dumps({"code":"123456"})},{"sub":SUB,"username":"admin-name","role":"Administrator","token":"opaque"},OP)
    assert expired.value.code=="STEP_UP_EXPIRED";api.cognito.verify_software_token.assert_not_called()

@pytest.mark.parametrize("claim_value",[None,"not-a-timestamp"])
def test_missing_or_malformed_auth_time_never_falls_back_to_iat(api,claim_value):
    cutoff=int(time.time());configure_actor(api,{**PROFILE,"sessionValidAfter":cutoff})
    request=event(iat=cutoff+60,auth_time=cutoff+1);claims=request["requestContext"]["authorizer"]["jwt"]["claims"]
    if claim_value is None:claims.pop("auth_time")
    else:claims["auth_time"]=claim_value
    with pytest.raises(api.Reject) as rejected:api.auth(request,True)
    assert rejected.value.code in {"STALE_SESSION","PROFILE_INCONSISTENT"}

def test_recovery_completion_requires_authentication_after_cutoff(api):
    cutoff=int(time.time());profile={**PROFILE,"sessionValidAfter":cutoff,"mfaReplacementRequired":True,"mfaOperationId":OP,"mfaRecoveryState":"FRESH_SIGN_IN_REQUIRED"};configure_actor(api,profile)
    with pytest.raises(api.Reject) as same_second:api.auth(event(iat=cutoff+1,auth_time=cutoff),True)
    assert same_second.value.code=="STALE_SESSION"
    assert api.auth(event(iat=cutoff+2,auth_time=cutoff+1),True)["sub"]==SUB
