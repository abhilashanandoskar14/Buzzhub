import json
import os
import time
from datetime import datetime, timezone
from uuid import uuid4

import boto3
from botocore.exceptions import ClientError


AUDIT_TABLE_NAME = os.environ["AUDIT_TABLE_NAME"]
AUDIT_RETENTION_DAYS = int(
    os.environ.get("AUDIT_RETENTION_DAYS", "365")
)

dynamodb = boto3.resource("dynamodb")
audit_table = dynamodb.Table(AUDIT_TABLE_NAME)


def lambda_handler(event, context):
    attributes = event.get("request", {}).get(
        "userAttributes",
        {},
    )
    request_details = event.get("request", {})
    caller_context = event.get("callerContext", {})

    user_id = attributes.get("sub", "").strip()
    email = attributes.get("email", "").strip().casefold()
    full_name = attributes.get("name", "").strip()
    team_id = (
        attributes.get("custom:team_id", "")
        .strip()
        .casefold()
    )

    user_pool_id = event.get("userPoolId", "")
    client_id = caller_context.get("clientId", "")
    trigger_source = event.get("triggerSource", "")

    if not user_id or not email or not user_pool_id:
        raise ValueError(
            "The authenticated Cognito user is incomplete."
        )

    timestamp = datetime.now(
        timezone.utc
    ).isoformat(timespec="milliseconds")

    event_id = str(uuid4())

    expires_at = int(time.time()) + (
        AUDIT_RETENTION_DAYS * 24 * 60 * 60
    )

    try:
        audit_table.put_item(
            Item={
                "PK": f"USER#{user_id}",
                "SK": f"EVENT#{timestamp}#{event_id}",
                "GSI1PK": "AUDIT",
                "GSI1SK": f"{timestamp}#{event_id}",
                "entityType": "AUDIT_EVENT",
                "eventId": event_id,
                "eventType": "AUTH_LOGIN_SUCCEEDED",
                "feature": "Authentication",
                "action": "SIGN_IN",
                "outcome": "SUCCESS",
                "actorUserId": user_id,
                "actorEmail": email,
                "actorName": full_name or "UNKNOWN",
                "teamId": team_id or "UNKNOWN",
                "userPoolId": user_pool_id,
                "clientId": client_id or "UNKNOWN",
                "triggerSource": trigger_source or "UNKNOWN",
                "newDeviceUsed": bool(
                    request_details.get(
                        "newDeviceUsed",
                        False,
                    )
                ),
                "occurredAt": timestamp,
                "requestId": context.aws_request_id,
                "expiresAt": expires_at,
            },
            ConditionExpression=(
                "attribute_not_exists(PK) "
                "AND attribute_not_exists(SK)"
            ),
        )

        print(
            json.dumps(
                {
                    "event": "authentication_succeeded",
                    "outcome": "SUCCESS",
                    "requestId": context.aws_request_id,
                }
            )
        )

    except ClientError as error:
        error_code = error.response.get(
            "Error",
            {},
        ).get(
            "Code",
            "Unknown",
        )

        print(
            json.dumps(
                {
                    "event": "authentication_audit_failed",
                    "outcome": "FAILURE",
                    "errorCode": error_code,
                    "requestId": context.aws_request_id,
                }
            )
        )

        raise RuntimeError(
            "Sign-in could not be completed because "
            "its audit record failed."
        ) from error

    return event