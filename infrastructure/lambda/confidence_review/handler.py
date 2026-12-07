"""Confidence Review persistence. Never log request bodies, evidence, notes or tokens."""
import base64
import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from uuid import uuid4
from urllib.parse import urlsplit

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError

SDK_CONFIG = Config(connect_timeout=1, read_timeout=1, retries={"total_max_attempts": 1})
dynamodb = boto3.resource("dynamodb", config=SDK_CONFIG)
access = dynamodb.Table(os.environ["TABLE_NAME"])
reviews = dynamodb.Table(os.environ["CONFIDENCE_TABLE_NAME"])
audit = dynamodb.Table(os.environ["AUDIT_TABLE_NAME"])
cognito = boto3.client("cognito-idp", config=SDK_CONFIG)
ROLES = {"Administrator": "Administrators", "AssistantManager": "AssistantManagers"}
REASONS = {"EVIDENCE_VERIFIED", "SOURCE_CONFIRMED", "SOURCE_REPLACED", "VALUE_CORRECTED", "REASONING_UPDATED", "DUPLICATE_RESOLVED", "NOT_APPLICABLE_CONFIRMED", "CONFLICT_UNRESOLVED", "INSUFFICIENT_EVIDENCE", "OTHER"}
ACTIONS = {"APPROVE", "CORRECT", "REJECT"}
LABELS = {"HIGH", "MEDIUM", "LOW", "BLOCKED", "NOT_APPLICABLE", "UNKNOWN"}
DUPLICATES = {"UNIQUE", "EXACT_DUPLICATE", "RESOLVED_CONFLICT", "UNRESOLVED_CONFLICT"}
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
OPAQUE = r"[0-9a-f]{64}"
RETENTION = 365 * 86400
MAX_BODY = 12288


class Rejected(Exception):
    def __init__(self, code, status=403):
        self.code, self.status = code, status


def response(status, payload):
    return {"statusCode": status, "headers": {"content-type": "application/json", "cache-control": "no-store"}, "body": json.dumps(payload, default=str)}


def groups_from_claim(value):
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        try:
            decoded = json.loads(value)
            if isinstance(decoded, list):
                return decoded
        except ValueError:
            pass
        return value.strip("[]").split(",")
    return []


def authenticate(event, actor):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    sub = claims.get("sub", "")
    if not isinstance(sub, str) or not re.fullmatch(UUID, sub):
        raise Rejected("UNAUTHORIZED", 401)
    actor["userId"] = sub
    if claims.get("token_use") != "access" or claims.get("iss") != os.environ["JWT_ISSUER"] or claims.get("client_id") != os.environ["CLIENT_ID"]:
        raise Rejected("UNAUTHORIZED", 401)
    authorization = {key.lower(): value for key, value in event.get("headers", {}).items()}.get("authorization", "")
    if not isinstance(authorization, str) or not authorization.startswith("Bearer "):
        raise Rejected("UNAUTHORIZED", 401)
    try:
        current = cognito.get_user(AccessToken=authorization[7:])
    except Exception as error:
        if getattr(error, "response", {}).get("Error", {}).get("Code") in {"NotAuthorizedException", "UserNotFoundException", "UserNotConfirmedException"}:
            raise Rejected("UNAUTHORIZED", 401) from None
        raise
    attributes = {item["Name"]: item["Value"] for item in current["UserAttributes"]}
    profile = access.get_item(Key={"PK": f"USER#{sub}", "SK": "PROFILE"}, ConsistentRead=True).get("Item")
    if not profile:
        raise Rejected("PROFILE_UNAVAILABLE")
    if profile.get("status") != "ACTIVE":
        raise Rejected("PROFILE_INACTIVE")
    try:
        cutoff = int(profile.get("sessionValidAfter", 0))
        if cutoff and int(claims.get("auth_time", 0)) <= cutoff:
            raise Rejected("STALE_SESSION", 401)
    except (TypeError, ValueError):
        raise Rejected("PROFILE_INCONSISTENT")
    replacement = profile.get("mfaReplacementRequired", False)
    if not isinstance(replacement, bool):
        raise Rejected("PROFILE_INCONSISTENT")
    if replacement:
        raise Rejected("MFA_REPLACEMENT_REQUIRED")
    email = attributes.get("email", "").strip().casefold(); team_id = profile.get("teamId", ""); role = profile.get("role")
    if (attributes.get("sub") != sub or attributes.get("email_verified") != "true" or not re.fullmatch(r"[^\s@]{1,64}@(forbesadvisor\.com|marketplace\.co)", email)
            or profile.get("email") != email or profile.get("emailNormalized") != email or profile.get("entityType") != "USER"
            or not isinstance(team_id, str) or not re.fullmatch(r"[a-z0-9-]{2,50}", team_id) or attributes.get("custom:team_id") != team_id
            or role not in ROLES or groups_from_claim(claims.get("cognito:groups")) != [ROLES[role]]
            or not isinstance(profile.get("fullName"), str) or not 1 <= len(profile["fullName"].strip()) <= 200):
        raise Rejected("PROFILE_INCONSISTENT")
    team = access.get_item(Key={"PK": f"TEAM#{team_id}", "SK": "METADATA"}, ConsistentRead=True).get("Item")
    if not team or team.get("active") is not True or team.get("teamId") != team_id:
        raise Rejected("PROFILE_INCONSISTENT")
    actor.update(role=role, teamId=team_id)
    return actor


