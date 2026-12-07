import base64
import importlib.util
import json
import sys
import time
from copy import deepcopy
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import MagicMock

import pytest

SUB = "00000000-0000-4000-8000-000000000001"
PROFILE = {"entityType": "USER", "status": "ACTIVE", "role": "AssistantManager",
           "teamId": "finserv", "email": "synthetic@forbesadvisor.com",
           "emailNormalized": "synthetic@forbesadvisor.com", "fullName": "Synthetic User"}


@pytest.fixture
def api(monkeypatch):
    for name, value in {"TABLE_NAME": "access", "AUDIT_TABLE_NAME": "audit", "JWT_ISSUER": "https://issuer.invalid/pool",
                        "CLIENT_ID": "synthetic-client", "HANDLER_MODE": "session"}.items():
        monkeypatch.setenv(name, value)
    fake = ModuleType("boto3")
    fake.resource = MagicMock()
    fake.client = MagicMock()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    fake_config = ModuleType("botocore.config")
    fake_config.Config = MagicMock()
    monkeypatch.setitem(sys.modules, "botocore.config", fake_config)
    spec = importlib.util.spec_from_file_location("app_handler", Path(__file__).parents[2] / "lambda/app_api/handler.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.access, module.audit, module.cognito = MagicMock(), MagicMock(), MagicMock()
    module.access.get_item.side_effect = lambda **kwargs: {"Item": deepcopy(PROFILE) if kwargs["Key"]["SK"] == "PROFILE"
                                                        else {"teamId": "finserv", "active": True}}
    module.cognito.get_user.return_value = {"UserAttributes": [{"Name": key, "Value": value} for key, value in {
        "sub": SUB, "email": "Synthetic@forbesadvisor.com", "email_verified": "true", "custom:team_id": "finserv",
    }.items()]}
    return module


def event(route="GET /app/me", **changes):
    result = {"routeKey": route, "headers": {"authorization": "Bearer synthetic-not-a-token", "content-type": "application/json"},
              "requestContext": {"authorizer": {"jwt": {"claims": {
                  "sub": SUB, "token_use": "access", "iss": "https://issuer.invalid/pool", "client_id": "synthetic-client",
                  "cognito:groups": "[AssistantManagers]",
              }}}}}
    result.update(changes)
    return result


def invoke(api, request):
    result = api.lambda_handler(request, SimpleNamespace(aws_request_id="synthetic-request"))
    return result["statusCode"], json.loads(result["body"])


def last_audit(api):
    return api.audit.put_item.call_args.kwargs["Item"]


def make_admin(api, request, monkeypatch):
    original = api.access.get_item.side_effect
    def lookup(**kwargs):
        result = original(**kwargs)
        if kwargs["Key"]["SK"] == "PROFILE":
            result["Item"]["role"] = "Administrator"
        return result
    api.access.get_item.side_effect = lookup
    request["requestContext"]["authorizer"]["jwt"]["claims"]["cognito:groups"] = '["Administrators"]'
    monkeypatch.setenv("HANDLER_MODE", "history")


def test_profile_is_authoritative_and_minimal(api):
    status, body = invoke(api, event(body=json.dumps({"role": "Administrator"})))
    assert status == 200
    assert set(body) == {"userId", "fullName", "email", "teamId", "role", "mfaReplacementRequired", "mfaRecoveryState", "permissions"}
    assert body["mfaReplacementRequired"] is False
    assert body["mfaRecoveryState"] is None
    assert body["permissions"] == {"projectScope": "team", "canReadAudit": False}
    assert all(call.kwargs["ConsistentRead"] for call in api.access.get_item.call_args_list)
    record = last_audit(api)
    assert record["actorUserId"] == SUB and record["actorRole"] == "AssistantManager"
    assert record["expiresAt"] - int(time.time()) in (365 * 86400, 365 * 86400 - 1)
    assert record["GSI1PK"] == "AUDIT"


def test_replacement_required_profile_can_read_only_its_recovery_profile(api):
    original = api.access.get_item.side_effect
    def lookup(**kwargs):
        result = original(**kwargs)
        if kwargs["Key"]["SK"] == "PROFILE": result["Item"].update(mfaReplacementRequired=True,mfaOperationId="00000000-0000-4000-8000-000000000002",mfaRecoveryState="REENROLLMENT_REQUIRED")
        return result
    api.access.get_item.side_effect = lookup
    status, body = invoke(api, event())
    assert status == 200 and body["mfaReplacementRequired"] is True
    request = event(body=json.dumps({"eventType":"PAGE_VIEW","route":"/","metadata":{}})); request["routeKey"] = "POST /app/audit/events"
    assert invoke(api, request)[0] == 403


@pytest.mark.parametrize("auth_time",["old",None,"malformed","same"])
def test_refreshed_or_invalid_auth_time_cannot_bypass_fresh_sign_in_cutoff(api,auth_time):
    cutoff=int(time.time())
    original=api.access.get_item.side_effect
    def lookup(**kwargs):
        result=original(**kwargs)
        if kwargs["Key"]["SK"]=="PROFILE": result["Item"].update(sessionValidAfter=cutoff)
        return result
    api.access.get_item.side_effect=lookup
    request=event();claims=request["requestContext"]["authorizer"]["jwt"]["claims"];claims["iat"]=cutoff+30
    if auth_time=="old":claims["auth_time"]=cutoff-30
    elif auth_time=="malformed":claims["auth_time"]="not-a-timestamp"
    elif auth_time=="same":claims["auth_time"]=cutoff
    status,body=invoke(api,request)
    assert status in (401,403) and body["code"] in {"STALE_SESSION","PROFILE_INCONSISTENT"}


@pytest.mark.parametrize("claim,value", [("sub", "bad"), ("token_use", "id"), ("iss", "other"), ("client_id", "other"),
                                        ("cognito:groups", "Administrators"), ("cognito:groups", []),
                                        ("cognito:groups", ["AssistantManagers", "Administrators"])])
def test_claim_mismatch_denied_and_audited(api, claim, value):
    request = event()
    request["requestContext"]["authorizer"]["jwt"]["claims"][claim] = value
    status, _ = invoke(api, request)
    assert status in (401, 403)
    assert last_audit(api)["eventType"] == "API_REQUEST_DENIED"


@pytest.mark.parametrize("field,value", [("status", "INACTIVE"), ("email", "other@forbesadvisor.com"),
    ("emailNormalized", "Synthetic@forbesadvisor.com"), ("role", "Unknown"), ("role", "Administrator"),
    ("teamId", "smb"), ("entityType", "TEAM"), ("fullName", "")])
def test_profile_mismatches_fail_closed(api, field, value):
    profile = {**PROFILE, field: value}
    api.access.get_item.return_value = {"Item": profile}
    api.access.get_item.side_effect = None
    status, body = invoke(api, event())
    assert status == 403
    assert body["code"] == ("PROFILE_INACTIVE" if field == "status" else "PROFILE_INCONSISTENT")
    assert last_audit(api)["outcome"] == "DENIED"


def test_missing_profile_and_inactive_team(api):
    api.access.get_item.side_effect = None
    api.access.get_item.return_value = {}
    assert invoke(api, event())[0] == 403
    api.access.get_item.side_effect = [{"Item": PROFILE}, {"Item": {"teamId": "finserv", "active": False}}]
    assert invoke(api, event())[0] == 403


@pytest.mark.parametrize("attribute,value", [("sub", "different"), ("email_verified", "false"),
                                            ("email", "synthetic@unapproved.invalid"), ("custom:team_id", "home")])
def test_cognito_attribute_mismatch(api, attribute, value):
    for item in api.cognito.get_user.return_value["UserAttributes"]:
        if item["Name"] == attribute:
            item["Value"] = value
    assert invoke(api, event())[0] == 403


@pytest.mark.parametrize("dependency", ["access", "cognito", "audit"])
def test_dependency_failure_never_leaks_or_grants_access(api, dependency, capsys):
    client = getattr(api, dependency)
    method = {"access": "get_item", "cognito": "get_user", "audit": "put_item"}[dependency]
    getattr(client, method).side_effect = RuntimeError("synthetic-sensitive-error-payload")
    status, body = invoke(api, event())
    assert status == 503 and body == {"code": "SERVICE_UNAVAILABLE"}
    assert not capsys.readouterr().out


def test_denial_audit_failure_is_503(api):
    api.audit.put_item.side_effect = RuntimeError()
    assert invoke(api, event(requestContext={}))[0] == 503


def test_telemetry_is_reported_not_authoritative(api):
    data = {"eventType": "PAGE_VIEW", "route": "/projects", "metadata": {}}
    assert invoke(api, event("POST /app/audit/events", body=json.dumps(data)))[0] == 202
    record = last_audit(api)
    assert record["metadata"] == {"route": "/projects", "source": "CLIENT_REPORTED"}
    assert record["outcome"] == "REPORTED" and record["requestId"] == "synthetic-request"
    assert not {"password", "token", "email", "rawBody"} & set(record)


@pytest.mark.parametrize("change", [{"eventType": "AUTH_LOGIN_SUCCEEDED"}, {"eventType": "TAB_VIEW"},
    {"route": "/projects?q=private"}, {"route": "/not-approved"}, {"metadata": {"search": "private"}},
    {"metadata": {"count": 1}}, {"userId": SUB}, {"role": "Administrator"}, {"teamId": "home"},
    {"timestamp": "2026-01-01"}, {"metadata": []}, {"route": ["/"]}])
def test_telemetry_rejects_unapproved_fields(api, change):
    data = {"eventType": "PAGE_VIEW", "route": "/", "metadata": {}, **change}
    assert invoke(api, event("POST /app/audit/events", body=json.dumps(data)))[0] == 400
    assert "private" not in json.dumps(last_audit(api))


@pytest.mark.parametrize("body", ["{" , "[]", "x" * 2049, '{"eventType":"PAGE_VIEW","eventType":"PAGE_VIEW","route":"/","metadata":{}}'])
def test_invalid_body(api, body):
    assert invoke(api, event("POST /app/audit/events", body=body))[0] == 400


def test_admin_route_telemetry_restricted(api):
    data = {"eventType": "PAGE_VIEW", "route": "/user-administration", "metadata": {}}
    assert invoke(api, event("POST /app/audit/events", body=json.dumps(data)))[0] == 403


def test_full_telemetry_envelope_limit(api):
    request = event("POST /app/audit/events", body=json.dumps({"eventType": "PAGE_VIEW", "route": "/", "metadata": {}}))
    request["headers"]["x-untrusted-padding"] = "x" * 16384
    assert invoke(api, request)[0] == 400


def test_base64_and_content_type_validation(api):
    data = json.dumps({"eventType": "PAGE_VIEW", "route": "/", "metadata": {}}).encode()
    request = event("POST /app/audit/events", body=base64.b64encode(data).decode(), isBase64Encoded=True)
    assert invoke(api, request)[0] == 202
    request["body"] = "not base64!"
    assert invoke(api, request)[0] == 400
    request["headers"]["content-type"] = "text/plain"
    assert invoke(api, request)[0] == 400


def test_history_denies_non_administrator(api, monkeypatch):
    monkeypatch.setenv("HANDLER_MODE", "history")
    assert invoke(api, event("GET /app/audit/events"))[0] == 403
    api.audit.query.assert_not_called()


def test_history_query_pagination_and_privacy(api, monkeypatch):
    request = event("GET /app/audit/events", queryStringParameters={"limit": "10"})
    make_admin(api, request, monkeypatch)
    key = {"PK": f"USER#{SUB}", "SK": f"EVENT#2026-09-28T10:00:00.000+00:00#{SUB}",
           "GSI1PK": "AUDIT", "GSI1SK": f"2026-09-28T10:00:00.000+00:00#{SUB}"}
    api.audit.query.return_value = {"Items": [{"eventType": "PROFILE_VALIDATED", "expiresAt": int(time.time()) + 100,
        "password": "synthetic-private", "actorEmail": "synthetic@example.invalid", "metadata": {"search": "private"}},
        {"eventType": "EXPIRED", "expiresAt": int(time.time()) - 1}], "LastEvaluatedKey": key}
    status, result = invoke(api, request)
    assert status == 200 and result["events"] == [{"eventType": "PROFILE_VALIDATED"}]
    args = api.audit.query.call_args.kwargs
    assert args["IndexName"] == "GSI1" and args["Limit"] == 10 and args["ScanIndexForward"] is False
    assert args["ExpressionAttributeValues"][":partition"] == "AUDIT"
    request["queryStringParameters"]["cursor"] = result["nextCursor"]
    assert invoke(api, request)[0] == 200
    assert api.audit.query.call_args.kwargs["ExclusiveStartKey"] == key
    api.audit.scan.assert_not_called()


@pytest.mark.parametrize("params", [{"limit": "51"}, {"limit": "0"}, {"limit": "-1"}, {"search": "private"},
                                     {"cursor": "not-base64"}, {"cursor": "x" * 2049},
                                     {"cursor": base64.urlsafe_b64encode(b'{"GSI1PK":"OTHER"}').decode()}])
def test_history_query_validation(api, monkeypatch, params):
    request = event("GET /app/audit/events", queryStringParameters=params)
    make_admin(api, request, monkeypatch)
    assert invoke(api, request)[0] == 400
    api.audit.query.assert_not_called()


def test_admin_permissions(api, monkeypatch):
    request = event()
    make_admin(api, request, monkeypatch)
    monkeypatch.setenv("HANDLER_MODE", "session")
    assert invoke(api, request)[1]["permissions"] == {"projectScope": "all", "canReadAudit": True}


def test_existing_audit_writers_index_consistency():
    root = Path(__file__).parents[2]
    for name in ("post_authentication", "post_confirmation"):
        source = (root / f"lambda/{name}/handler.py").read_text()
        assert '"GSI1PK": "AUDIT"' in source and '"GSI1SK"' in source
    script = (root.parent / "scripts/promote-admin.ps1").read_text()
    assert 'GSI1PK = @{' in script and 'S = "AUDIT"' in script and 'GSI1SK = @{' in script
