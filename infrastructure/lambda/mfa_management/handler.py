"""Privileged MFA management. Never log request bodies, sessions, passwords, codes or tokens."""
import base64, hashlib, json, os, re, secrets, time
from decimal import Decimal
from datetime import datetime, timezone
from uuid import uuid4
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

CFG=Config(connect_timeout=2,read_timeout=3,retries={"total_max_attempts":1})
ddb=boto3.resource("dynamodb",config=CFG); access=ddb.Table(os.environ["TABLE_NAME"]); audit=ddb.Table(os.environ["AUDIT_TABLE_NAME"]); cognito=boto3.client("cognito-idp",config=CFG)
POOL=os.environ["USER_POOL_ID"]; CLIENT=os.environ["CLIENT_ID"]; TTL=300; MAX_ATTEMPTS=5
ROLES={"Administrator":"Administrators","AssistantManager":"AssistantManagers"}; REASONS={"DEVICE_REPLACEMENT","LOST_DEVICE"}
UUID=r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
DEFINITIVE_VERIFY_REJECTIONS={"CodeMismatchException"}
class Reject(Exception):
 def __init__(self,code,status=403): self.code,self.status=code,status
def resp(status,payload): return {"statusCode":status,"headers":{"content-type":"application/json","cache-control":"no-store"},"body":json.dumps(payload)}
def body(event,fields):
 raw=event.get("body","")
 if not isinstance(raw,str) or len(raw.encode())>4096: raise Reject("INVALID_REQUEST",400)
 try: value=json.loads(raw)
 except Exception: raise Reject("INVALID_REQUEST",400)
 if not isinstance(value,dict) or set(value)!=set(fields): raise Reject("INVALID_REQUEST",400)
 return value
def attrs(items): return {x["Name"]:x["Value"] for x in items}
def groups_from_claim(value):
 if isinstance(value,list): return value
 if not isinstance(value,str): return []
 if value.startswith("[") and value.endswith("]"):
  try: parsed=json.loads(value)
  except ValueError: return [part.strip() for part in value[1:-1].split(",")]
  return parsed if isinstance(parsed,list) else []
 return [value]
def auth(event,allow_recovery=False):
 c=event.get("requestContext",{}).get("authorizer",{}).get("jwt",{}).get("claims",{}); sub=c.get("sub","")
 if not isinstance(sub,str) or not re.fullmatch(UUID,sub) or c.get("token_use")!="access" or c.get("iss")!=os.environ["JWT_ISSUER"] or c.get("client_id")!=CLIENT: raise Reject("UNAUTHORIZED",401)
 token=next((v for k,v in event.get("headers",{}).items() if k.lower()=="authorization"),"")
 if not token.startswith("Bearer "): raise Reject("UNAUTHORIZED",401)
 user=cognito.get_user(AccessToken=token[7:]); a=attrs(user["UserAttributes"]); profile=access.get_item(Key={"PK":f"USER#{sub}","SK":"PROFILE"},ConsistentRead=True).get("Item")
 groups=groups_from_claim(c.get("cognito:groups"))
 email=a.get("email","").strip().casefold();team_id=profile.get("teamId","") if profile else "";role=profile.get("role") if profile else None
 if (not profile or profile.get("status")!="ACTIVE" or profile.get("entityType")!="USER" or a.get("sub")!=sub
     or a.get("email_verified")!="true" or email!=profile.get("emailNormalized") or email!=profile.get("email")
     or a.get("custom:team_id")!=team_id or groups!=[ROLES.get(role)]): raise Reject("PROFILE_INCONSISTENT")
 team=access.get_item(Key={"PK":f"TEAM#{team_id}","SK":"METADATA"},ConsistentRead=True).get("Item")
 if not team or team.get("active") is not True or team.get("teamId")!=team_id: raise Reject("PROFILE_INCONSISTENT")
 try:
  cutoff=int(profile.get("sessionValidAfter",0))
  if cutoff and int(c.get("auth_time",0))<=cutoff: raise Reject("STALE_SESSION",401)
 except (TypeError,ValueError): raise Reject("PROFILE_INCONSISTENT") from None
 replacement=profile.get("mfaReplacementRequired",False);recovery_state=profile.get("mfaRecoveryState")
 if not isinstance(replacement,bool) or (replacement and (not isinstance(profile.get("mfaOperationId"),str) or not re.fullmatch(UUID,profile["mfaOperationId"]) or recovery_state not in {"RESET_PENDING","REENROLLMENT_REQUIRED","FRESH_SIGN_IN_REQUIRED"})): raise Reject("PROFILE_INCONSISTENT")
 if replacement and not allow_recovery: raise Reject("MFA_REPLACEMENT_REQUIRED",403)
 return {"sub":sub,"username":user["Username"],"role":role,"profile":profile,"token":token[7:]}
