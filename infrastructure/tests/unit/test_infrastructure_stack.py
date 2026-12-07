import json

from aws_cdk import App, Environment
from aws_cdk.assertions import Match, Template

from infrastructure.infrastructure_stack import BuzzHubAuthStack


def create_template() -> Template:
    app = App()

    stack = BuzzHubAuthStack(
        app,
        "BuzzHubAuthTestStack",
        env=Environment(
            account="123456789012",
            region="ap-south-1",
        ),
    )

    return Template.from_stack(stack)


def test_authentication_resources_are_created() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::Cognito::UserPool",
        1,
    )

    template.resource_count_is(
        "AWS::Cognito::UserPoolClient",
        1,
    )

    template.resource_count_is(
        "AWS::Cognito::UserPoolGroup",
        2,
    )

    template.has_resource_properties(
        "AWS::Lambda::Function",
        Match.object_like(
            {
                "FunctionName": (
                    "buzzhub-dev-post-authentication"
                ),
                "Runtime": "python3.14",
                "Architectures": ["arm64"],
                "Handler": "handler.lambda_handler",
            }
        ),
    )


def test_cognito_security_configuration() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::Cognito::UserPool",
        Match.object_like(
            {
                "UserPoolTier": "LITE",
                "MfaConfiguration": "OPTIONAL",
                "EnabledMfas": [
                    "SOFTWARE_TOKEN_MFA"
                ],
                "Policies": {
                    "PasswordPolicy": (
                        Match.object_like(
                            {
                                "MinimumLength": 12,
                                "RequireLowercase": True,
                                "RequireNumbers": True,
                                "RequireSymbols": True,
                                "RequireUppercase": True,
                            }
                        )
                    )
                },
                "LambdaConfig": (
                    Match.object_like(
                        {
                            "PreSignUp": (
                                Match.any_value()
                            ),
                            "PostConfirmation": (
                                Match.any_value()
                            ),
                            "PostAuthentication": (
                                Match.any_value()
                            ),
                        }
                    )
                ),
            }
        ),
    )


def test_access_table_uses_on_demand_billing() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::DynamoDB::Table",
        Match.object_like(
            {
                "TableName": "buzzhub-dev-access",
                "BillingMode": "PAY_PER_REQUEST",
                "KeySchema": [
                    {
                        "AttributeName": "PK",
                        "KeyType": "HASH",
                    },
                    {
                        "AttributeName": "SK",
                        "KeyType": "RANGE",
                    },
                ],
            }
        ),
    )


def test_audit_table_has_one_year_ttl_support() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::DynamoDB::Table",
        Match.object_like(
            {
                "TableName": "buzzhub-dev-audit",
                "BillingMode": "PAY_PER_REQUEST",
                "TimeToLiveSpecification": {
                    "AttributeName": "expiresAt",
                    "Enabled": True,
                },
                "PointInTimeRecoverySpecification": (
                    Match.object_like(
                        {
                            "PointInTimeRecoveryEnabled": True,
                        }
                    )
                ),
                "SSESpecification": {
                    "SSEEnabled": True,
                },
            }
        ),
    )

    audit = next(
        resource
        for resource in template.to_json()["Resources"].values()
        if resource["Type"] == "AWS::DynamoDB::Table"
        and resource["Properties"].get("TableName") == "buzzhub-dev-audit"
    )
    assert audit["Properties"]["DeletionProtectionEnabled"] is True
    assert audit["Properties"]["PointInTimeRecoverySpecification"] == {
        "PointInTimeRecoveryEnabled": True,
        "RecoveryPeriodInDays": 35,
    }
    assert audit["DeletionPolicy"] == "Retain"
    assert audit["UpdateReplacePolicy"] == "Retain"


