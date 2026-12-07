"""Authenticated foundation. Never log events, headers, SDK errors or bodies."""
import base64
import json
import os
import re
import time
from datetime import datetime, timezone
from uuid import uuid4

import boto3
from botocore.config import Config

SDK_CONFIG = Config(connect_timeout=1, read_timeout=1, retries={"total_max_attempts": 1})
dynamodb = boto3.resource("dynamodb", config=SDK_CONFIG)
access = dynamodb.Table(os.environ["TABLE_NAME"])
audit = dynamodb.Table(os.environ["AUDIT_TABLE_NAME"])
cognito = boto3.client("cognito-idp", config=SDK_CONFIG)
ROLES = {"Administrator": "Administrators", "AssistantManager": "AssistantManagers"}
ROUTES = {"/", "/new-analysis", "/projects", "/ai-output-converter", "/confidence-review",
          "/analytics", "/master-data", "/user-administration", "/settings", "/help",
          "/auth/mfa-setup"}
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
EVENT_KEY = r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+00:00#" + UUID
MAX_BODY = 2048
RETENTION = 365 * 86400


class Rejected(Exception):
    def __init__(self, code, status=403):
        self.code, self.status = code, status


def response(status, payload):
    return {"statusCode": status, "headers": {"content-type": "application/json",
            "cache-control": "no-store"}, "body": json.dumps(payload)}


def write_audit(actor, request_id, event_type, outcome, metadata=None):
    now = datetime.now(timezone.utc)
    timestamp = now.isoformat(timespec="milliseconds")
    event_id = str(uuid4())
    audit.put_item(Item={
        "PK": f"USER#{actor['userId']}", "SK": f"EVENT#{timestamp}#{event_id}",
        "GSI1PK": "AUDIT", "GSI1SK": f"{timestamp}#{event_id}",
        "entityType": "AUDIT_EVENT", "eventId": event_id, "eventType": event_type,
        "actorUserId": actor["userId"], "actorRole": actor.get("role", "UNKNOWN"),
        "teamId": actor.get("teamId", "UNKNOWN"), "requestId": request_id,
        "occurredAt": timestamp, "expiresAt": int(now.timestamp()) + RETENTION,
        "outcome": outcome, "metadata": metadata or {},
    }, ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)")


def groups_from_claim(value):
    # HTTP API flattens JWT array claims; accept only known singleton roles.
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


def authenticate(event, actor, allow_recovery=False):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    sub = claims.get("sub", "")
    if isinstance(sub, str) and re.fullmatch(UUID, sub):
        actor["userId"] = sub
    else:
        raise Rejected("UNAUTHORIZED", 401)
    if (claims.get("token_use") != "access" or claims.get("iss") != os.environ["JWT_ISSUER"]
            or claims.get("client_id") != os.environ["CLIENT_ID"]):
        raise Rejected("UNAUTHORIZED", 401)
    authorization = {k.lower(): v for k, v in event.get("headers", {}).items()}.get("authorization", "")
    if not isinstance(authorization, str) or not authorization.startswith("Bearer "):
        raise Rejected("UNAUTHORIZED", 401)
    try:
        result = cognito.get_user(AccessToken=authorization[7:])
    except Exception as error:
        code = getattr(error, "response", {}).get("Error", {}).get("Code")
        if code in {"NotAuthorizedException", "UserNotFoundException", "UserNotConfirmedException"}:
            raise Rejected("UNAUTHORIZED", 401) from None
        raise
    attributes = {item["Name"]: item["Value"] for item in result["UserAttributes"]}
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
    replacement_value = profile.get("mfaReplacementRequired", False)
    if not isinstance(replacement_value, bool):
        raise Rejected("PROFILE_INCONSISTENT")
    replacement_required = replacement_value
    if replacement_required and (not isinstance(profile.get("mfaOperationId"), str)
            or not re.fullmatch(UUID, profile["mfaOperationId"])
            or profile.get("mfaRecoveryState") not in {"RESET_PENDING", "REENROLLMENT_REQUIRED", "FRESH_SIGN_IN_REQUIRED"}):
        raise Rejected("PROFILE_INCONSISTENT")
    if replacement_required and not allow_recovery:
        raise Rejected("MFA_REPLACEMENT_REQUIRED")
    email = attributes.get("email", "").strip().casefold()
    team_id = profile.get("teamId", "")
    role = profile.get("role")
    if (attributes.get("sub") != sub or attributes.get("email_verified") != "true"
            or not re.fullmatch(r"[^\s@]{1,64}@(forbesadvisor\.com|marketplace\.co)", email)
            or len(email) > 254 or profile.get("email") != email
            or profile.get("emailNormalized") != email or profile.get("entityType") != "USER"
            or not isinstance(team_id, str) or not re.fullmatch(r"[a-z0-9-]{2,50}", team_id)
            or attributes.get("custom:team_id") != team_id
            or role not in ROLES or groups_from_claim(claims.get("cognito:groups")) != [ROLES[role]]
            or not isinstance(profile.get("fullName"), str)
            or not 1 <= len(profile["fullName"].strip()) <= 200):
        raise Rejected("PROFILE_INCONSISTENT")
    team = access.get_item(Key={"PK": f"TEAM#{team_id}", "SK": "METADATA"}, ConsistentRead=True).get("Item")
    if not team or team.get("active") is not True or team.get("teamId") != team_id:
        raise Rejected("PROFILE_INCONSISTENT")
    actor.update(role=role, teamId=team_id)
    return {"userId": sub, "fullName": profile["fullName"], "email": email,
            "teamId": team_id, "role": role,
            "mfaReplacementRequired": replacement_required,
            "mfaRecoveryState": profile.get("mfaRecoveryState") if replacement_required else None,
            "permissions": {"projectScope": "all" if role == "Administrator" else "team",
                            "canReadAudit": role == "Administrator"}}


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate field")
        result[key] = value
    return result