def require_admin(actor):
 if actor["role"]!="Administrator": raise Reject("FORBIDDEN")
def op_key(op): return {"PK":f"MFAOP#{op}","SK":"STATE"}
def get_op(op):
 if not isinstance(op,str) or not re.fullmatch(UUID,op): raise Reject("INVALID_OPERATION",400)
 item=access.get_item(Key=op_key(op),ConsistentRead=True).get("Item")
 if not item: raise Reject("STEP_UP_EXPIRED",409)
 raw_expiry=item.get("expiresAt")
 try:
  if isinstance(raw_expiry,bool) or not isinstance(raw_expiry,(int,Decimal)): raise ValueError()
  expiry=int(raw_expiry)
  if raw_expiry!=expiry: raise ValueError()
 except (TypeError,ValueError,OverflowError): raise Reject("INVALID_OPERATION",409) from None
 if expiry<=int(time.time()): raise Reject("STEP_UP_EXPIRED",409)
 item["expiresAt"]=expiry
 return item
def audit_event(actor,target,op,event_type,outcome,reason):
 now=datetime.now(timezone.utc); ts=now.isoformat(timespec="milliseconds"); eid=str(uuid4())
 audit.put_item(Item={"PK":f"USER#{actor}","SK":f"EVENT#{ts}#{eid}","GSI1PK":"AUDIT","GSI1SK":f"{ts}#{eid}","entityType":"AUDIT_EVENT","eventId":eid,"eventType":event_type,"actorUserId":actor,"targetUserId":target,"operationId":op,"reason":reason,"outcome":outcome,"occurredAt":ts,"expiresAt":int(now.timestamp())+365*86400},ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)")
def target_by_sub(sub):
 p=access.get_item(Key={"PK":f"USER#{sub}","SK":"PROFILE"},ConsistentRead=True).get("Item")
 if not p: raise Reject("TARGET_NOT_FOUND",404)
 try: u=cognito.admin_get_user(UserPoolId=POOL,Username=sub)
 except ClientError:
  matches=cognito.list_users(UserPoolId=POOL,Filter=f'sub = "{sub}"',Limit=2).get("Users",[])
  if len(matches)!=1: raise Reject("TARGET_UNAVAILABLE",409) from None
  u=cognito.admin_get_user(UserPoolId=POOL,Username=matches[0]["Username"])
 a=attrs(u.get("UserAttributes",[])); expected=ROLES.get(p.get("role")); group_names=[g.get("GroupName") for g in cognito.admin_list_groups_for_user(UserPoolId=POOL,Username=u["Username"]).get("Groups",[])];email=a.get("email","").strip().casefold();team_id=p.get("teamId","")
 team=access.get_item(Key={"PK":f"TEAM#{team_id}","SK":"METADATA"},ConsistentRead=True).get("Item")
 if (not u.get("Enabled") or u.get("UserStatus")!="CONFIRMED" or p.get("status")!="ACTIVE" or a.get("sub")!=sub
     or p.get("entityType")!="USER" or a.get("email_verified")!="true" or email!=p.get("emailNormalized") or email!=p.get("email")
     or a.get("custom:team_id")!=team_id or not team or team.get("active") is not True or team.get("teamId")!=team_id
     or expected is None or group_names!=[expected]): raise Reject("TARGET_INELIGIBLE",409)
 return p,u,u["Username"]