def test_login_audit_function_uses_audit_table() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::Lambda::Function",
        Match.object_like(
            {
                "FunctionName": (
                    "buzzhub-dev-post-authentication"
                ),
                "Environment": {
                    "Variables": (
                        Match.object_like(
                            {
                                "AUDIT_TABLE_NAME": (
                                    Match.any_value()
                                ),
                                "AUDIT_RETENTION_DAYS": "365",
                            }
                        )
                    )
                },
                "Timeout": 5,
                "MemorySize": 128,
            }
        ),
    )


def test_login_log_group_has_retention() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::Logs::LogGroup",
        Match.object_like(
            {
                "LogGroupName": (
                    "/aws/lambda/"
                    "buzzhub-dev-post-authentication"
                ),
                "RetentionInDays": 30,
            }
        ),
    )


def test_group_permission_is_not_account_wide() -> None:
    template = create_template()
    resources = template.to_json()["Resources"]

    matching_policies = []

    for resource in resources.values():
        if resource.get("Type") != "AWS::IAM::Policy":
            continue

        properties = resource.get("Properties", {})

        if (
            properties.get("PolicyName")
            == "buzzhub-dev-post-confirmation-group"
        ):
            matching_policies.append(properties)

    assert len(matching_policies) == 1

    statements = matching_policies[0][
        "PolicyDocument"
    ]["Statement"]

    matching_statements = [
        statement
        for statement in statements
        if statement.get("Action")
        == "cognito-idp:AdminAddUserToGroup"
    ]

    assert len(matching_statements) == 1

    permission_resource = matching_statements[0][
        "Resource"
    ]

    assert permission_resource != "*"
    assert isinstance(permission_resource, dict)
    assert "Fn::GetAtt" in permission_resource


def test_public_active_team_api_is_created() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::ApiGatewayV2::Api",
        1,
    )

    template.has_resource_properties(
        "AWS::ApiGatewayV2::Api",
        Match.object_like(
            {
                "Name": "buzzhub-dev-public-api",
                "ProtocolType": "HTTP",
                "CorsConfiguration": (
                    Match.object_like(
                        {
                            "AllowOrigins": [
                                (
                                "https://"
                                "d2cd2oc9mvzuli."
                                "cloudfront.net"
                            ),
                            "http://localhost:5173",
                        ],
                            "AllowMethods": ["GET", "POST", "PUT"],
                            "AllowHeaders": [
                                "content-type", "authorization"
                            ],
                            "MaxAge": 3600,
                        }
                    )
                ),
            }
        ),
    )

    template.has_resource_properties(
        "AWS::ApiGatewayV2::Route",
        Match.object_like(
            {
                "RouteKey": "GET /public/teams",
                "Target": Match.any_value(),
            }
        ),
    )


def test_public_api_is_logged_and_throttled() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::ApiGatewayV2::Stage",
        Match.object_like(
            {
                "StageName": "$default",
                "AutoDeploy": True,
                "DefaultRouteSettings": (
                    Match.object_like(
                        {
                            "ThrottlingRateLimit": 5,
                            "ThrottlingBurstLimit": 10,
                        }
                    )
                ),
                "AccessLogSettings": (
                    Match.object_like(
                        {
                            "DestinationArn": (
                                Match.any_value()
                            ),
                            "Format": (
                                Match.string_like_regexp(
                                    ".*requestId.*"
                                )
                            ),
                        }
                    )
                ),
            }
        ),
    )


def test_active_team_lambda_is_configured() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::Lambda::Function",
        Match.object_like(
            {
                "FunctionName": (
                    "buzzhub-dev-list-active-teams"
                ),
                "Runtime": "python3.14",
                "Architectures": ["arm64"],
                "Handler": "handler.lambda_handler",
                "MemorySize": 128,
                "Timeout": 5,
                "Environment": {
                    "Variables": (
                        Match.object_like(
                            {
                                "TABLE_NAME": (
                                    Match.any_value()
                                ),
                                "INDEX_NAME": (
                                    "ActiveTeamsIndex"
                                ),
                                "INDEX_PARTITION_KEY": (
                                    "ActiveTeamsPK"
                                ),
                                "ACTIVE_TEAMS_PARTITION": (
                                    "TEAM_STATUS#ACTIVE"
                                ),
                                "MAX_TEAM_RECORDS": "100",
                            }
                        )
                    )
                },
            }
        ),
    )


