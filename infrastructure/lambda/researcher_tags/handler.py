"""Team-scoped researcher-tag persistence. Never log research data or tokens."""
import base64, hashlib, json, os, re
from datetime import datetime, timezone
from uuid import uuid4
import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError

config=Config(connect_timeout=1,read_timeout=1,retries={"total_max_attempts":1})
dynamodb=boto3.resource("dynamodb",config=config);access=dynamodb.Table(os.environ["TABLE_NAME"]);mappings=dynamodb.Table(os.environ["RESEARCHER_TAG_TABLE_NAME"]);audit=dynamodb.Table(os.environ["AUDIT_TABLE_NAME"]);cognito=boto3.client("cognito-idp",config=config)
ROLES={"Administrator":"Administrators","AssistantManager":"AssistantManagers"};TAGS={"Primary Researcher","QA Researcher","Phone Researcher","Analyst Team","Methodology Team"};UUID=r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";RETENTION=365*86400

class Rejected(Exception):
    def __init__(self,code,status=403):self.code,self.status=code,status
def response(status,payload):return {"statusCode":status,"headers":{"content-type":"application/json","cache-control":"no-store"},"body":json.dumps(payload)}
def groups(value):
    if isinstance(value,list):return value
    if isinstance(value,str):
        try:
            parsed=json.loads(value)
            if isinstance(parsed,list):return parsed
        except ValueError:pass
        return value.strip("[]").split(",")
    return []
def authenticate(event,actor):
    claims=event.get("requestContext",{}).get("authorizer",{}).get("jwt",{}).get("claims",{});sub=claims.get("sub","")
    if not isinstance(sub,str) or not re.fullmatch(UUID,sub) or claims.get("token_use")!="access" or claims.get("iss")!=os.environ["JWT_ISSUER"] or claims.get("client_id")!=os.environ["CLIENT_ID"]:raise Rejected("UNAUTHORIZED",401)
    authorization={k.lower():v for k,v in event.get("headers",{}).items()}.get("authorization","")
    if not isinstance(authorization,str) or not authorization.startswith("Bearer "):raise Rejected("UNAUTHORIZED",401)
    try:current=cognito.get_user(AccessToken=authorization[7:])
    except Exception as error:
        if getattr(error,"response",{}).get("Error",{}).get("Code") in {"NotAuthorizedException","UserNotFoundException","UserNotConfirmedException"}:raise Rejected("UNAUTHORIZED",401) from None
        raise
    attributes={item["Name"]:item["Value"] for item in current["UserAttributes"]};profile=access.get_item(Key={"PK":f"USER#{sub}","SK":"PROFILE"},ConsistentRead=True).get("Item")
    if not profile:raise Rejected("PROFILE_UNAVAILABLE")
    if profile.get("status")!="ACTIVE":raise Rejected("PROFILE_INACTIVE")
    try:
        cutoff=int(profile.get("sessionValidAfter",0))
        if cutoff and int(claims.get("auth_time",0))<=cutoff:raise Rejected("STALE_SESSION",401)
    except (TypeError,ValueError):raise Rejected("PROFILE_INCONSISTENT")
    replacement=profile.get("mfaReplacementRequired",False)
    if not isinstance(replacement,bool):raise Rejected("PROFILE_INCONSISTENT")
    if replacement:raise Rejected("MFA_REPLACEMENT_REQUIRED")
    email=attributes.get("email","").strip().casefold();team_id=profile.get("teamId","");role=profile.get("role")
    if attributes.get("sub")!=sub or attributes.get("email_verified")!="true" or not re.fullmatch(r"[^\s@]{1,64}@(forbesadvisor\.com|marketplace\.co)",email) or profile.get("email")!=email or profile.get("emailNormalized")!=email or profile.get("entityType")!="USER" or not isinstance(team_id,str) or not re.fullmatch(r"[a-z0-9-]{2,50}",team_id) or attributes.get("custom:team_id")!=team_id or role not in ROLES or groups(claims.get("cognito:groups"))!=[ROLES[role]]:raise Rejected("PROFILE_INCONSISTENT")
    team=access.get_item(Key={"PK":f"TEAM#{team_id}","SK":"METADATA"},ConsistentRead=True).get("Item")
    if not team or team.get("active") is not True or team.get("teamId")!=team_id:raise Rejected("PROFILE_INCONSISTENT")
    actor.update(userId=sub,role=role,teamId=team_id);return actor
def team_for(actor,value):
    if not isinstance(value,str) or not re.fullmatch(r"[a-z0-9-]{2,50}",value):raise Rejected("INVALID_TEAM",400)
    if actor["role"]!="Administrator" and value!=actor["teamId"]:raise Rejected("FORBIDDEN")
    team=access.get_item(Key={"PK":f"TEAM#{value}","SK":"METADATA"},ConsistentRead=True).get("Item")
    if not team or team.get("active") is not True or team.get("teamId")!=value:raise Rejected("INVALID_TEAM",400)
    return value