def session_cutoff_snapshot(profile):
 if "sessionValidAfter" not in profile: return False,0
 raw_cutoff=profile["sessionValidAfter"]
 try:
  if isinstance(raw_cutoff,bool) or not isinstance(raw_cutoff,(int,Decimal)): raise ValueError()
  cutoff=int(raw_cutoff)
  if raw_cutoff!=cutoff or cutoff<0: raise ValueError()
 except (TypeError,ValueError,OverflowError): raise Reject("TARGET_INELIGIBLE",409) from None
 return True,cutoff
def list_users(event,actor):
 require_admin(actor); params=event.get("queryStringParameters") or {}
 if set(params)-{"limit","cursor","search"}: raise Reject("INVALID_QUERY",400)
 try: limit=int(params.get("limit","10"))
 except (TypeError,ValueError): raise Reject("INVALID_QUERY",400) from None
 if limit<1 or limit>25: raise Reject("INVALID_QUERY",400)
 kwargs={"UserPoolId":POOL,"Limit":limit}
 if params.get("cursor"):
  try: kwargs["PaginationToken"]=base64.urlsafe_b64decode(params["cursor"]+"===").decode()
  except (ValueError,UnicodeError): raise Reject("INVALID_QUERY",400) from None
 if params.get("search"):
  search=params["search"]
  if not isinstance(search,str) or len(search)>64 or '"' in search: raise Reject("INVALID_QUERY",400)
  kwargs["Filter"]=f'email ^= "{search}"'
 result=cognito.list_users(**kwargs); out=[]
 for u in result.get("Users",[]):
  a=attrs(u.get("Attributes",[])); sub=a.get("sub"); p=access.get_item(Key={"PK":f"USER#{sub}","SK":"PROFILE"},ConsistentRead=True).get("Item") or {}
  try:
   detail=cognito.admin_get_user(UserPoolId=POOL,Username=u["Username"])
   group_names=[g.get("GroupName") for g in cognito.admin_list_groups_for_user(UserPoolId=POOL,Username=u["Username"]).get("Groups",[])]
   consistent=p.get("status")=="ACTIVE" and p.get("entityType")=="USER" and ROLES.get(p.get("role")) in group_names and len(group_names)==1
   status=p.get("status",detail.get("UserStatus","Unavailable")) if consistent else "PROFILE_MISMATCH"
   mfa="REPLACEMENT_REQUIRED" if p.get("mfaReplacementRequired") else ("ENABLED" if "SOFTWARE_TOKEN_MFA" in detail.get("UserMFASettingList",[]) else "NOT_ENABLED")
  except ClientError:
   status="UNAVAILABLE";mfa="UNAVAILABLE"
  out.append({"userId":sub,"name":p.get("fullName","Unavailable"),"email":a.get("email","Unavailable"),"role":p.get("role","Unavailable"),"team":p.get("teamId","Unavailable"),"status":status,"mfaStatus":mfa})
 token=result.get("PaginationToken"); return {"users":out,"nextCursor":base64.urlsafe_b64encode(token.encode()).decode().rstrip("=") if token else None}
def create_op(event,actor,self_change=False):
 require_admin(actor); data=body(event,{"targetUserId","reason"}); target=data["targetUserId"]
 if not isinstance(target,str) or not re.fullmatch(UUID,target) or data["reason"] not in REASONS: raise Reject("INVALID_REASON",400)
 if (target==actor["sub"]) != self_change: raise Reject("USE_SELF_CHANGE" if not self_change else "INVALID_TARGET",409)
 target_profile,_,target_username=target_by_sub(target); op=str(uuid4()); now=int(time.time())
 if target_profile.get("mfaReplacementRequired",False) is not False: raise Reject("TARGET_INELIGIBLE",409)
 cutoff_present,previous_cutoff=session_cutoff_snapshot(target_profile)
 access.put_item(Item={**op_key(op),"entityType":"MFA_OPERATION","actorUserId":actor["sub"],"targetUserId":target,"targetUsername":target_username,"operation":"SELF_CHANGE" if self_change else "ADMIN_RESET","reason":data["reason"],"phase":"CREATED","attempts":0,"previousSessionValidAfter":previous_cutoff,"previousSessionCutoffPresent":cutoff_present,"expiresAt":now+TTL},ConditionExpression="attribute_not_exists(PK)")
 return {"operationId":op,"expiresAt":now+TTL}