def test_active_team_logs_have_retention() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::Logs::LogGroup",
        Match.object_like(
            {
                "LogGroupName": (
                    "/aws/lambda/"
                    "buzzhub-dev-list-active-teams"
                ),
                "RetentionInDays": 30,
            }
        ),
    )

    template.has_resource_properties(
        "AWS::Logs::LogGroup",
        Match.object_like(
            {
                "LogGroupName": (
                    "/aws/apigateway/"
                    "buzzhub-dev-public-api"
                ),
                "RetentionInDays": 30,
            }
        ),
    )


def test_active_team_lambda_has_query_only_access() -> None:
    template = create_template()
    resources = template.to_json()["Resources"]

    query_statements = []

    for resource in resources.values():
        if resource.get("Type") != "AWS::IAM::Policy":
            continue

        if "ListActiveTeamsFunctionServiceRole" not in json.dumps(resource.get("Properties", {}).get("Roles", [])):
            continue

        statements = (
            resource.get("Properties", {})
            .get("PolicyDocument", {})
            .get("Statement", [])
        )

        for statement in statements:
            actions = statement.get("Action", [])

            if isinstance(actions, str):
                actions = [actions]

            if "dynamodb:Query" in actions:
                query_statements.append(statement)

    assert len(query_statements) == 1

    query_actions = query_statements[0]["Action"]

    if isinstance(query_actions, str):
        query_actions = [query_actions]

    assert set(query_actions) == {
        "dynamodb:Query"
    }

    forbidden_actions = {
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:Scan",
    }

    assert forbidden_actions.isdisjoint(
        set(query_actions)
    )

    permission_resources = json.dumps(
        query_statements[0]["Resource"]
    )

    assert "AccessTable" in permission_resources
    assert "index" in permission_resources
    assert "ActiveTeamsIndex" in permission_resources
    assert "index/*" not in permission_resources


def test_active_teams_index_is_isolated() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::DynamoDB::Table",
        Match.object_like(
            {
                "TableName": "buzzhub-dev-access",
                "GlobalSecondaryIndexes": (
                    Match.array_with(
                        [
                            Match.object_like(
                                {
                                    "IndexName": (
                                        "ActiveTeamsIndex"
                                    ),
                                    "KeySchema": [
                                        {
                                            "AttributeName": (
                                                "ActiveTeamsPK"
                                            ),
                                            "KeyType": "HASH",
                                        },
                                        {
                                            "AttributeName": (
                                                "ActiveTeamsSK"
                                            ),
                                            "KeyType": "RANGE",
                                        },
                                    ],
                                    "Projection": {
                                        "ProjectionType": (
                                            "INCLUDE"
                                        ),
                                        "NonKeyAttributes": [
                                            "teamId",
                                            "name",
                                            "active",
                                        ],
                                    },
                                }
                            )
                        ]
                    )
                ),
            }
        ),
    )


def test_team_seeders_apply_current_team_list() -> None:
    template = create_template()
    resources = template.to_json()["Resources"]

    team_resources = [
        resource
        for resource in resources.values()
        if resource.get("Type") == "Custom::AWS"
    ]

    assert len(team_resources) == 6

    serialized_resources = json.dumps(
        team_resources
    )

    active_team_ids = [
        "TEAM#finserv",
        "TEAM#smb",
        "TEAM#education",
        "TEAM#home",
        "TEAM#health",
    ]

    for team_id in active_team_ids:
        assert team_id in serialized_resources

    assert (
        serialized_resources.count(
            "TEAM_STATUS#ACTIVE"
        )
        >= 5
    )

    assert (
        serialized_resources.count(
            "ActiveTeamsPK"
        )
        >= 6
    )

    assert (
        serialized_resources.count(
            "ActiveTeamsSK"
        )
        >= 6
    )

    assert "TEAM#legal" in serialized_resources
    assert "team-legal-inactive" in serialized_resources