def body(event):
    headers={k.lower():v for k,v in event.get("headers",{}).items()};raw=event.get("body","")
    if headers.get("content-type","").split(";")[0].strip().lower()!="application/json" or not isinstance(raw,str) or len(raw.encode())>4096:raise Rejected("INVALID_MAPPING",400)
    try:
        if event.get("isBase64Encoded"):raw=base64.b64decode(raw,validate=True).decode()
        pairs=json.loads(raw,object_pairs_hook=lambda values:values);data={}
        for key,value in pairs:
            if key in data:raise ValueError()
            data[key]=value
        return data
    except (ValueError,UnicodeError,TypeError):raise Rejected("INVALID_MAPPING",400) from None
def write_audit(actor,request_id,event_type,team_id,researcher_id=""):
    now=datetime.now(timezone.utc);stamp=now.isoformat(timespec="milliseconds");event_id=str(uuid4());metadata={"teamId":team_id,"researcherRef":hashlib.sha256(researcher_id.encode()).hexdigest() if researcher_id else "","status":"SUCCESS"}
    audit.put_item(Item={"PK":f"USER#{actor['userId']}","SK":f"EVENT#{stamp}#{event_id}","GSI1PK":"AUDIT","GSI1SK":f"{stamp}#{event_id}","entityType":"AUDIT_EVENT","eventId":event_id,"eventType":event_type,"actorUserId":actor["userId"],"actorRole":actor["role"],"teamId":actor["teamId"],"requestId":request_id,"occurredAt":stamp,"expiresAt":int(now.timestamp())+RETENTION,"outcome":"SUCCESS","metadata":metadata})
def read(event,actor):
    params=event.get("queryStringParameters") or {}
    if set(params)!={"teamId"}:raise Rejected("INVALID_QUERY",400)
    team_id=team_for(actor,params["teamId"]);result=mappings.query(KeyConditionExpression=Key("PK").eq(f"TEAM#{team_id}"),Limit=500)
    return {"mappings":[{key:item[key] for key in ("researcherId","researcherName","tags","revision","updatedAt")} for item in result.get("Items",[])]},team_id
def save(event,actor):
    data=body(event)
    if set(data)!={"teamId","researcherId","researcherName","tags","expectedRevision"}:raise Rejected("INVALID_MAPPING",400)
    team_id=team_for(actor,data["teamId"]);researcher_id=data["researcherId"];name=data["researcherName"];tags=data["tags"];expected=data["expectedRevision"]
    if not isinstance(researcher_id,str) or not re.fullmatch(r"[\w./-]{1,100}",researcher_id) or not isinstance(name,str) or not 1<=len(name.strip())<=200 or not isinstance(tags,list) or len(tags)!=len(set(tags)) or any(tag not in TAGS for tag in tags) or isinstance(expected,bool) or not isinstance(expected,int) or expected<0:raise Rejected("INVALID_MAPPING",400)
    key={"PK":f"TEAM#{team_id}","SK":f"RESEARCHER#{researcher_id}"};current=mappings.get_item(Key=key,ConsistentRead=True).get("Item")
    if (current is None and expected!=0) or (current is not None and int(current.get("revision",-1))!=expected):raise Rejected("REVISION_CONFLICT",409)
    stamp=datetime.now(timezone.utc).isoformat(timespec="milliseconds");item={**key,"entityType":"RESEARCHER_TAG_MAPPING","teamId":team_id,"researcherId":researcher_id,"researcherName":name.strip(),"tags":tags,"revision":expected+1,"updatedAt":stamp,"updatedBy":actor["userId"]}
    try:
        args={"Item":item,"ConditionExpression":"attribute_not_exists(PK) AND attribute_not_exists(SK)" if expected==0 else "revision = :revision"}
        if expected:args["ExpressionAttributeValues"]={":revision":expected}
        mappings.put_item(**args)
    except ClientError as error:
        if error.response.get("Error",{}).get("Code")=="ConditionalCheckFailedException":raise Rejected("REVISION_CONFLICT",409) from None
        raise
    return {key:item[key] for key in ("researcherId","researcherName","tags","revision","updatedAt")},team_id,researcher_id
def lambda_handler(event,context):
    actor={"userId":"UNKNOWN"}
    try:
        authenticate(event,actor);route=event.get("routeKey","")
        if route=="GET /app/researcher-tags":result,team_id=read(event,actor);write_audit(actor,context.aws_request_id,"RESEARCHER_TAGS_READ",team_id);return response(200,result)
        if route=="PUT /app/researcher-tags":result,team_id,researcher_id=save(event,actor);write_audit(actor,context.aws_request_id,"RESEARCHER_TAGS_UPDATED",team_id,researcher_id);return response(200,result)
        raise Rejected("NOT_FOUND",404)
    except Rejected as error:return response(error.status,{"code":error.code})
    except Exception:return response(503,{"code":"SERVICE_UNAVAILABLE"})