def step_start(event,actor,op):
 data=body(event,{"password"}); state=get_op(op)
 if not isinstance(data["password"],str) or not 1<=len(data["password"])<=256: raise Reject("INVALID_REQUEST",400)
 if state["actorUserId"]!=actor["sub"] or state["phase"]!="CREATED": raise Reject("INVALID_OPERATION",409)
 result=cognito.admin_initiate_auth(UserPoolId=POOL,ClientId=CLIENT,AuthFlow="ADMIN_USER_PASSWORD_AUTH",AuthParameters={"USERNAME":actor["username"],"PASSWORD":data["password"]})
 if result.get("ChallengeName")!="SOFTWARE_TOKEN_MFA" or not result.get("Session"): raise Reject("MFA_CHALLENGE_REQUIRED",409)
 digest=hashlib.sha256(result["Session"].encode()).hexdigest(); access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p, sessionHash=:h",ConditionExpression="actorUserId=:a AND #p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"CHALLENGE",":h":digest,":a":actor["sub"],":old":"CREATED"})
 return {"session":result["Session"],"expiresAt":state["expiresAt"]}
def step_complete(event,actor,op):
 data=body(event,{"session","code"}); state=get_op(op)
 if not isinstance(data["session"],str) or not 1<=len(data["session"])<=4096 or not isinstance(data["code"],str) or not re.fullmatch(r"\d{6}",data["code"]): raise Reject("INVALID_REQUEST",400)
 if state["actorUserId"]!=actor["sub"] or state["phase"]!="CHALLENGE" or not secrets.compare_digest(state["sessionHash"],hashlib.sha256(data["session"].encode()).hexdigest()): raise Reject("INVALID_CHALLENGE",409)
 try: access.update_item(Key=op_key(op),UpdateExpression="ADD attempts :one",ConditionExpression="attempts < :max",ExpressionAttributeValues={":one":1,":max":MAX_ATTEMPTS})
 except ClientError: raise Reject("ATTEMPTS_EXCEEDED",429)
 result=cognito.admin_respond_to_auth_challenge(UserPoolId=POOL,ClientId=CLIENT,ChallengeName="SOFTWARE_TOKEN_MFA",ChallengeResponses={"USERNAME":actor["username"],"SOFTWARE_TOKEN_MFA_CODE":data["code"]},Session=data["session"])
 tokens=result.get("AuthenticationResult") or {}; verified=cognito.get_user(AccessToken=tokens.get("AccessToken","")); sub=attrs(verified["UserAttributes"]).get("sub")
 if sub!=actor["sub"]: raise Reject("IDENTITY_MISMATCH",403)
 if tokens.get("RefreshToken"): cognito.revoke_token(Token=tokens["RefreshToken"],ClientId=CLIENT)
 approval=secrets.token_urlsafe(32); access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p, approvalHash=:h REMOVE sessionHash",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"APPROVED",":h":hashlib.sha256(approval.encode()).hexdigest(),":old":"CHALLENGE"})
 return {"approval":approval,"expiresAt":state["expiresAt"]}