def validate_telemetry(event, actor):
    # Bound the full gateway envelope as well as the decoded JSON body. This is
    # measured only in memory, never logged; metadata includes trusted JWT claims.
    if len(json.dumps(event).encode("utf-8")) > 16384:
        raise Rejected("INVALID_EVENT", 400)
    headers = {k.lower(): v for k, v in event.get("headers", {}).items()}
    if headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise Rejected("INVALID_EVENT", 400)
    body = event.get("body", "")
    if not isinstance(body, str) or len(body.encode("utf-8")) > MAX_BODY:
        raise Rejected("INVALID_EVENT", 400)
    try:
        if event.get("isBase64Encoded"):
            body = base64.b64decode(body, validate=True).decode("utf-8")
        data = json.loads(body, object_pairs_hook=unique_object)
    except (ValueError, UnicodeError):
        raise Rejected("INVALID_EVENT", 400) from None
    if (not isinstance(data, dict) or set(data) != {"eventType", "route", "metadata"}
            or data["eventType"] != "PAGE_VIEW" or not isinstance(data["route"], str)
            or data["route"] not in ROUTES or data["metadata"] != {}):
        raise Rejected("INVALID_EVENT", 400)
    if data["route"] == "/user-administration" and actor["role"] != "Administrator":
        raise Rejected("FORBIDDEN")
    return {"route": data["route"], "source": "CLIENT_REPORTED"}


def read_history(event):
    params = event.get("queryStringParameters") or {}
    if set(params) - {"limit", "cursor"}:
        raise Rejected("INVALID_QUERY", 400)
    limit = params.get("limit", "25")
    if not isinstance(limit, str) or not re.fullmatch(r"[1-9]\d?", limit) or int(limit) > 50:
        raise Rejected("INVALID_QUERY", 400)
    now = int(time.time())
    oldest = datetime.fromtimestamp(now - RETENTION, timezone.utc).isoformat(timespec="milliseconds")
    newest = datetime.fromtimestamp(now, timezone.utc).isoformat(timespec="milliseconds") + "~"
    args = {"IndexName": "GSI1", "KeyConditionExpression": "GSI1PK = :partition AND GSI1SK BETWEEN :oldest AND :newest",
            "ExpressionAttributeValues": {":partition": "AUDIT", ":oldest": oldest, ":newest": newest, ":now": now},
            "FilterExpression": "expiresAt > :now", "ScanIndexForward": False, "Limit": int(limit)}
    if "cursor" in params:
        try:
            cursor = params["cursor"]
            if not isinstance(cursor, str) or len(cursor) > 2048:
                raise ValueError()
            key = json.loads(base64.b64decode(cursor, altchars=b"-_", validate=True), object_pairs_hook=unique_object)
            if (not isinstance(key, dict) or set(key) != {"PK", "SK", "GSI1PK", "GSI1SK"}
                    or not all(isinstance(value, str) for value in key.values())
                    or key["GSI1PK"] != "AUDIT" or not re.fullmatch(EVENT_KEY, key["GSI1SK"])
                    or key["SK"] != "EVENT#" + key["GSI1SK"]
                    or not re.fullmatch("USER#(?:" + UUID + "|UNKNOWN)|AUDIT#ADMINISTRATION", key["PK"])):
                raise ValueError()
        except (ValueError, UnicodeError, TypeError):
            raise Rejected("INVALID_QUERY", 400) from None
        args["ExclusiveStartKey"] = key
    result = audit.query(**args)
    # Explicit projection at the response boundary: never echo legacy raw payloads.
    fields = {"eventId", "eventType", "actorUserId", "actorRole", "teamId", "requestId", "occurredAt", "outcome", "status"}
    events = [{key: value for key, value in item.items()
               if key in fields and isinstance(value, str) and len(value) <= 200}
              for item in result.get("Items", []) if int(item.get("expiresAt", 0)) > now]
    next_key = result.get("LastEvaluatedKey")
    return {"events": events, "nextCursor": base64.urlsafe_b64encode(json.dumps(next_key).encode()).decode() if next_key else None}


def lambda_handler(event, context):
    actor = {"userId": "UNKNOWN"}
    request_id = context.aws_request_id
    try:
        route = event.get("routeKey")
        profile = authenticate(event, actor, route == "GET /app/me")
        if os.environ["HANDLER_MODE"] == "history":
            if route != "GET /app/audit/events" or profile["role"] != "Administrator":
                raise Rejected("FORBIDDEN")
            result = read_history(event)
            write_audit(actor, request_id, "AUDIT_HISTORY_READ", "SUCCESS")
            return response(200, result)
        if route == "GET /app/me":
            write_audit(actor, request_id, "PROFILE_VALIDATED", "SUCCESS")
            return response(200, profile)
        if route == "POST /app/audit/events":
            metadata = validate_telemetry(event, actor)
            write_audit(actor, request_id, "UI_PAGE_VIEW", "REPORTED", metadata)
            return response(202, {"accepted": True})
        raise Rejected("NOT_FOUND", 404)
    except Rejected as error:
        try:
            write_audit(actor, request_id, "API_REQUEST_DENIED", "DENIED", {"reason": error.code})
        except Exception:
            return response(503, {"code": "SERVICE_UNAVAILABLE"})
        return response(error.status, {"code": error.code})
    except Exception:
        # Dependency failures cannot turn into anonymous/default-role access.
        try:
            write_audit(actor, request_id, "API_DEPENDENCY_FAILED", "FAILURE")
        except Exception:
            pass
        return response(503, {"code": "SERVICE_UNAVAILABLE"})
