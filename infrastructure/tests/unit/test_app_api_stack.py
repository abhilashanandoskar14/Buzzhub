import json

from aws_cdk.assertions import Match
from .test_infrastructure_stack import create_template


def test_one_api_public_route_and_confidence_routes_use_same_jwt_authorizer():
    template = create_template()
    template.resource_count_is("AWS::ApiGatewayV2::Api", 1)
    template.resource_count_is("AWS::ApiGatewayV2::Authorizer", 1)
    resources = template.to_json()["Resources"]
    routes = {r["Properties"]["RouteKey"]: r["Properties"] for r in resources.values() if r["Type"] == "AWS::ApiGatewayV2::Route"}
    assert set(routes) == {"GET /public/teams", "GET /app/me", "POST /app/audit/events", "GET /app/audit/events",
                           "GET /app/confidence/reviews", "PUT /app/confidence/reviews/{datapointHash}", "POST /app/confidence/events",
                           "GET /app/researcher-tags", "PUT /app/researcher-tags",
                           "GET /app/admin/mfa/users", "POST /app/admin/mfa/resets", "POST /app/mfa/self-change",
                           "POST /app/mfa/operations/{operationId}/step-up/start",
                           "POST /app/mfa/operations/{operationId}/step-up/complete",
                           "POST /app/mfa/operations/{operationId}/execute",
                           "POST /app/mfa/operations/{operationId}/self-associate",
                           "POST /app/mfa/operations/{operationId}/self-verify",
                           "GET /app/mfa/recovery/status", "POST /app/mfa/recovery/complete"}
    assert routes["GET /public/teams"]["AuthorizationType"] == "NONE"
    for route, props in routes.items():
        if "/app/" in route:
            assert props["AuthorizationType"] == "JWT"
            assert props["AuthorizationScopes"] == ["aws.cognito.signin.user.admin"]
    authorizer = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::ApiGatewayV2::Authorizer")
    assert authorizer["IdentitySource"] == ["$request.header.Authorization"]
    assert "UserPoolWebClient" in json.dumps(authorizer["JwtConfiguration"]["Audience"])
    assert "UserPool" in json.dumps(authorizer["JwtConfiguration"]["Issuer"])


def test_app_functions_have_scoped_permissions_and_no_cognito_admin_rights():
    resources = create_template().to_json()["Resources"]
    policies = [r["Properties"] for r in resources.values() if r["Type"] == "AWS::IAM::Policy"
                and any(name in json.dumps(r["Properties"].get("Roles")) for name in ("AppSessionRole", "AppAuditHistoryRole"))]
    assert len(policies) == 2
    for policy in policies:
        statements = policy["PolicyDocument"]["Statement"]
        actions = set()
        for statement in statements:
            values = statement["Action"]
            actions.update([values] if isinstance(values, str) else values)
            assert statement["Resource"] != "*"
            if "dynamodb:" in str(values):
                assert "dynamodb:LeadingKeys" in json.dumps(statement["Condition"])
        expected = {"dynamodb:GetItem", "dynamodb:PutItem", "logs:CreateLogStream", "logs:PutLogEvents"}
        if "AppAuditHistoryRole" in json.dumps(policy["Roles"]):
            expected.add("dynamodb:Query")
            query = next(s for s in statements if s["Action"] == "dynamodb:Query")
            assert "/index/GSI1" in json.dumps(query["Resource"])
            assert "AUDIT" in json.dumps(query["Condition"])
        assert actions == expected
    for logical_id, resource in resources.items():
        if resource["Type"] == "AWS::IAM::Role" and logical_id.startswith(("AppSessionRole", "AppAuditHistoryRole")):
            assert not resource["Properties"].get("ManagedPolicyArns")