def execute_reset(event,actor,op):
 data=body(event,{"approval"}); state=get_op(op); require_admin(actor)
 if not isinstance(data["approval"],str) or not 20<=len(data["approval"])<=200: raise Reject("INVALID_REQUEST",400)
 if state["operation"]!="ADMIN_RESET" or state["actorUserId"]!=actor["sub"] or state["targetUserId"]==actor["sub"] or state["phase"]!="APPROVED" or not secrets.compare_digest(state["approvalHash"],hashlib.sha256(data["approval"].encode()).hexdigest()): raise Reject("INVALID_APPROVAL",409)
 target_profile,_,target_username=target_by_sub(state["targetUserId"])
 if target_username!=state.get("targetUsername"): raise Reject("TARGET_CHANGED",409)
 if target_profile.get("mfaReplacementRequired",False) is not False or session_cutoff_snapshot(target_profile)!=(state.get("previousSessionCutoffPresent"),state.get("previousSessionValidAfter")): raise Reject("TARGET_STATE_CHANGED",409)
 now=int(time.time()); audit_event(actor["sub"],state["targetUserId"],op,"MFA_REPLACEMENT_APPROVED","PENDING",state["reason"])
 cutoff_condition="sessionValidAfter=:old" if state["previousSessionCutoffPresent"] else "attribute_not_exists(sessionValidAfter)"
 values={":t":True,":f":False,":n":now,":o":op,":s":"RESET_PENDING",":active":"ACTIVE",":user":"USER",":role":target_profile["role"],":team":target_profile["teamId"],":email":target_profile["emailNormalized"]}
 if state["previousSessionCutoffPresent"]: values[":old"]=state["previousSessionValidAfter"]
 try:
  access.update_item(Key={"PK":f"USER#{state['targetUserId']}","SK":"PROFILE"},UpdateExpression="SET mfaReplacementRequired=:t, sessionValidAfter=:n, mfaOperationId=:o, mfaRecoveryState=:s",ConditionExpression=f"attribute_exists(PK) AND entityType=:user AND #st=:active AND #rl=:role AND teamId=:team AND emailNormalized=:email AND (attribute_not_exists(mfaReplacementRequired) OR mfaReplacementRequired=:f) AND {cutoff_condition}",ExpressionAttributeNames={"#st":"status","#rl":"role"},ExpressionAttributeValues=values)
 except ClientError as error:
  if (error.response.get("Error") or {}).get("Code")=="ConditionalCheckFailedException":
   audit_event(actor["sub"],state["targetUserId"],op,"MFA_REPLACEMENT_APPROVED","DENIED",state["reason"])
   raise Reject("TARGET_STATE_CHANGED",409) from None
  raise
 access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"CONSUMED",":old":"APPROVED"})
 try:
  cognito.admin_user_global_sign_out(UserPoolId=POOL,Username=target_username); audit_event(actor["sub"],state["targetUserId"],op,"MFA_GLOBAL_SIGN_OUT","SUCCEEDED",state["reason"])
  cognito.admin_delete_software_token(UserPoolId=POOL,Username=target_username); audit_event(actor["sub"],state["targetUserId"],op,"MFA_SOFTWARE_TOKEN_DELETED","SUCCEEDED",state["reason"])
  u=cognito.admin_get_user(UserPoolId=POOL,Username=target_username)
  if "SOFTWARE_TOKEN_MFA" in u.get("UserMFASettingList",[]): raise RuntimeError("readback")
  access.update_item(Key={"PK":f"USER#{state['targetUserId']}","SK":"PROFILE"},UpdateExpression="SET mfaRecoveryState=:s",ConditionExpression="mfaReplacementRequired=:t AND mfaOperationId=:o AND mfaRecoveryState=:p",ExpressionAttributeValues={":s":"REENROLLMENT_REQUIRED",":t":True,":o":op,":p":"RESET_PENDING"})
  audit_event(actor["sub"],state["targetUserId"],op,"MFA_POST_RESET_READ_BACK","SUCCEEDED",state["reason"])
  return {"status":"REPLACEMENT_REQUIRED","operationId":op}
 except Exception:
  audit_event(actor["sub"],state["targetUserId"],op,"MFA_RESET_PARTIAL","UNKNOWN",state["reason"]); raise Reject("RECONCILIATION_REQUIRED",503)
def self_associate(event,actor,op):
 data=body(event,{"approval"}); state=get_op(op); require_admin(actor)
 if not isinstance(data["approval"],str) or not 20<=len(data["approval"])<=200: raise Reject("INVALID_REQUEST",400)
 if state["operation"]!="SELF_CHANGE" or state["actorUserId"]!=actor["sub"] or state["targetUserId"]!=actor["sub"] or state["phase"]!="APPROVED" or not secrets.compare_digest(state["approvalHash"],hashlib.sha256(data["approval"].encode()).hexdigest()): raise Reject("INVALID_APPROVAL",409)
 result=cognito.associate_software_token(AccessToken=actor["token"])
 access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"ASSOCIATED",":old":"APPROVED"})
 return {"sharedSecret":result["SecretCode"],"expiresAt":state["expiresAt"]}