def write_audit(actor, request_id, event_type, outcome, metadata=None):
    now = datetime.now(timezone.utc); stamp = now.isoformat(timespec="milliseconds"); event_id = str(uuid4())
    safe = metadata or {}
    audit.put_item(Item={"PK": f"USER#{actor['userId']}", "SK": f"EVENT#{stamp}#{event_id}", "GSI1PK": "AUDIT", "GSI1SK": f"{stamp}#{event_id}",
        "entityType": "AUDIT_EVENT", "eventId": event_id, "eventType": event_type, "actorUserId": actor["userId"], "actorRole": actor.get("role", "UNKNOWN"),
        "teamId": actor.get("teamId", "UNKNOWN"), "requestId": request_id, "occurredAt": stamp, "expiresAt": int(now.timestamp()) + RETENTION, "outcome": outcome, "metadata": safe},
        ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate")
        result[key] = value
    return result


def reject_json_constant(_value):
    raise ValueError("non-standard JSON number")


def body(event):
    headers = {key.lower(): value for key, value in event.get("headers", {}).items()}
    if headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    raw = event.get("body", "")
    if not isinstance(raw, str) or len(raw.encode()) > MAX_BODY:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    try:
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw, validate=True).decode()
        value = json.loads(raw, object_pairs_hook=unique_object, parse_float=Decimal, parse_constant=reject_json_constant)
    except (ValueError, UnicodeError):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400) from None
    if not isinstance(value, dict):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    return value


def team_for_write(actor, requested):
    if not isinstance(requested, str) or not re.fullmatch(r"[a-z0-9-]{2,50}", requested):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    if actor["role"] != "Administrator" and requested != actor["teamId"]:
        raise Rejected("FORBIDDEN")
    team = access.get_item(Key={"PK": f"TEAM#{requested}", "SK": "METADATA"}, ConsistentRead=True).get("Item")
    if not team or team.get("active") is not True or team.get("teamId") != requested:
        raise Rejected("INVALID_TEAM", 400)
    return requested


def usable_value(value):
    if isinstance(value, bool) or isinstance(value, (int, Decimal)):
        return True
    return isinstance(value, str) and bool(value.strip()) and value.strip().casefold() != "initial research needed"


def safe_source(value):
    if not isinstance(value, str) or not 0 < len(value) <= 2048 or any(character.isspace() for character in value):
        return False
    try:
        parsed = urlsplit(value)
        parsed.port  # Reject malformed ports even though Confidence never fetches the URL.
        return parsed.scheme.casefold() in {"http", "https"} and bool(parsed.hostname) and parsed.username is None and parsed.password is None
    except ValueError:
        return False


