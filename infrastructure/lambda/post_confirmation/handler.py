import json
import os
import time
from datetime import datetime, timezone
from uuid import uuid4

import boto3
from botocore.exceptions import ClientError


TABLE_NAME = os.environ["TABLE_NAME"]
AUDIT_TABLE_NAME = os.environ["AUDIT_TABLE_NAME"]

AUDIT_RETENTION_DAYS = int(
    os.environ.get(
        "AUDIT_RETENTION_DAYS",
        "365",
    )
)

APPROVED_EMAIL_DOMAINS = {
    domain.strip().casefold()
    for domain in os.environ.get(
        "APPROVED_EMAIL_DOMAINS",
        "forbesadvisor.com,marketplace.co",
    ).split(",")
    if domain.strip()
}

ASSISTANT_MANAGER_GROUP = os.environ.get(
    "ASSISTANT_MANAGER_GROUP",
    "AssistantManagers",
)

dynamodb = boto3.resource("dynamodb")

table = dynamodb.Table(TABLE_NAME)
audit_table = dynamodb.Table(AUDIT_TABLE_NAME)

cognito = boto3.client("cognito-idp")


def is_approved_email(email: str) -> bool:
    local_part, separator, domain = (
        email.strip().casefold().rpartition("@")
    )

    return bool(
        separator
        and local_part
        and domain in APPROVED_EMAIL_DOMAINS
    )


def lambda_handler(event, context):
    attributes = event.get(
        "request",
        {},
    ).get(
        "userAttributes",
        {},
    )

    caller_context = event.get(
        "callerContext",
        {},
    )

    user_pool_id = event.get(
        "userPoolId",
        "",
    )

    username = event.get(
        "userName",
        "",
    )

    trigger_source = event.get(
        "triggerSource",
        "",
    )

    client_id = caller_context.get(
        "clientId",
        "",
    )

    user_id = attributes.get(
        "sub",
        "",
    ).strip()

    email = attributes.get(
        "email",
        "",
    ).strip().casefold()

    full_name = attributes.get(
        "name",
        "",
    ).strip()

    team_id = attributes.get(
        "custom:team_id",
        "",
    ).strip().casefold()

    if (
        not user_pool_id
        or not username
        or not user_id
    ):
        raise ValueError(
            "The confirmed Cognito user is incomplete."
        )

    if not full_name:
        raise ValueError(
            "The user profile requires a full name."
        )

    if not is_approved_email(email):
        raise ValueError(
            "The confirmed email domain is not approved."
        )

    try:
        team_response = table.get_item(
            Key={
                "PK": f"TEAM#{team_id}",
                "SK": "METADATA",
            },
            ConsistentRead=True,
        )

        team = team_response.get("Item")

        if (
            not team
            or team.get("active") is not True
        ):
            raise ValueError(
                "The selected BuzzHub team is not active."
            )

        timestamp = datetime.now(
            timezone.utc
        ).isoformat(
            timespec="milliseconds"
        )

        table.update_item(
            Key={
                "PK": f"USER#{user_id}",
                "SK": "PROFILE",
            },
            UpdateExpression=(
                "SET "
                "#entityType = :entityType, "
                "#email = :email, "
                "#emailNormalized = :emailNormalized, "
                "#fullName = :fullName, "
                "#teamId = :teamId, "
                "#userRole = "
                "if_not_exists(#userRole, :userRole), "
                "#userStatus = "
                "if_not_exists(#userStatus, :userStatus), "
                "#createdAt = "
                "if_not_exists(#createdAt, :createdAt), "
                "#updatedAt = :updatedAt, "
                "#gsi1pk = :gsi1pk, "
                "#gsi1sk = :gsi1sk"
            ),
            ExpressionAttributeNames={
                "#entityType": "entityType",
                "#email": "email",
                "#emailNormalized": "emailNormalized",
                "#fullName": "fullName",
                "#teamId": "teamId",
                "#userRole": "role",
                "#userStatus": "status",
                "#createdAt": "createdAt",
                "#updatedAt": "updatedAt",
                "#gsi1pk": "GSI1PK",
                "#gsi1sk": "GSI1SK",
            },
            ExpressionAttributeValues={
                ":entityType": "USER",
                ":email": email,
                ":emailNormalized": email,
                ":fullName": full_name,
                ":teamId": team_id,
                ":userRole": "AssistantManager",
                ":userStatus": "ACTIVE",
                ":createdAt": timestamp,
                ":updatedAt": timestamp,
                ":gsi1pk": f"TEAM#{team_id}",
                ":gsi1sk": f"USER#{user_id}",
            },
        )

        cognito.admin_add_user_to_group(
            UserPoolId=user_pool_id,
            Username=username,
            GroupName=ASSISTANT_MANAGER_GROUP,
        )

        event_id = str(uuid4())

        expires_at = int(time.time()) + (
            AUDIT_RETENTION_DAYS
            * 24
            * 60
            * 60
        )

        audit_table.put_item(
            Item={
                "PK": f"USER#{user_id}",
                "SK": (
                    f"EVENT#{timestamp}#{event_id}"
                ),
                "GSI1PK": "AUDIT",
                "GSI1SK": (
                    f"{timestamp}#{event_id}"
                ),
                "entityType": "AUDIT_EVENT",
                "eventId": event_id,
                "eventType": (
                    "AUTH_REGISTRATION_SUCCEEDED"
                ),
                "feature": "Authentication",
                "action": "REGISTER_ACCOUNT",
                "outcome": "SUCCESS",
                "actorUserId": user_id,
                "actorEmail": email,
                "actorName": full_name,
                "teamId": team_id,
                "assignedRole": (
                    "AssistantManager"
                ),
                "userPoolId": user_pool_id,
                "clientId": (
                    client_id or "UNKNOWN"
                ),
                "triggerSource": (
                    trigger_source or "UNKNOWN"
                ),
                "occurredAt": timestamp,
                "requestId": (
                    context.aws_request_id
                ),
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
                    "event": (
                        "registration_succeeded"
                    ),
                    "outcome": "SUCCESS",
                    "requestId": (
                        context.aws_request_id
                    ),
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
                    "event": (
                        "post_confirmation_failed"
                    ),
                    "outcome": "FAILURE",
                    "errorCode": error_code,
                    "requestId": (
                        context.aws_request_id
                    ),
                }
            )
        )

        raise RuntimeError(
            "The BuzzHub user profile could not "
            "be provisioned and audited."
        ) from error

    return event