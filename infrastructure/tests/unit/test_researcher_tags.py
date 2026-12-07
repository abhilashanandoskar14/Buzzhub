import importlib.util,json,sys
from copy import deepcopy
from pathlib import Path
from types import ModuleType,SimpleNamespace
from unittest.mock import MagicMock
import pytest
SUB="00000000-0000-4000-8000-000000000001"
PROFILE={"entityType":"USER","status":"ACTIVE","teamId":"finserv","role":"AssistantManager","email":"synthetic@forbesadvisor.com","emailNormalized":"synthetic@forbesadvisor.com"}
@pytest.fixture
def api(monkeypatch):
    for k,v in {"TABLE_NAME":"access","AUDIT_TABLE_NAME":"audit","RESEARCHER_TAG_TABLE_NAME":"tags","JWT_ISSUER":"https://issuer.invalid/pool","CLIENT_ID":"client"}.items():monkeypatch.setenv(k,v)
    fake=ModuleType("boto3");fake.resource=MagicMock();fake.client=MagicMock();monkeypatch.setitem(sys.modules,"boto3",fake)
    conditions=ModuleType("boto3.dynamodb.conditions")
    class Key:
        def __init__(self,name):self.name=name
        def eq(self,value):return(self.name,value)
    conditions.Key=Key;monkeypatch.setitem(sys.modules,"boto3.dynamodb.conditions",conditions)
    config=ModuleType("botocore.config");config.Config=MagicMock();monkeypatch.setitem(sys.modules,"botocore.config",config)
    exceptions=ModuleType("botocore.exceptions")
    class ClientError(Exception):
        def __init__(self,response,*args):self.response=response
    exceptions.ClientError=ClientError;monkeypatch.setitem(sys.modules,"botocore.exceptions",exceptions)
    spec=importlib.util.spec_from_file_location("tag_handler",Path(__file__).parents[2]/"lambda/researcher_tags/handler.py");module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.access,module.mappings,module.audit,module.cognito=MagicMock(),MagicMock(),MagicMock(),MagicMock()
    module.access.get_item.side_effect=lambda **kw:{"Item":deepcopy(PROFILE) if kw["Key"]["SK"]=="PROFILE" else {"teamId":kw["Key"]["PK"].split("#",1)[1],"active":True}}
    module.cognito.get_user.return_value={"UserAttributes":[{"Name":k,"Value":v} for k,v in {"sub":SUB,"email":"synthetic@forbesadvisor.com","email_verified":"true","custom:team_id":"finserv"}.items()]};module.mappings.get_item.return_value={};module.mappings.query.return_value={"Items":[]};return module
def event(api,route="PUT /app/researcher-tags",team="finserv",payload=None):
    payload=payload or {"teamId":team,"researcherId":"R-1","researcherName":"Synthetic Person","tags":["Primary Researcher","Phone Researcher"],"expectedRevision":0}
    return {"routeKey":route,"headers":{"authorization":"Bearer opaque","content-type":"application/json"},"body":json.dumps(payload),"queryStringParameters":{"teamId":team},"requestContext":{"authorizer":{"jwt":{"claims":{"sub":SUB,"token_use":"access","iss":"https://issuer.invalid/pool","client_id":"client","cognito:groups":"[AssistantManagers]"}}}}}
def invoke(api,request):
    result=api.lambda_handler(request,SimpleNamespace(aws_request_id="request"));return result["statusCode"],json.loads(result["body"])
def test_save_is_scoped_revisioned_and_mapping_only(api):
    status,body=invoke(api,event(api));assert status==200 and body["revision"]==1
    item=api.mappings.put_item.call_args.kwargs["Item"];assert item["PK"]=="TEAM#finserv" and item["SK"]=="RESEARCHER#R-1" and set(item).isdisjoint({"value","comment","url","source"})
def test_read_and_cross_team(api):
    request=event(api,route="GET /app/researcher-tags");request.pop("body");assert invoke(api,request)[0]==200;assert api.mappings.query.call_args.kwargs["KeyConditionExpression"]==("PK","TEAM#finserv")
    assert invoke(api,event(api,team="home"))[0]==403
def test_invalid_tag_and_revision_conflict(api):
    payload={"teamId":"finserv","researcherId":"R-1","researcherName":"Synthetic","tags":["Administrator"],"expectedRevision":0};assert invoke(api,event(api,payload=payload))[0]==400
    api.mappings.get_item.return_value={"Item":{"revision":2}};assert invoke(api,event(api))[0]==409
def test_handler_never_logs_payloads():
    source=(Path(__file__).parents[2]/"lambda/researcher_tags/handler.py").read_text();assert "print(" not in source and "logger." not in source
def test_refreshed_token_cannot_bypass_fresh_sign_in_cutoff(api):
    import time
    cutoff=int(time.time());api.access.get_item.side_effect=lambda **kw:{"Item":{**deepcopy(PROFILE),"sessionValidAfter":cutoff} if kw["Key"]["SK"]=="PROFILE" else {"teamId":"finserv","active":True}}
    request=event(api);claims=request["requestContext"]["authorizer"]["jwt"]["claims"];claims.update(auth_time=cutoff-10,iat=cutoff+10)
    assert invoke(api,request)[0]==401
    missing=event(api);missing_claims=missing["requestContext"]["authorizer"]["jwt"]["claims"];missing_claims["iat"]=cutoff+10
    assert invoke(api,missing)[0]==401
    malformed=event(api);malformed["requestContext"]["authorizer"]["jwt"]["claims"].update(auth_time="invalid",iat=cutoff+10)
    assert invoke(api,malformed)[0]==403