def test_public_api_logs_exclude_visitor_identifiers() -> None:
    template = create_template()
    resources = template.to_json()["Resources"]

    stages = [
        resource
        for resource in resources.values()
        if resource.get("Type")
        == "AWS::ApiGatewayV2::Stage"
    ]

    assert len(stages) == 1

    log_format = stages[0]["Properties"][
        "AccessLogSettings"
    ]["Format"]

    forbidden_values = (
        "sourceIp",
        "$context.identity.sourceIp",
        "userAgent",
        "$context.identity.userAgent",
    )

    for forbidden_value in forbidden_values:
        assert forbidden_value not in log_format

    required_values = (
        "$context.requestId",
        "$context.requestTime",
        "$context.httpMethod",
        "$context.routeKey",
        "$context.status",
        "$context.responseLength",
        "$context.integrationErrorMessage",
    )

    for required_value in required_values:
        assert required_value in log_format

def test_registration_function_uses_audit_table() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::Lambda::Function",
        Match.object_like(
            {
                "FunctionName": (
                    "buzzhub-dev-post-confirmation"
                ),
                "Environment": {
                    "Variables": (
                        Match.object_like(
                            {
                                "AUDIT_TABLE_NAME": (
                                    Match.any_value()
                                ),
                                "AUDIT_RETENTION_DAYS": (
                                    "365"
                                ),
                            }
                        )
                    )
                },
            }
        ),
    )


def test_registration_function_can_write_audit() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::IAM::Policy",
        Match.object_like(
            {
                "PolicyDocument": (
                    Match.object_like(
                        {
                            "Statement": (
                                Match.array_with(
                                    [
                                        Match.object_like(
                                            {
                                                "Action": (
                                                    "dynamodb:PutItem"
                                                ),
                                                "Effect": "Allow",
                                            }
                                        )
                                    ]
                                )
                            )
                        }
                    )
                ),
                "Roles": [
                    {
                        "Ref": (
                            Match.string_like_regexp(
                                "PostConfirmation"
                                "FunctionServiceRole"
                            )
                        )
                    }
                ],
            }
        ),
    )

def test_registration_functions_use_domain_allowlist() -> None:
    template = create_template()

    expected_environment = {
        "Variables": (
            Match.object_like(
                {
                    "APPROVED_EMAIL_DOMAINS": (
                        "forbesadvisor.com,"
                        "marketplace.co"
                    )
                }
            )
        )
    }

    template.has_resource_properties(
        "AWS::Lambda::Function",
        Match.object_like(
            {
                "FunctionName": (
                    "buzzhub-dev-pre-signup"
                ),
                "Environment": (
                    expected_environment
                ),
            }
        ),
    )

    template.has_resource_properties(
        "AWS::Lambda::Function",
        Match.object_like(
            {
                "FunctionName": (
                    "buzzhub-dev-post-confirmation"
                ),
                "Environment": (
                    expected_environment
                ),
            }
        ),
    )


def test_public_api_allows_live_and_local_frontends() -> None:
    template = create_template()

    template.has_resource_properties(
        "AWS::ApiGatewayV2::Api",
        Match.object_like(
            {
                "Name": "buzzhub-dev-public-api",
                "CorsConfiguration": (
                    Match.object_like(
                        {
                            "AllowOrigins": [
                                (
                                    "https://"
                                    "d2cd2oc9mvzuli."
                                    "cloudfront.net"
                                ),
                                "http://localhost:5173",
                            ],
                            "AllowMethods": [
                                "GET",
                                "POST",
                                "PUT",
                            ],
                            "AllowHeaders": [
                                "content-type",
                                "authorization",
                            ],
                            "MaxAge": 3600,
                        }
                    )
                ),
            }
        ),
    )
