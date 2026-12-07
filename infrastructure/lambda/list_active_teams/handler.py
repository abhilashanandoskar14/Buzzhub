import json
import logging
import os
import time
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import BotoCoreError, ClientError


TABLE_NAME = os.environ["TABLE_NAME"]
INDEX_NAME = os.environ.get(
    "INDEX_NAME",
    "ActiveTeamsIndex",
)
INDEX_PARTITION_KEY = os.environ.get(
    "INDEX_PARTITION_KEY",
    "ActiveTeamsPK",
)
ACTIVE_TEAMS_PARTITION = os.environ.get(
    "ACTIVE_TEAMS_PARTITION",
    "TEAM_STATUS#ACTIVE",
)
MAX_TEAM_RECORDS = int(
    os.environ.get("MAX_TEAM_RECORDS", "100")
)

logger = logging.getLogger()
logger.setLevel(logging.INFO)

_table = None


def get_table():
    global _table

    if _table is None:
        dynamodb = boto3.resource("dynamodb")
        _table = dynamodb.Table(TABLE_NAME)

    return _table


def build_response(
    status_code: int,
    body: dict[str, Any],
) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": (
                "public, max-age=60"
                if status_code == 200
                else "no-store"
            ),
        },
        "body": json.dumps(
            body,
            separators=(",", ":"),
        ),
    }


def load_active_teams() -> list[dict[str, str]]:
    records: list[dict[str, Any]] = []
    exclusive_start_key = None

    while len(records) < MAX_TEAM_RECORDS:
        query_arguments: dict[str, Any] = {
            "IndexName": INDEX_NAME,
            "KeyConditionExpression": Key(
                INDEX_PARTITION_KEY
            ).eq(
                ACTIVE_TEAMS_PARTITION
            ),
            "ProjectionExpression": (
                "#teamId, #teamName, #active"
            ),
            "ExpressionAttributeNames": {
                "#teamId": "teamId",
                "#teamName": "name",
                "#active": "active",
            },
            "Limit": MAX_TEAM_RECORDS - len(records),
            "ScanIndexForward": True,
        }

        if exclusive_start_key:
            query_arguments["ExclusiveStartKey"] = (
                exclusive_start_key
            )

        result = get_table().query(**query_arguments)

        records.extend(result.get("Items", []))

        exclusive_start_key = result.get(
            "LastEvaluatedKey"
        )

        if not exclusive_start_key:
            break

    teams_by_id: dict[str, dict[str, str]] = {}

    for record in records:
        if record.get("active") is not True:
            continue

        team_id = record.get("teamId")
        team_name = record.get("name")

        if not isinstance(team_id, str):
            continue

        if not isinstance(team_name, str):
            continue

        team_id = team_id.strip().casefold()
        team_name = team_name.strip()

        if not team_id or not team_name:
            continue

        teams_by_id[team_id] = {
            "teamId": team_id,
            "name": team_name,
        }

    return sorted(
        teams_by_id.values(),
        key=lambda team: (
            team["name"].casefold(),
            team["teamId"],
        ),
    )


def lambda_handler(event, context):
    del event

    request_id = getattr(
        context,
        "aws_request_id",
        "unknown",
    )
    started_at = time.perf_counter()

    try:
        teams = load_active_teams()

        duration_ms = round(
            (time.perf_counter() - started_at) * 1000,
            2,
        )

        logger.info(
            json.dumps(
                {
                    "event": "ACTIVE_TEAMS_LISTED",
                    "requestId": request_id,
                    "status": "SUCCEEDED",
                    "statusCode": 200,
                    "durationMs": duration_ms,
                    "resultCount": len(teams),
                    "resultTeamIds": [
                        team["teamId"]
                        for team in teams
                    ],
                },
                separators=(",", ":"),
            )
        )

        return build_response(
            200,
            {
                "teams": teams,
                "requestId": request_id,
            },
        )

    except (ClientError, BotoCoreError) as error:
        duration_ms = round(
            (time.perf_counter() - started_at) * 1000,
            2,
        )

        error_code = (
            error.response.get("Error", {}).get(
                "Code",
                "Unknown",
            )
            if isinstance(error, ClientError)
            else type(error).__name__
        )

        logger.exception(
            json.dumps(
                {
                    "event": "ACTIVE_TEAMS_LIST_FAILED",
                    "requestId": request_id,
                    "status": "FAILED",
                    "statusCode": 503,
                    "durationMs": duration_ms,
                    "errorCode": error_code,
                },
                separators=(",", ":"),
            )
        )

        return build_response(
            503,
            {
                "message": (
                    "Team information is temporarily "
                    "unavailable. Please try again."
                ),
                "requestId": request_id,
            },
        )

    except Exception as error:
        duration_ms = round(
            (time.perf_counter() - started_at) * 1000,
            2,
        )

        logger.exception(
            json.dumps(
                {
                    "event": "ACTIVE_TEAMS_LIST_FAILED",
                    "requestId": request_id,
                    "status": "FAILED",
                    "statusCode": 500,
                    "durationMs": duration_ms,
                    "errorCode": type(error).__name__,
                },
                separators=(",", ":"),
            )
        )

        return build_response(
            500,
            {
                "message": (
                    "An unexpected error occurred while "
                    "loading teams."
                ),
                "requestId": request_id,
            },
        )