def self_verify(event,actor,op):
 data=body(event,{"code"}); state=get_op(op); require_admin(actor)
 if not isinstance(data["code"],str) or not re.fullmatch(r"\d{6}",data["code"]): raise Reject("INVALID_REQUEST",400)
 if state["operation"]!="SELF_CHANGE" or state["actorUserId"]!=actor["sub"] or state["phase"]!="ASSOCIATED": raise Reject("INVALID_OPERATION",409)
 now=int(time.time()); previous_cutoff=int(state.get("previousSessionValidAfter",0))
 audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_VERIFY_REQUESTED","PENDING",state["reason"])
 access.update_item(Key={"PK":f"USER#{actor['sub']}","SK":"PROFILE"},UpdateExpression="SET mfaReplacementRequired=:t, sessionValidAfter=:n, mfaOperationId=:o, mfaRecoveryState=:s",ConditionExpression="attribute_not_exists(mfaReplacementRequired) OR mfaReplacementRequired=:f",ExpressionAttributeValues={":t":True,":f":False,":n":now,":o":op,":s":"RESET_PENDING"})
 try:
  access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"VERIFYING",":old":"ASSOCIATED"})
 except Exception:
  audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_PARTIAL","UNKNOWN",state["reason"])
  raise Reject("RECONCILIATION_REQUIRED",503) from None
 try:
  result=cognito.verify_software_token(AccessToken=actor["token"],UserCode=data["code"],FriendlyDeviceName="BuzzHub authenticator")
 except ClientError as error:
  error_code=(error.response.get("Error") or {}).get("Code","")
  if error_code in DEFINITIVE_VERIFY_REJECTIONS:
   try:
    access.update_item(Key={"PK":f"USER#{actor['sub']}","SK":"PROFILE"},UpdateExpression="SET sessionValidAfter=:n REMOVE mfaReplacementRequired, mfaOperationId, mfaRecoveryState",ConditionExpression="mfaReplacementRequired=:t AND mfaOperationId=:o AND mfaRecoveryState=:s",ExpressionAttributeValues={":n":previous_cutoff,":t":True,":o":op,":s":"RESET_PENDING"})
    access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"ASSOCIATED",":old":"VERIFYING"})
    audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_VERIFY_REQUESTED","FAILED",state["reason"])
   except Exception:
    try: audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_PARTIAL","UNKNOWN",state["reason"])
    except Exception: pass
    raise Reject("RECONCILIATION_REQUIRED",503) from None
   raise Reject("VERIFICATION_FAILED",400) from None
  try: audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_PARTIAL","UNKNOWN",state["reason"])
  except Exception: pass
  raise Reject("RECONCILIATION_REQUIRED",503) from None
 except Exception:
  try: audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_PARTIAL","UNKNOWN",state["reason"])
  except Exception: pass
  raise Reject("RECONCILIATION_REQUIRED",503) from None
 if result.get("Status")=="ERROR":
  try:
   access.update_item(Key={"PK":f"USER#{actor['sub']}","SK":"PROFILE"},UpdateExpression="SET sessionValidAfter=:n REMOVE mfaReplacementRequired, mfaOperationId, mfaRecoveryState",ConditionExpression="mfaReplacementRequired=:t AND mfaOperationId=:o AND mfaRecoveryState=:s",ExpressionAttributeValues={":n":previous_cutoff,":t":True,":o":op,":s":"RESET_PENDING"})
   access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"ASSOCIATED",":old":"VERIFYING"})
   audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_VERIFY_REQUESTED","FAILED",state["reason"])
  except Exception:
   try: audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_PARTIAL","UNKNOWN",state["reason"])
   except Exception: pass
   raise Reject("RECONCILIATION_REQUIRED",503) from None
  raise Reject("VERIFICATION_FAILED",400)
 try:
  if result.get("Status")!="SUCCESS": raise RuntimeError("uncertain verification status")
  cognito.set_user_mfa_preference(SoftwareTokenMfaSettings={"Enabled":True,"PreferredMfa":True},AccessToken=actor["token"])
  access.update_item(Key=op_key(op),UpdateExpression="SET #p=:p",ConditionExpression="#p=:old",ExpressionAttributeNames={"#p":"phase"},ExpressionAttributeValues={":p":"VERIFIED",":old":"VERIFYING"})
  access.update_item(Key={"PK":f"USER#{actor['sub']}","SK":"PROFILE"},UpdateExpression="SET mfaRecoveryState=:s",ConditionExpression="mfaReplacementRequired=:t AND mfaOperationId=:o AND mfaRecoveryState=:p",ExpressionAttributeValues={":s":"FRESH_SIGN_IN_REQUIRED",":t":True,":o":op,":p":"RESET_PENDING"})
  audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_VERIFIED","SUCCEEDED",state["reason"])
  cognito.admin_user_global_sign_out(UserPoolId=POOL,Username=actor["username"])
 except Exception:
  try: audit_event(actor["sub"],actor["sub"],op,"MFA_SELF_REPLACEMENT_PARTIAL","UNKNOWN",state["reason"])
  except Exception: pass
  raise Reject("RECONCILIATION_REQUIRED",503) from None
 return {"status":"FRESH_SIGN_IN_REQUIRED"}
