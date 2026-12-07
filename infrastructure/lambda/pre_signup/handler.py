import os
import re

import boto3
from botocore.exceptions import ClientError


TABLE_NAME = os.environ["TABLE_NAME"]

APPROVED_EMAIL_DOMAINS = {
    domain.strip().casefold()
    for domain in os.environ.get(
        "APPROVED_EMAIL_DOMAINS",
        "forbesadvisor.com,marketplace.co",
    ).split(",")
    if domain.strip()
}

TEAM_ID_PATTERN = re.compile(r"^[a-z0-9-]{2,50}$")

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(TABLE_NAME)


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
    del context

    attributes = (
        event.get("request", {})
        .get("userAttributes", {})
    )

    email = attributes.get("email", "").strip()

    team_id = (
        attributes
        .get("custom:team_id", "")
        .strip()
        .casefold()
    )

    if not is_approved_email(email):
        raise ValueError(
            "Registration is limited to approved "
            "BuzzHub email domains."
        )

    if not TEAM_ID_PATTERN.fullmatch(team_id):
        raise ValueError(
            "Select a valid BuzzHub team."
        )

    try:
        response = table.get_item(
            Key={
                "PK": f"TEAM#{team_id}",
                "SK": "METADATA",
            },
            ConsistentRead=True,
        )
    except ClientError as error:
        error_code = (
            error.response
            .get("Error", {})
            .get("Code", "Unknown")
        )

        print(
            {
                "event": "team_validation_failed",
                "errorCode": error_code,
            }
        )

        raise RuntimeError(
            "Registration validation is "
            "temporarily unavailable."
        ) from error

    team = response.get("Item")

    if not team or team.get("active") is not True:
        raise ValueError(
            "The selected BuzzHub team is not active."
        )

    return event