def compute(signals):
    if not isinstance(signals, dict) or set(signals) != {"sourceValid", "sourcePresent", "valueUsable", "reasoningAvailable", "normalizedLabel", "capturedValid", "duplicateState", "identityValid"}:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    for key in {"sourceValid", "sourcePresent", "valueUsable", "reasoningAvailable", "capturedValid", "identityValid"}:
        if not isinstance(signals[key], bool): raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    if signals["normalizedLabel"] not in LABELS or signals["duplicateState"] not in DUPLICATES:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    if signals["sourceValid"] and not signals["sourcePresent"]:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    supported_na = signals["normalizedLabel"] == "NOT_APPLICABLE" and signals["sourceValid"] and signals["reasoningAvailable"] and signals["duplicateState"] != "UNRESOLVED_CONFLICT" and signals["identityValid"]
    components = {"source": 30 if signals["sourceValid"] else 0, "value": 20 if signals["valueUsable"] else 0,
        "reasoning": 20 if signals["reasoningAvailable"] else 0, "label": {"HIGH": 15, "MEDIUM": 10, "LOW": 5}.get(signals["normalizedLabel"], 0),
        "captured": 10 if signals["capturedValid"] else 0, "duplicate": Decimal("0") if signals["duplicateState"] == "UNRESOLVED_CONFLICT" else Decimal("2.5") if signals["duplicateState"] == "RESOLVED_CONFLICT" else 5}
    hard = (not signals["sourceValid"] or (not signals["valueUsable"] and signals["normalizedLabel"] != "NOT_APPLICABLE")
        or signals["duplicateState"] == "UNRESOLVED_CONFLICT" or signals["normalizedLabel"] == "BLOCKED"
        or (signals["normalizedLabel"] == "NOT_APPLICABLE" and not supported_na) or not signals["identityValid"])
    raw = Decimal("100") if supported_na else sum(Decimal(str(value)) for value in components.values())
    display = min(raw, Decimal("39.99999")) if hard else raw
    band = "Blocked" if hard or display < 40 else "Low" if display < 60 else "Medium" if display < 80 else "High"
    return components, display, band, hard


def validate_review(event, actor):
    data = body(event)
    expected = {"projectRunId", "teamId", "expectedRevision", "idempotencyKey", "action", "reasonCode", "note", "original"}
    if set(data) - (expected | {"corrected"}) or not expected.issubset(data):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    project_id = data["projectRunId"]
    datapoint = (event.get("pathParameters") or {}).get("datapointHash", "")
    if not isinstance(project_id, str) or not re.fullmatch(OPAQUE, project_id) or not isinstance(datapoint, str) or not re.fullmatch(OPAQUE, datapoint):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    if data["action"] not in ACTIONS or data["reasonCode"] not in REASONS or isinstance(data["expectedRevision"], bool) or not isinstance(data["expectedRevision"], int) or data["expectedRevision"] < 0:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    if not isinstance(data["idempotencyKey"], str) or not re.fullmatch(UUID, data["idempotencyKey"]):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    note = data["note"]
    if not isinstance(note, str): raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    note = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", note).strip()
    if len(note) > 500: raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    original = data["original"]
    if not isinstance(original, dict) or set(original) != {"signals", "components", "calculatedScore", "calculatedBand"}:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    components, calculated, band, hard = compute(original["signals"])
    try:
        supplied_score = Decimal(str(original["calculatedScore"]))
    except (InvalidOperation, ValueError):
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400) from None
    if original["components"] != components or supplied_score != calculated or original["calculatedBand"] != band:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    corrected = data.get("corrected")
    if data["action"] == "CORRECT":
        if not isinstance(corrected, dict) or not corrected or set(corrected) - {"value", "source", "reasoning"}: raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
        for key in {"source", "reasoning"} & set(corrected):
            if not isinstance(corrected[key], str) or len(corrected[key]) > (2048 if key == "source" else 4000): raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
        if "value" in corrected and (isinstance(corrected["value"], (dict, list)) or len(str(corrected["value"])) > 2000): raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
        signals = dict(original["signals"])
        if "source" in corrected: signals["sourcePresent"] = bool(corrected["source"].strip()); signals["sourceValid"] = safe_source(corrected["source"])
        if "reasoning" in corrected: signals["reasoningAvailable"] = bool(corrected["reasoning"].strip())
        if "value" in corrected: signals["valueUsable"] = usable_value(corrected["value"])
        final_components, final_display, final_band, final_hard = compute(signals)
        final_score = Decimal("0") if final_hard else final_display
    elif corrected is not None:
        raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    elif data["action"] == "REJECT":
        final_components, final_score, final_band = components, Decimal("0"), "Blocked"
    else:
        final_components, final_score, final_band = components, Decimal("0") if hard else calculated, band
    validated = {"projectRunId": project_id, "datapointHash": datapoint, "teamId": team_for_write(actor, data["teamId"]), "expectedRevision": data["expectedRevision"],
        "idempotencyKey": data["idempotencyKey"], "action": data["action"], "reasonCode": data["reasonCode"], "privateNote": note,
        "correctedPatch": corrected or {}, "originalComponents": components, "originalCalculatedScore": calculated, "originalBand": band,
        "finalComponents": final_components, "finalScore": final_score, "finalBand": final_band}
    canonical = json.dumps(validated, sort_keys=True, separators=(",", ":"), default=str).encode()
    validated["requestFingerprint"] = hashlib.sha256(canonical).hexdigest()
    return validated


