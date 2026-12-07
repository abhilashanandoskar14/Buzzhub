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
HASH = "a" * 64
PROJECT = "b" * 64
PROFILE = {"entityType":"USER","status":"ACTIVE","role":"AssistantManager","teamId":"finserv","email":"synthetic@forbesadvisor.com","emailNormalized":"synthetic@forbesadvisor.com","fullName":"Synthetic User"}


@pytest.fixture
def api(monkeypatch):
    for key,value in {"TABLE_NAME":"access","AUDIT_TABLE_NAME":"audit","CONFIDENCE_TABLE_NAME":"confidence","JWT_ISSUER":"https://issuer.invalid/pool","CLIENT_ID":"client"}.items(): monkeypatch.setenv(key,value)
    fake=ModuleType("boto3");fake.resource=MagicMock();fake.client=MagicMock();monkeypatch.setitem(sys.modules,"boto3",fake)
    conditions=ModuleType("boto3.dynamodb.conditions")
    class Key:
        def __init__(self,name): self.name=name
        def eq(self,value): return (self.name,value)
    conditions.Key=Key;monkeypatch.setitem(sys.modules,"boto3.dynamodb.conditions",conditions)
    config=ModuleType("botocore.config");config.Config=MagicMock();monkeypatch.setitem(sys.modules,"botocore.config",config)
    exceptions=ModuleType("botocore.exceptions")
    class ClientError(Exception):
        def __init__(self,response,*args): self.response=response
    exceptions.ClientError=ClientError;monkeypatch.setitem(sys.modules,"botocore.exceptions",exceptions)
    spec=importlib.util.spec_from_file_location("confidence_handler",Path(__file__).parents[2]/"lambda/confidence_review/handler.py")
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.access,module.reviews,module.audit,module.cognito=MagicMock(),MagicMock(),MagicMock(),MagicMock()
    module.access.get_item.side_effect=lambda **kwargs:{"Item":deepcopy(PROFILE) if kwargs["Key"]["SK"]=="PROFILE" else {"teamId":kwargs["Key"]["PK"].split("#",1)[1],"active":True}}
    module.cognito.get_user.return_value={"UserAttributes":[{"Name":k,"Value":v} for k,v in {"sub":SUB,"email":"synthetic@forbesadvisor.com","email_verified":"true","custom:team_id":"finserv"}.items()]}
    module.reviews.get_item.return_value={};module.reviews.query.return_value={"Items":[]}
    return module


def signals(**changes): return {"sourceValid":True,"sourcePresent":True,"valueUsable":True,"reasoningAvailable":True,"normalizedLabel":"HIGH","capturedValid":True,"duplicateState":"UNIQUE","identityValid":True,**changes}


def original(api, signal=None):
    signal=signal or signals();components,score,band,_=api.compute(signal)
    return {"signals":signal,"components":components,"calculatedScore":score,"calculatedBand":band}