def recovery_complete(event,actor):
 state=actor["profile"]; op=state.get("mfaOperationId")
 if not state.get("mfaReplacementRequired") or not op or state.get("mfaRecoveryState") not in {"REENROLLMENT_REQUIRED","FRESH_SIGN_IN_REQUIRED"}: raise Reject("NO_RECOVERY",409)
 u=cognito.admin_get_user(UserPoolId=POOL,Username=actor["username"])
 if "SOFTWARE_TOKEN_MFA" not in u.get("UserMFASettingList",[]): raise Reject("ENROLLMENT_NOT_VERIFIED",409)
 access.update_item(Key={"PK":f"USER#{actor['sub']}","SK":"PROFILE"},UpdateExpression="REMOVE mfaReplacementRequired, mfaOperationId, mfaRecoveryState",ConditionExpression="mfaReplacementRequired=:t AND mfaOperationId=:o AND mfaRecoveryState=:s",ExpressionAttributeValues={":t":True,":o":op,":s":state["mfaRecoveryState"]})
 audit_event(actor["sub"],actor["sub"],op,"MFA_REENROLLMENT_VERIFIED","SUCCEEDED","RECOVERY")
 return {"status":"COMPLETE"}
def lambda_handler(event,context):
 try:
  route=event.get("routeKey",""); recovery=route in {"GET /app/mfa/recovery/status","POST /app/mfa/recovery/complete"}; actor=auth(event,recovery)
  if route=="GET /app/admin/mfa/users": result=list_users(event,actor)
  elif route=="POST /app/admin/mfa/resets": result=create_op(event,actor)
  elif route=="POST /app/mfa/self-change": result=create_op(event,actor,True)
  elif route.endswith("/step-up/start"): result=step_start(event,actor,event["pathParameters"]["operationId"])
  elif route.endswith("/step-up/complete"): result=step_complete(event,actor,event["pathParameters"]["operationId"])
  elif route.endswith("/execute"): result=execute_reset(event,actor,event["pathParameters"]["operationId"])
  elif route.endswith("/self-associate"): result=self_associate(event,actor,event["pathParameters"]["operationId"])
  elif route.endswith("/self-verify"): result=self_verify(event,actor,event["pathParameters"]["operationId"])
  elif route=="GET /app/mfa/recovery/status": result={"replacementRequired":bool(actor["profile"].get("mfaReplacementRequired")),"state":actor["profile"].get("mfaRecoveryState")}
  elif route=="POST /app/mfa/recovery/complete": result=recovery_complete(event,actor)
  else: raise Reject("NOT_FOUND",404)
  return resp(200,result)
 except Reject as e: return resp(e.status,{"code":e.code})
 except Exception as error:
  # Safe diagnostic metadata only: never log exception messages or request data.
  code=(error.response.get("Error") or {}).get("Code") if isinstance(error,ClientError) else None
  if not isinstance(code,str) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9]{0,63}",code): code=None
  print(json.dumps({"event":"MFA_INTERNAL_ERROR","exceptionType":type(error).__name__,"awsCode":code}))
  return resp(503,{"code":"SERVICE_UNAVAILABLE"})