def put_review(event, actor):
    data = validate_review(event, actor); key = {"PK": f"TEAM#{data['teamId']}#PROJECT#{data['projectRunId']}", "SK": f"DATAPOINT#{data['datapointHash']}"}
    current = reviews.get_item(Key=key, ConsistentRead=True).get("Item")
    if current and current.get("teamId") != data["teamId"]: raise Rejected("FORBIDDEN")
    if current and current.get("idempotencyKey") == data["idempotencyKey"]:
        if current.get("requestFingerprint") != data["requestFingerprint"]: raise Rejected("IDEMPOTENCY_KEY_REUSED", 409)
        return {"revision": int(current["revision"]), "status": "IDEMPOTENT", "finalScore": current["finalScore"], "finalBand": current["finalBand"], "finalComponents": current["finalComponents"]}, data
    expected = data.pop("expectedRevision")
    if (current is None and expected != 0) or (current is not None and int(current.get("revision", -1)) != expected):
        raise Rejected("REVISION_CONFLICT", 409)
    now = datetime.now(timezone.utc); stamp = now.isoformat(timespec="milliseconds"); revision = expected + 1
    item = {**key, **data, "entityType": "CONFIDENCE_REVIEW", "reviewerUserId": actor["userId"], "createdAt": current.get("createdAt", stamp) if current else stamp,
        "updatedAt": stamp, "revision": revision, "expiresAt": int(now.timestamp()) + RETENTION}
    try:
        if expected == 0:
            reviews.put_item(Item=item, ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)")
        else:
            reviews.put_item(Item=item, ConditionExpression="revision = :revision", ExpressionAttributeValues={":revision": expected})
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException": raise Rejected("REVISION_CONFLICT", 409) from None
        raise
    return {"revision": revision, "status": "SAVED", "finalScore": data["finalScore"], "finalBand": data["finalBand"], "finalComponents": data["finalComponents"]}, data


def read_reviews(event, actor):
    params = event.get("queryStringParameters") or {}
    if set(params) - {"projectRunId", "teamId", "limit", "cursor"}: raise Rejected("INVALID_QUERY", 400)
    project_id = params.get("projectRunId", ""); limit = params.get("limit", "25")
    if not isinstance(project_id, str) or not re.fullmatch(OPAQUE, project_id) or not isinstance(limit, str) or not re.fullmatch(r"[1-9]\d?", limit) or int(limit) > 50: raise Rejected("INVALID_QUERY", 400)
    team_id = team_for_write(actor, params.get("teamId"))
    partition = f"TEAM#{team_id}#PROJECT#{project_id}"
    args = {"KeyConditionExpression": Key("PK").eq(partition), "Limit": int(limit), "ScanIndexForward": True}
    if "cursor" in params:
        try:
            if not isinstance(params["cursor"], str) or len(params["cursor"]) > 1024: raise ValueError()
            decoded = json.loads(base64.b64decode(params["cursor"].encode(), altchars=b"-_", validate=True).decode(), object_pairs_hook=unique_object)
            if set(decoded) != {"PK", "SK"} or decoded["PK"] != partition or not re.fullmatch(r"DATAPOINT#" + OPAQUE, decoded["SK"]): raise ValueError()
            args["ExclusiveStartKey"] = decoded
        except (ValueError, UnicodeError, TypeError): raise Rejected("INVALID_QUERY", 400) from None
    result = reviews.query(**args); now = int(time.time()); items = result.get("Items", [])
    if actor["role"] != "Administrator" and any(item.get("teamId") != actor["teamId"] for item in items): raise Rejected("FORBIDDEN")
    allowed = {"datapointHash", "originalComponents", "originalCalculatedScore", "originalBand", "action", "reasonCode", "privateNote", "correctedPatch", "finalComponents", "finalScore", "finalBand", "reviewerUserId", "createdAt", "updatedAt", "revision", "teamId"}
    safe_items = [{key: value for key, value in item.items() if key in allowed} for item in items if int(item.get("expiresAt", 0)) > now]
    last = result.get("LastEvaluatedKey"); cursor = base64.urlsafe_b64encode(json.dumps(last).encode()).decode() if last else None
    return {"reviews": safe_items, "nextCursor": cursor}, project_id, team_id