def event(api,route="PUT /app/confidence/reviews/{datapointHash}",payload=None,role="AssistantManager",team="finserv",auth_time=None,iat=None):
    if payload is None: payload={"projectRunId":PROJECT,"teamId":team,"expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"APPROVE","reasonCode":"EVIDENCE_VERIFIED","note":"","original":original(api)}
    now=int(time.time())
    return {"routeKey":route,"pathParameters":{"datapointHash":HASH},"headers":{"authorization":"Bearer opaque","content-type":"application/json"},"body":json.dumps(payload,default=float),"requestContext":{"authorizer":{"jwt":{"claims":{"sub":SUB,"token_use":"access","iss":"https://issuer.invalid/pool","client_id":"client","cognito:groups":f"[{api.ROLES[role]}]","auth_time":auth_time or now,"iat":iat or now}}}}}


def invoke(api,request):
    result=api.lambda_handler(request,SimpleNamespace(aws_request_id="request"));return result["statusCode"],json.loads(result["body"])


def test_server_recomputes_formula_and_hard_blocks(api):
    components,score,band,hard=api.compute(signals(sourceValid=False))
    assert components["source"]==0 and score==api.Decimal("39.99999") and band=="Blocked" and hard
    _,score,band,hard=api.compute(signals(normalizedLabel="NOT_APPLICABLE",valueUsable=False))
    assert score==100 and band=="High" and not hard


def test_replacement_required_and_stale_sessions_are_denied(api):
    api.access.get_item.side_effect=lambda **kwargs:{"Item":{**deepcopy(PROFILE),"mfaReplacementRequired":True} if kwargs["Key"]["SK"]=="PROFILE" else {"teamId":"finserv","active":True}}
    assert invoke(api,event(api))[0]==403
    cutoff=int(time.time())
    api.access.get_item.side_effect=lambda **kwargs:{"Item":{**deepcopy(PROFILE),"sessionValidAfter":cutoff} if kwargs["Key"]["SK"]=="PROFILE" else {"teamId":"finserv","active":True}}
    assert invoke(api,event(api,auth_time=cutoff-10,iat=cutoff+10))[0]==401
    missing=event(api,auth_time=cutoff+1,iat=cutoff+10);missing["requestContext"]["authorizer"]["jwt"]["claims"].pop("auth_time")
    assert invoke(api,missing)[0]==401
    assert invoke(api,event(api,auth_time="invalid",iat=cutoff+10))[0]==403


def test_put_persists_ttl_revision_and_safe_audit(api):
    status,body=invoke(api,event(api));assert status==200 and body["revision"]==1
    item=api.reviews.put_item.call_args.kwargs["Item"]
    assert item["PK"]==f"TEAM#finserv#PROJECT#{PROJECT}" and item["SK"]==f"DATAPOINT#{HASH}"
    assert item["expiresAt"]-int(time.time()) in (365*86400,365*86400-1)
    audit=api.audit.put_item.call_args.kwargs["Item"];serialized=json.dumps(audit,default=str)
    assert "synthetic explanation" not in serialized and "https://" not in serialized and "privateNote" not in serialized


def test_correction_is_recomputed_and_note_is_private(api):
    signal=signals(sourceValid=False,sourcePresent=False);payload={"projectRunId":PROJECT,"teamId":"finserv","expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"CORRECT","reasonCode":"SOURCE_REPLACED","note":"private synthetic note","original":original(api,signal),"corrected":{"source":"https://example.invalid/evidence"}}
    status,body=invoke(api,event(api,payload=payload));assert status==200 and body["finalScore"]=="100"
    assert api.reviews.put_item.call_args.kwargs["Item"]["privateNote"]=="private synthetic note"
    assert "private synthetic note" not in json.dumps(api.audit.put_item.call_args.kwargs["Item"])


@pytest.mark.parametrize("change",[{"reasonCode":"FREE_TEXT"},{"note":"x"*501},{"teamId":"home"},{"expectedRevision":-1},{"expectedRevision":True}])
def test_invalid_or_cross_team_payloads_fail_closed(api,change):
    payload={"projectRunId":PROJECT,"teamId":"finserv","expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"APPROVE","reasonCode":"EVIDENCE_VERIFIED","note":"","original":original(api),**change}
    status,_=invoke(api,event(api,payload=payload));assert status in (400,403)


def test_inactive_and_inconsistent_profiles_are_denied(api):
    api.access.get_item.side_effect=None;api.access.get_item.return_value={"Item":{**PROFILE,"status":"INACTIVE"}}
    assert invoke(api,event(api))[0]==403


def test_missing_and_group_inconsistent_profiles_are_denied(api):
    api.access.get_item.side_effect=None;api.access.get_item.return_value={}
    assert invoke(api,event(api))[0]==403
    api.access.get_item.side_effect=lambda **kwargs:{"Item":deepcopy(PROFILE) if kwargs["Key"]["SK"]=="PROFILE" else {"teamId":"finserv","active":True}}
    request=event(api);request["requestContext"]["authorizer"]["jwt"]["claims"]["cognito:groups"]="[Administrators]"
    assert invoke(api,request)[0]==403


def test_administrator_may_write_an_active_team(api):
    profile_lookup=api.access.get_item.side_effect
    def lookup(**kwargs):
        result=profile_lookup(**kwargs)
        if kwargs["Key"]["SK"]=="PROFILE": result["Item"]["role"]="Administrator"
        return result
    api.access.get_item.side_effect=lookup
    payload={"projectRunId":PROJECT,"teamId":"home","expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"APPROVE","reasonCode":"EVIDENCE_VERIFIED","note":"","original":original(api)}
    request=event(api,payload=payload,role="Administrator")
    assert invoke(api,request)[0]==200
    assert api.reviews.put_item.call_args.kwargs["Item"]["PK"]==f"TEAM#home#PROJECT#{PROJECT}"


def test_idempotency_requires_the_same_normalized_payload_and_revision(api):
    request=event(api);status,body=invoke(api,request);assert status==200 and body["status"]=="SAVED"
    existing=deepcopy(api.reviews.put_item.call_args.kwargs["Item"]);api.reviews.get_item.return_value={"Item":existing}
    status,body=invoke(api,request);assert status==200 and body["status"]=="IDEMPOTENT" and body["revision"]==1
    assert api.reviews.put_item.call_count==1
    changed=json.loads(request["body"]);changed["reasonCode"]="OTHER";request["body"]=json.dumps(changed)
    status,body=invoke(api,request);assert status==409 and body["code"]=="IDEMPOTENCY_KEY_REUSED"
    changed["idempotencyKey"]="00000000-0000-4000-8000-000000000003";request["body"]=json.dumps(changed)
    status,body=invoke(api,request);assert status==409 and body["code"]=="REVISION_CONFLICT"


def test_malformed_numeric_score_and_source_port_are_rejected_as_payload_errors(api):
    payload={"projectRunId":PROJECT,"teamId":"finserv","expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"APPROVE","reasonCode":"EVIDENCE_VERIFIED","note":"","original":original(api)}
    payload["original"]["calculatedScore"]={"unexpected":True}
    assert invoke(api,event(api,payload=payload))[0]==400
    request=event(api);request["body"]=request["body"].replace('"calculatedScore": 100.0','"calculatedScore": NaN')
    assert invoke(api,request)[0]==400
    inconsistent=signals(sourcePresent=False);payload={"projectRunId":PROJECT,"teamId":"finserv","expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"APPROVE","reasonCode":"EVIDENCE_VERIFIED","note":"","original":{"signals":inconsistent,"components":{"source":30,"value":20,"reasoning":20,"label":15,"captured":10,"duplicate":5},"calculatedScore":100,"calculatedBand":"High"}}
    assert invoke(api,event(api,payload=payload))[0]==400
    signal=signals(sourceValid=False,sourcePresent=True);payload={"projectRunId":PROJECT,"teamId":"finserv","expectedRevision":0,"idempotencyKey":"00000000-0000-4000-8000-000000000002","action":"CORRECT","reasonCode":"SOURCE_REPLACED","note":"","original":original(api,signal),"corrected":{"source":"https://example.invalid:not-a-port/evidence"}}
    status,body=invoke(api,event(api,payload=payload));assert status==200 and body["finalScore"]=="0" and body["finalBand"]=="Blocked"


def test_paginated_read_enforces_team_and_bounds(api):
    request=event(api,route="GET /app/confidence/reviews");request["queryStringParameters"]={"projectRunId":PROJECT,"teamId":"finserv","limit":"50"};request.pop("body");request.pop("pathParameters")
    api.reviews.query.return_value={"Items":[{"PK":f"TEAM#finserv#PROJECT#{PROJECT}","SK":f"DATAPOINT#{HASH}","datapointHash":HASH,"teamId":"finserv","expiresAt":int(time.time())+100,"privateNote":"private synthetic note","finalScore":api.Decimal("80")} ]}
    status,body=invoke(api,request);assert status==200 and body["reviews"][0]["privateNote"]=="private synthetic note"
    assert api.reviews.query.call_args.kwargs["KeyConditionExpression"]==("PK",f"TEAM#finserv#PROJECT#{PROJECT}")
    api.reviews.query.return_value={"Items":[{"teamId":"home","expiresAt":int(time.time())+100}]};assert invoke(api,request)[0]==403
    request["queryStringParameters"]["cursor"]=base64.urlsafe_b64encode(json.dumps({"PK":f"TEAM#finserv#PROJECT#{PROJECT}","SK":f"DATAPOINT#{HASH}"}).encode()).decode()+"!"
    assert invoke(api,request)[0]==400


def test_event_metadata_is_strict_and_does_not_accept_payload_values(api):
    payload={"projectRunId":PROJECT,"teamId":"finserv","eventType":"CALCULATION_COMPLETED","metadata":{"totalDatapoints":3,"high":1,"medium":0,"low":0,"blocked":2}}
    request=event(api,route="POST /app/confidence/events",payload=payload);request.pop("pathParameters")
    assert invoke(api,request)[0]==202
    payload["metadata"]["source"]="https://example.invalid/private";request["body"]=json.dumps(payload)
    assert invoke(api,request)[0]==400
    payload={"projectRunId":PROJECT,"teamId":"home","eventType":"SESSION_STARTED","metadata":{"status":"STARTED"}};request["body"]=json.dumps(payload)
    assert invoke(api,request)[0]==403


def test_missing_bearer_and_wrong_token_claims_are_unauthorized(api):
    request=event(api);request["headers"].pop("authorization")
    assert invoke(api,request)[0]==401
    request=event(api);request["requestContext"]["authorizer"]["jwt"]["claims"]["client_id"]="wrong-client"
    assert invoke(api,request)[0]==401


def test_handler_has_no_operational_payload_logging():
    source=(Path(__file__).parents[2]/"lambda/confidence_review/handler.py").read_text(encoding="utf-8")
    assert "print(" not in source and "logger." not in source and "logging." not in source