def test_confidence_table_and_functions_are_cost_conscious():
    template = create_template()
    template.resource_count_is("AWS::DynamoDB::Table", 4)
    resources = template.to_json()["Resources"]
    audit = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::DynamoDB::Table" and r["Properties"]["TableName"].endswith("-audit"))
    assert [idx["IndexName"] for idx in audit["GlobalSecondaryIndexes"]] == ["GSI1"]
    assert audit["TimeToLiveSpecification"] == {"AttributeName": "expiresAt", "Enabled": True}
    access = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::DynamoDB::Table" and r["Properties"]["TableName"].endswith("-access"))
    assert access["TimeToLiveSpecification"] == {"AttributeName": "expiresAt", "Enabled": True}
    confidence = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::DynamoDB::Table" and r["Properties"]["TableName"].endswith("-confidence-reviews"))
    assert confidence["BillingMode"] == "PAY_PER_REQUEST"
    assert confidence["TimeToLiveSpecification"] == {"AttributeName": "expiresAt", "Enabled": True}
    assert confidence["SSESpecification"] == {"SSEEnabled": True}
    assert "GlobalSecondaryIndexes" not in confidence
    researcher_tags = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::DynamoDB::Table" and r["Properties"]["TableName"].endswith("-researcher-tags"))
    assert researcher_tags["BillingMode"] == "PAY_PER_REQUEST"
    assert researcher_tags["SSESpecification"] == {"SSEEnabled": True}
    assert "TimeToLiveSpecification" not in researcher_tags
    for name in ("session", "history"):
        template.has_resource_properties("AWS::Lambda::Function", Match.object_like({
            "FunctionName": f"buzzhub-dev-app-{name}", "MemorySize": 128, "Timeout": 8,
            "Runtime": "python3.14", "Architectures": ["arm64"],
        }))
        template.has_resource_properties("AWS::Logs::LogGroup", {
            "LogGroupName": f"/aws/lambda/buzzhub-dev-app-{name}", "RetentionInDays": 30,
        })
    template.has_resource_properties("AWS::Lambda::Function", Match.object_like({
        "FunctionName": "buzzhub-dev-confidence-review", "MemorySize": 128, "Timeout": 8,
        "Runtime": "python3.14", "Architectures": ["arm64"],
    }))
    template.has_resource_properties("AWS::Logs::LogGroup", {
        "LogGroupName": "/aws/lambda/buzzhub-dev-confidence-review", "RetentionInDays": 30,
    })
    template.has_resource_properties("AWS::Lambda::Function", Match.object_like({
        "FunctionName": "buzzhub-dev-researcher-tags", "MemorySize": 128, "Timeout": 8,
        "Runtime": "python3.14", "Architectures": ["arm64"],
    }))
    stage = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::ApiGatewayV2::Stage")
    assert stage["DefaultRouteSettings"]["ThrottlingRateLimit"] == 5
    assert stage["DefaultRouteSettings"]["ThrottlingBurstLimit"] == 10
    log_format = stage["AccessLogSettings"]["Format"]
    for forbidden in ("sourceIp", "userAgent", "Authorization", "body", "queryString"):
        assert forbidden not in log_format


def test_confidence_function_has_only_required_table_permissions():
    resources = create_template().to_json()["Resources"]
    policies = [r["Properties"] for r in resources.values() if r["Type"] == "AWS::IAM::Policy"
                and "ConfidenceReviewRole" in json.dumps(r["Properties"].get("Roles"))]
    assert len(policies) == 1
    statements = policies[0]["PolicyDocument"]["Statement"]
    actions = set()
    for statement in statements:
        values = statement["Action"]
        actions.update([values] if isinstance(values, str) else values)
        assert statement["Resource"] != "*"
        if "dynamodb:" in str(values):
            assert "dynamodb:LeadingKeys" in json.dumps(statement["Condition"])
    assert actions == {"logs:CreateLogStream", "logs:PutLogEvents", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"}


def test_mfa_management_auth_flow_and_permissions_are_narrowly_scoped():
    resources = create_template().to_json()["Resources"]
    client = next(r["Properties"] for r in resources.values() if r["Type"] == "AWS::Cognito::UserPoolClient")
    assert set(client["ExplicitAuthFlows"]) == {"ALLOW_ADMIN_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_USER_SRP_AUTH"}
    policies = [r["Properties"] for r in resources.values() if r["Type"] == "AWS::IAM::Policy" and "MfaManagementRole" in json.dumps(r["Properties"].get("Roles"))]
    assert len(policies) == 1
    statements = policies[0]["PolicyDocument"]["Statement"]
    actions = {action for statement in statements for action in ([statement["Action"]] if isinstance(statement["Action"], str) else statement["Action"])}
    assert actions == {
        "logs:CreateLogStream", "logs:PutLogEvents", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem",
        "cognito-idp:ListUsers", "cognito-idp:AdminGetUser", "cognito-idp:AdminListGroupsForUser",
        "cognito-idp:AdminInitiateAuth", "cognito-idp:AdminRespondToAuthChallenge",
        "cognito-idp:AdminUserGlobalSignOut", "cognito-idp:AdminDeleteSoftwareToken",
    }
    for statement in statements:
        assert statement["Resource"] != "*"
        if "dynamodb:" in json.dumps(statement["Action"]):
            assert "dynamodb:LeadingKeys" in json.dumps(statement.get("Condition"))
    # The MFA handler verifies the actor's and target's active team with GetItem.
    # Team records must remain read-only; no write action may gain TEAM# access.
    access_statements = [s for s in statements if "dynamodb:LeadingKeys" in json.dumps(s.get("Condition"))]
    for statement in access_statements:
        values = statement["Action"]
        statement_actions = {values} if isinstance(values, str) else set(values)
        keys = set(statement["Condition"]["ForAllValues:StringLike"]["dynamodb:LeadingKeys"])
        if "dynamodb:GetItem" in statement_actions and "TEAM#*" in keys:
            assert statement_actions == {"dynamodb:GetItem"}
    assert any(
        "dynamodb:GetItem" in ([s["Action"]] if isinstance(s["Action"], str) else s["Action"])
        and "TEAM#*" in s["Condition"]["ForAllValues:StringLike"]["dynamodb:LeadingKeys"]
        for s in access_statements
    )