def confidence_event(event, actor):
    data = body(event)
    if set(data) != {"projectRunId", "teamId", "eventType", "metadata"} or not isinstance(data["projectRunId"], str) or not re.fullmatch(OPAQUE, data["projectRunId"]) or data["eventType"] not in {"SESSION_STARTED", "CALCULATION_COMPLETED"}: raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    data["teamId"] = team_for_write(actor, data["teamId"]); metadata = data["metadata"]
    if data["eventType"] == "SESSION_STARTED":
        if metadata != {"status": "STARTED"}: raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    else:
        count_fields = {"totalDatapoints", "high", "medium", "low", "blocked"}
        if not isinstance(metadata, dict) or set(metadata) != count_fields or any(isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 1000000 for value in metadata.values()) or metadata["totalDatapoints"] != sum(metadata[key] for key in ("high", "medium", "low", "blocked")):
            raise Rejected("INVALID_REVIEW_PAYLOAD", 400)
    return data


def lambda_handler(event, context):
    actor = {"userId": "UNKNOWN"}; request_id = context.aws_request_id
    try:
        authenticate(event, actor); route = event.get("routeKey", "")
        if route == "GET /app/confidence/reviews":
            result, project_id, team_id = read_reviews(event, actor); write_audit(actor, request_id, "CONFIDENCE_REVIEW_READ", "SUCCESS", {"projectRunId": project_id, "teamId": team_id, "status": "SUCCESS"}); return response(200, result)
        if route == "PUT /app/confidence/reviews/{datapointHash}":
            result, data = put_review(event, actor); event_type={"APPROVE":"CONFIDENCE_DATAPOINT_APPROVED","CORRECT":"CONFIDENCE_DATAPOINT_CORRECTED","REJECT":"CONFIDENCE_DATAPOINT_REJECTED"}[data["action"]]
            write_audit(actor, request_id, event_type, "SUCCESS", {key:data[key] for key in ("projectRunId","datapointHash","action","reasonCode","originalBand","finalBand","teamId")}); return response(200, result)
        if route == "POST /app/confidence/events":
            data=confidence_event(event,actor); event_type="CONFIDENCE_WORKBOOK_SESSION_STARTED" if data["eventType"]=="SESSION_STARTED" else "CONFIDENCE_CALCULATION_COMPLETED"
            write_audit(actor,request_id,event_type,"REPORTED",{"projectRunId":data["projectRunId"],**data["metadata"]});return response(202,{"accepted":True})
        raise Rejected("NOT_FOUND", 404)
    except Rejected as error:
        event_type = "CONFIDENCE_INVALID_REVIEW_PAYLOAD" if error.code.startswith("INVALID") else "CONFIDENCE_REVIEW_REQUEST_DENIED"
        try: write_audit(actor, request_id, event_type, "DENIED", {"reason": error.code})
        except Exception: return response(503, {"code": "SERVICE_UNAVAILABLE"})
        return response(error.status, {"code": error.code})
    except Exception:
        try: write_audit(actor, request_id, "CONFIDENCE_REVIEW_DEPENDENCY_FAILED", "FAILURE")
        except Exception: pass
        return response(503, {"code": "SERVICE_UNAVAILABLE"})
