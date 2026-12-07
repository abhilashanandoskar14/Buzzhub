from pathlib import Path
import hashlib
import subprocess
import sys

from aws_cdk import (
    CfnOutput,
    Duration,
    IgnoreMode,
    RemovalPolicy,
    Stack,
    Tags,
    aws_apigatewayv2 as apigwv2,
    aws_apigatewayv2_authorizers as apigwv2_authorizers,
    aws_apigatewayv2_integrations as apigwv2_integrations,
    aws_cognito as cognito,
    aws_dynamodb as dynamodb,
    aws_iam as iam,
    aws_lambda as lambda_,
    aws_logs as logs,
    custom_resources as cr,
)
from constructs import Construct


PYTHON_LAMBDA_ASSET_EXCLUDES = (
    "__pycache__",
    "__pycache__/**",
    "**/__pycache__",
    "**/__pycache__/**",
    "*.pyc",
    "**/*.pyc",
    "*.pyo",
    "**/*.pyo",
)


def python_lambda_code(path: Path) -> lambda_.AssetCode:
    return lambda_.Code.from_asset(
        str(path),
        exclude=list(PYTHON_LAMBDA_ASSET_EXCLUDES),
        ignore_mode=IgnoreMode.GLOB,
    )


def mfa_management_code(root: Path) -> lambda_.AssetCode:
    source = root / "lambda" / "mfa_management"
    inputs = [root / "build_mfa_asset.py", *sorted(p for p in source.rglob("*") if p.is_file())]
    fingerprint = hashlib.sha256()
    for item in inputs:
        fingerprint.update(item.relative_to(root).as_posix().encode())
        fingerprint.update(item.read_bytes())
    staging_root = root / ".mfa-staging"
    staging = staging_root / fingerprint.hexdigest()
    if staging.exists():
        return python_lambda_code(staging)
    staging_root.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [sys.executable, str(root / "build_mfa_asset.py"), str(staging)],
        check=True,
    )
    return python_lambda_code(staging)


class BuzzHubAuthStack(Stack):
    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        environment_name = "dev"
        resource_prefix = f"buzzhub-{environment_name}"

        lambda_root = (
            Path(__file__).resolve().parents[1]
            / "lambda"
        )

        Tags.of(self).add("Application", "BuzzHub")
        Tags.of(self).add("Environment", environment_name)
        Tags.of(self).add("ManagedBy", "AWS-CDK")

        # ============================================================
        # Access data
        # ============================================================

        access_table = dynamodb.Table(
            self,
            "AccessTable",
            table_name=f"{resource_prefix}-access",
            partition_key=dynamodb.Attribute(
                name="PK",
                type=dynamodb.AttributeType.STRING,
            ),
            sort_key=dynamodb.Attribute(
                name="SK",
                type=dynamodb.AttributeType.STRING,
            ),
            billing_mode=(
                dynamodb.BillingMode.PAY_PER_REQUEST
            ),
            encryption=(
                dynamodb.TableEncryption.AWS_MANAGED
            ),
            # MFA operation state is short lived. Existing profile/team rows do
            # not set expiresAt and are unaffected by this item-level TTL.
            time_to_live_attribute="expiresAt",
            point_in_time_recovery_specification=(
                dynamodb.PointInTimeRecoverySpecification(
                    point_in_time_recovery_enabled=False,
                )
            ),
            deletion_protection=False,
            removal_policy=RemovalPolicy.DESTROY,
        )

        access_table.add_global_secondary_index(
            index_name="GSI1",
            partition_key=dynamodb.Attribute(
                name="GSI1PK",
                type=dynamodb.AttributeType.STRING,
            ),
            sort_key=dynamodb.Attribute(
                name="GSI1SK",
                type=dynamodb.AttributeType.STRING,
            ),
            projection_type=(
                dynamodb.ProjectionType.ALL
            ),
        )
        access_table.add_global_secondary_index(
            index_name="ActiveTeamsIndex",
            partition_key=dynamodb.Attribute(
                name="ActiveTeamsPK",
                type=dynamodb.AttributeType.STRING,
            ),
            sort_key=dynamodb.Attribute(
                name="ActiveTeamsSK",
                type=dynamodb.AttributeType.STRING,
            ),
            projection_type=(
                dynamodb.ProjectionType.INCLUDE
            ),
            non_key_attributes=[
                "teamId",
                "name",
                "active",
            ],
        )

        # ============================================================
        # One-year audit data
        # ============================================================

        audit_table = dynamodb.Table(
            self,
            "AuditTable",
            table_name=f"{resource_prefix}-audit",
            partition_key=dynamodb.Attribute(
                name="PK",
                type=dynamodb.AttributeType.STRING,
            ),
            sort_key=dynamodb.Attribute(
                name="SK",
                type=dynamodb.AttributeType.STRING,
            ),
            billing_mode=(
                dynamodb.BillingMode.PAY_PER_REQUEST
            ),
            encryption=(
                dynamodb.TableEncryption.AWS_MANAGED
            ),
            time_to_live_attribute="expiresAt",
            point_in_time_recovery_specification=(
                dynamodb.PointInTimeRecoverySpecification(
                    point_in_time_recovery_enabled=True,
                    recovery_period_in_days=35,
                )
            ),
            deletion_protection=True,
            removal_policy=RemovalPolicy.RETAIN,
        )

        audit_table.add_global_secondary_index(
            index_name="GSI1",
            partition_key=dynamodb.Attribute(
                name="GSI1PK",
                type=dynamodb.AttributeType.STRING,
            ),
            sort_key=dynamodb.Attribute(
                name="GSI1SK",
                type=dynamodb.AttributeType.STRING,
            ),
            projection_type=(
                dynamodb.ProjectionType.ALL
            ),
        )

        # ============================================================
        # One-year Confidence Review decisions
        # ============================================================

        confidence_review_table = dynamodb.Table(
            self,
            "ConfidenceReviewTable",
            table_name=f"{resource_prefix}-confidence-reviews",
            partition_key=dynamodb.Attribute(name="PK", type=dynamodb.AttributeType.STRING),
            sort_key=dynamodb.Attribute(name="SK", type=dynamodb.AttributeType.STRING),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            encryption=dynamodb.TableEncryption.AWS_MANAGED,
            time_to_live_attribute="expiresAt",
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=False,
            ),
            deletion_protection=False,
            removal_policy=RemovalPolicy.DESTROY,
        )

        researcher_tag_table = dynamodb.Table(
            self,
            "ResearcherTagTable",
            table_name=f"{resource_prefix}-researcher-tags",
            partition_key=dynamodb.Attribute(name="PK", type=dynamodb.AttributeType.STRING),
            sort_key=dynamodb.Attribute(name="SK", type=dynamodb.AttributeType.STRING),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            encryption=dynamodb.TableEncryption.AWS_MANAGED,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=False,
            ),
            deletion_protection=False,
            removal_policy=RemovalPolicy.DESTROY,
        )

        # ============================================================
        # Seed the initial teams
        # ============================================================

        initial_teams = [
            ("finserv", "Finserv"),
            ("smb", "SMB"),
            ("education", "Education"),
            ("home", "Home"),
            ("health", "Health"),
        ]

        seed_policy = (
            cr.AwsCustomResourcePolicy.from_statements(
                [
                    iam.PolicyStatement(
                        actions=[
                            "dynamodb:UpdateItem",
                        ],
                        resources=[
                            access_table.table_arn,
                        ],
                    )
                ]
            )
        )

        team_seeder_function_name = (
            f"{resource_prefix}-team-seeder"
        )

        team_seeder_log_group = logs.LogGroup(
            self,
            "TeamSeederLogGroup",
            log_group_name=(
                f"/aws/lambda/"
                f"{team_seeder_function_name}"
            ),
            retention=logs.RetentionDays.ONE_WEEK,
            removal_policy=RemovalPolicy.DESTROY,
        )

        for team_id, team_name in initial_teams:
            seed_call = cr.AwsSdkCall(
                service="dynamodb",
                action="UpdateItem",
                parameters={
                    "TableName": access_table.table_name,
                    "Key": {
                        "PK": {
                            "S": f"TEAM#{team_id}"
                        },
                        "SK": {
                            "S": "METADATA"
                        },
                    },
                    "UpdateExpression": (
                        "SET "
                        "#entityType = "
                        "if_not_exists("
                        "#entityType, :entityType), "
                        "#teamId = "
                        "if_not_exists("
                        "#teamId, :teamId), "
                        "#displayName = "
                        "if_not_exists("
                        "#displayName, :displayName), "
                        "#active = :active, "
                        "#activeTeamsPK = "
                        ":activeTeamsPK, "
                        "#activeTeamsSK = "
                        ":activeTeamsSK"
                    ),
                    "ExpressionAttributeNames": {
                        "#entityType": "entityType",
                        "#teamId": "teamId",
                        "#displayName": "name",
                        "#active": "active",
                        "#activeTeamsPK": (
                            "ActiveTeamsPK"
                        ),
                        "#activeTeamsSK": (
                            "ActiveTeamsSK"
                        ),
                    },
                    "ExpressionAttributeValues": {
                        ":entityType": {
                            "S": "TEAM"
                        },
                        ":teamId": {
                            "S": team_id
                        },
                        ":displayName": {
                            "S": team_name
                        },
                        ":active": {
                            "BOOL": True
                        },
                        ":activeTeamsPK": {
                            "S": "TEAM_STATUS#ACTIVE"
                        },
                        ":activeTeamsSK": {
                            "S": (
                                f"{team_name.casefold()}#"
                                f"{team_id}"
                            )
                        },
                    },
                    "ReturnValues": "NONE",
                },
                physical_resource_id=(
                    cr.PhysicalResourceId.of(
                        f"{resource_prefix}-team-"
                        f"{team_id}"
                    )
                ),
            )

            seed_resource = cr.AwsCustomResource(
                self,
                f"Seed{team_name}Team",
                function_name=(
                    team_seeder_function_name
                ),
                on_create=seed_call,
                on_update=seed_call,
                policy=seed_policy,
                install_latest_aws_sdk=False,
                log_group=team_seeder_log_group,
                removal_policy=RemovalPolicy.DESTROY,
            )

            seed_resource.node.add_dependency(
                access_table
            )
            deactivate_legal_call = cr.AwsSdkCall(
            service="dynamodb",
            action="UpdateItem",
            parameters={
                "TableName": access_table.table_name,
                "Key": {
                    "PK": {
                        "S": "TEAM#legal"
                    },
                    "SK": {
                        "S": "METADATA"
                    },
                },
                "UpdateExpression": (
                    "SET #active = :inactive "
                    "REMOVE "
                    "#activeTeamsPK, "
                    "#activeTeamsSK"
                ),
                "ExpressionAttributeNames": {
                    "#active": "active",
                    "#activeTeamsPK": (
                        "ActiveTeamsPK"
                    ),
                    "#activeTeamsSK": (
                        "ActiveTeamsSK"
                    ),
                },
                "ExpressionAttributeValues": {
                    ":inactive": {
                        "BOOL": False
                    },
                },
                "ReturnValues": "NONE",
            },
            physical_resource_id=(
                cr.PhysicalResourceId.of(
                    f"{resource_prefix}-"
                    "team-legal-inactive"
                )
            ),
        )

        deactivate_legal_resource = (
            cr.AwsCustomResource(
                self,
                "DeactivateLegalTeam",
                function_name=(
                    team_seeder_function_name
                ),
                on_create=deactivate_legal_call,
                on_update=deactivate_legal_call,
                policy=seed_policy,
                install_latest_aws_sdk=False,
                log_group=team_seeder_log_group,
                removal_policy=RemovalPolicy.DESTROY,
            )
        )

        deactivate_legal_resource.node.add_dependency(
            access_table
        )
        # ============================================================
        # Registration validation function
        # ============================================================

        pre_signup_function_name = (
            f"{resource_prefix}-pre-signup"
        )

        pre_signup_log_group = logs.LogGroup(
            self,
            "PreSignupLogGroup",
            log_group_name=(
                f"/aws/lambda/"
                f"{pre_signup_function_name}"
            ),
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )

        pre_signup_function = lambda_.Function(
            self,
            "PreSignupFunction",
            function_name=pre_signup_function_name,
            description=(
                "Validates BuzzHub registration "
                "email domains and team selections"
            ),
            runtime=lambda_.Runtime.PYTHON_3_14,
            architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler",
            code=lambda_.Code.from_asset(
                str(lambda_root / "pre_signup")
            ),
            memory_size=128,
            timeout=Duration.seconds(5),
            environment={
                "TABLE_NAME": (
                    access_table.table_name
                ),
                "APPROVED_EMAIL_DOMAINS": (
                    "forbesadvisor.com,marketplace.co"
                ),
            },
            log_group=pre_signup_log_group,
        )

        # ============================================================
        # User provisioning function
        # ============================================================

        post_confirmation_function_name = (
            f"{resource_prefix}-post-confirmation"
        )

        post_confirmation_log_group = logs.LogGroup(
            self,
            "PostConfirmationLogGroup",
            log_group_name=(
                f"/aws/lambda/"
                f"{post_confirmation_function_name}"
            ),
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )

        post_confirmation_function = lambda_.Function(
            self,
            "PostConfirmationFunction",
            function_name=post_confirmation_function_name,
            description=(
                "Creates the BuzzHub user profile "
                "and assigns the default role"
            ),
            runtime=lambda_.Runtime.PYTHON_3_14,
            architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler",
            code=lambda_.Code.from_asset(
                str(lambda_root / "post_confirmation")
            ),
            memory_size=128,
            timeout=Duration.seconds(10),
            environment={
                "TABLE_NAME": access_table.table_name,
                "AUDIT_TABLE_NAME": audit_table.table_name,
                "AUDIT_RETENTION_DAYS": "365",
                "APPROVED_EMAIL_DOMAINS": (
                    "forbesadvisor.com,marketplace.co"
                ),
                "ASSISTANT_MANAGER_GROUP": (
                    "AssistantManagers"
                ),
            },
            log_group=post_confirmation_log_group,
        )

        # ============================================================
        # Successful-login audit function
        # ============================================================

        post_authentication_function_name = (
            f"{resource_prefix}-post-authentication"
        )

        post_authentication_log_group = logs.LogGroup(
            self,
            "PostAuthenticationLogGroup",
            log_group_name=(
                f"/aws/lambda/"
                f"{post_authentication_function_name}"
            ),
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )

        post_authentication_function = lambda_.Function(
            self,
            "PostAuthenticationFunction",
            function_name=(
                post_authentication_function_name
            ),
            description=(
                "Records successful BuzzHub sign-ins"
            ),
            runtime=lambda_.Runtime.PYTHON_3_14,
            architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler",
            code=lambda_.Code.from_asset(
                str(lambda_root / "post_authentication")
            ),
            memory_size=128,
            timeout=Duration.seconds(5),
            environment={
                "AUDIT_TABLE_NAME": (
                    audit_table.table_name
                ),
                "AUDIT_RETENTION_DAYS": "365",
            },
            log_group=post_authentication_log_group,
        )

        # ============================================================
        # Public active-team lookup function
        # ============================================================

        list_active_teams_function_name = (
            f"{resource_prefix}-list-active-teams"
        )

        list_active_teams_log_group = logs.LogGroup(
            self,
            "ListActiveTeamsLogGroup",
            log_group_name=(
                f"/aws/lambda/"
                f"{list_active_teams_function_name}"
            ),
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )

        list_active_teams_function = lambda_.Function(
            self,
            "ListActiveTeamsFunction",
            function_name=(
                list_active_teams_function_name
            ),
            description=(
                "Lists active BuzzHub teams for "
                "the public registration form"
            ),
            runtime=lambda_.Runtime.PYTHON_3_14,
            architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler",
            code=lambda_.Code.from_asset(
                str(lambda_root / "list_active_teams")
            ),
            memory_size=128,
            timeout=Duration.seconds(5),
            environment={
                "TABLE_NAME": access_table.table_name,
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
            },
            log_group=list_active_teams_log_group,
        )

        # ============================================================
        # Least-privilege DynamoDB permissions
        # ============================================================

        access_table.grant(
            pre_signup_function,
            "dynamodb:GetItem",
        )

        audit_table.grant(
            post_confirmation_function,
            "dynamodb:PutItem",
        )

        access_table.grant(
            post_confirmation_function,
            "dynamodb:GetItem",
            "dynamodb:UpdateItem",
        )

        audit_table.grant(
            post_confirmation_function,
            "dynamodb:PutItem",
        )

        audit_table.grant(
            post_authentication_function,
            "dynamodb:PutItem",
        )

        list_active_teams_function.add_to_role_policy(
            iam.PolicyStatement(
                actions=[
                    "dynamodb:Query",
                ],
                resources=[
                    (
                        f"{access_table.table_arn}"
                        "/index/ActiveTeamsIndex"
                    )
                ],
            )
        )
        # ============================================================
        # Public registration API
        # ============================================================

        public_api_access_log_group = logs.LogGroup(
            self,
            "PublicApiAccessLogGroup",
            log_group_name=(
                f"/aws/apigateway/"
                f"{resource_prefix}-public-api"
            ),
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )

        public_api = apigwv2.HttpApi(
            self,
            "PublicApi",
            api_name=f"{resource_prefix}-public-api",
            description=(
                "BuzzHub public registration support API"
            ),
            create_default_stage=False,
            cors_preflight=(
                apigwv2.CorsPreflightOptions(
                    allow_origins=[
                        (
                            "https://"
                            "d2cd2oc9mvzuli.cloudfront.net"
                        ),
                        "http://localhost:5173",
                    ],
                    allow_methods=[
                        apigwv2.CorsHttpMethod.GET,
                        apigwv2.CorsHttpMethod.POST,
                        apigwv2.CorsHttpMethod.PUT,
                    ],
                    allow_headers=[
                        "content-type",
                        "authorization",
                    ],
                    max_age=Duration.hours(1),
                )
            ),
        )

        list_active_teams_integration = (
            apigwv2_integrations.HttpLambdaIntegration(
                "ListActiveTeamsIntegration",
                list_active_teams_function,
            )
        )

        public_api.add_routes(
            path="/public/teams",
            methods=[
                apigwv2.HttpMethod.GET,
            ],
            integration=list_active_teams_integration,
        )

        apigwv2.CfnStage(
            self,
            "PublicApiDefaultStage",
            api_id=public_api.api_id,
            stage_name="$default",
            auto_deploy=True,
            default_route_settings=(
                apigwv2.CfnStage.RouteSettingsProperty(
                    throttling_rate_limit=5,
                    throttling_burst_limit=10,
                )
            ),
            access_log_settings=(
                apigwv2.CfnStage
                .AccessLogSettingsProperty(
                    destination_arn=(
                        public_api_access_log_group
                        .log_group_arn
                    ),
                    format=(
                        "{"
                        "\"requestId\":"
                        "\"$context.requestId\","
                        "\"requestTime\":"
                        "\"$context.requestTime\","
                        "\"httpMethod\":"
                        "\"$context.httpMethod\","
                        "\"routeKey\":"
                        "\"$context.routeKey\","
                        "\"status\":"
                        "\"$context.status\","
                        "\"responseLength\":"
                        "\"$context.responseLength\","
                        "\"integrationError\":"
                        "\"$context.integrationErrorMessage\""
                        "}"
                    ),
                )
            ),
        )
        # ============================================================
        # Cognito user pool
        # ============================================================

        user_pool = cognito.UserPool(
            self,
            "UserPool",
            user_pool_name=f"{resource_prefix}-users",
            feature_plan=cognito.FeaturePlan.LITE,
            self_sign_up_enabled=True,
            sign_in_aliases=cognito.SignInAliases(
                email=True,
            ),
            sign_in_case_sensitive=False,
            auto_verify=cognito.AutoVerifiedAttrs(
                email=True,
            ),
            standard_attributes=(
                cognito.StandardAttributes(
                    email=cognito.StandardAttribute(
                        required=True,
                        mutable=False,
                    ),
                    fullname=cognito.StandardAttribute(
                        required=True,
                        mutable=True,
                    ),
                )
            ),
            custom_attributes={
                "team_id": cognito.StringAttribute(
                    min_len=2,
                    max_len=50,
                    mutable=False,
                )
            },
            password_policy=cognito.PasswordPolicy(
                min_length=12,
                require_uppercase=True,
                require_lowercase=True,
                require_digits=True,
                require_symbols=True,
                temp_password_validity=(
                    Duration.days(7)
                ),
            ),
            account_recovery=(
                cognito.AccountRecovery.EMAIL_ONLY
            ),
            mfa=cognito.Mfa.OPTIONAL,
            mfa_second_factor=(
                cognito.MfaSecondFactor(
                    otp=True,
                    sms=False,
                )
            ),
            email=cognito.UserPoolEmail.with_cognito(),
            user_verification=(
                cognito.UserVerificationConfig(
                    email_subject=(
                        "Verify your BuzzHub account"
                    ),
                    email_body=(
                        "Welcome to BuzzHub. "
                        "Your verification code "
                        "is {####}"
                    ),
                    email_style=(
                        cognito
                        .VerificationEmailStyle
                        .CODE
                    ),
                )
            ),
            lambda_triggers=(
                cognito.UserPoolTriggers(
                    pre_sign_up=pre_signup_function,
                    post_confirmation=(
                        post_confirmation_function
                    ),
                    post_authentication=(
                        post_authentication_function
                    ),
                )
            ),
            deletion_protection=False,
            removal_policy=RemovalPolicy.DESTROY,
        )

        # ============================================================
        # Cognito groups
        # ============================================================

        administrators_group = (
            cognito.CfnUserPoolGroup(
                self,
                "AdministratorsGroup",
                user_pool_id=user_pool.user_pool_id,
                group_name="Administrators",
                description=(
                    "BuzzHub administrators with "
                    "full platform access"
                ),
                precedence=0,
            )
        )

        assistant_managers_group = (
            cognito.CfnUserPoolGroup(
                self,
                "AssistantManagersGroup",
                user_pool_id=user_pool.user_pool_id,
                group_name="AssistantManagers",
                description=(
                    "BuzzHub Assistant Managers "
                    "with team-level project access"
                ),
                precedence=10,
            )
        )

        # This separate CloudFormation policy avoids
        # the Cognito/Lambda circular dependency.
        # It restricts the permission to this user pool.

        iam.CfnPolicy(
            self,
            "PostConfirmationGroupPolicy",
            policy_name=(
                f"{resource_prefix}-"
                "post-confirmation-group"
            ),
            roles=[
                post_confirmation_function
                .role
                .role_name
            ],
            policy_document=iam.PolicyDocument(
                statements=[
                    iam.PolicyStatement(
                        actions=[
                            "cognito-idp:"
                            "AdminAddUserToGroup"
                        ],
                        resources=[
                            user_pool.user_pool_arn
                        ],
                    )
                ]
            ),
        )

        # ============================================================
        # Browser application client
        # ============================================================

        client_read_attributes = (
            cognito.ClientAttributes()
            .with_standard_attributes(
                email=True,
                email_verified=True,
                fullname=True,
            )
            .with_custom_attributes("team_id")
        )

        client_write_attributes = (
            cognito.ClientAttributes()
            .with_standard_attributes(
                email=True,
                fullname=True,
            )
            .with_custom_attributes("team_id")
        )

        user_pool_client = user_pool.add_client(
            "WebClient",
            user_pool_client_name=(
                f"{resource_prefix}-web"
            ),
            generate_secret=False,
            auth_flows=cognito.AuthFlow(
                user_srp=True,
                user_password=False,
                admin_user_password=True,
                custom=False,
            ),
            access_token_validity=(
                Duration.hours(1)
            ),
            id_token_validity=Duration.hours(1),
            refresh_token_validity=(
                Duration.hours(8)
            ),
            auth_session_validity=(
                Duration.minutes(5)
            ),
            enable_token_revocation=True,
            prevent_user_existence_errors=True,
            disable_o_auth=True,
            supported_identity_providers=[
                cognito
                .UserPoolClientIdentityProvider
                .COGNITO
            ],
            read_attributes=client_read_attributes,
            write_attributes=client_write_attributes,
        )

        user_pool_client.node.add_dependency(
            administrators_group
        )

        user_pool_client.node.add_dependency(
            assistant_managers_group
        )

        # Extend the existing HTTP API. Keep /public/teams unauthenticated.
        issuer = f"https://cognito-idp.{self.region}.amazonaws.com/{user_pool.user_pool_id}"
        app_authorizer = apigwv2_authorizers.HttpJwtAuthorizer(
            "AppJwtAuthorizer", issuer,
            jwt_audience=[user_pool_client.user_pool_client_id],
        )
        for mode, construct_name in [("session", "AppSession"), ("history", "AppAuditHistory")]:
            function_name = f"{resource_prefix}-app-{mode}"
            app_logs = logs.LogGroup(
                self, f"{construct_name}LogGroup",
                log_group_name=f"/aws/lambda/{function_name}",
                retention=logs.RetentionDays.ONE_MONTH,
                removal_policy=RemovalPolicy.DESTROY,
            )
            app_role = iam.Role(
                self, f"{construct_name}Role",
                assumed_by=iam.ServicePrincipal("lambda.amazonaws.com"),
            )
            app_logs.grant_write(app_role)
            app_function = lambda_.Function(
                self, f"{construct_name}Function", function_name=function_name,
                runtime=lambda_.Runtime.PYTHON_3_14,
                architecture=lambda_.Architecture.ARM_64,
                handler="handler.lambda_handler",
                code=lambda_.Code.from_asset(str(lambda_root / "app_api")),
                memory_size=128, timeout=Duration.seconds(8), log_group=app_logs, role=app_role,
                environment={
                    "TABLE_NAME": access_table.table_name,
                    "AUDIT_TABLE_NAME": audit_table.table_name,
                    "JWT_ISSUER": issuer,
                    "CLIENT_ID": user_pool_client.user_pool_client_id,
                    "HANDLER_MODE": mode,
                },
            )
            app_function.add_to_role_policy(iam.PolicyStatement(
                actions=["dynamodb:GetItem"], resources=[access_table.table_arn],
                conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*", "TEAM#*"]}},
            ))
            app_function.add_to_role_policy(iam.PolicyStatement(
                actions=["dynamodb:PutItem"], resources=[audit_table.table_arn],
                conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*"]}},
            ))
            if mode == "history":
                app_function.add_to_role_policy(iam.PolicyStatement(
                    actions=["dynamodb:Query"], resources=[f"{audit_table.table_arn}/index/GSI1"],
                    conditions={"ForAllValues:StringEquals": {"dynamodb:LeadingKeys": ["AUDIT"]}},
                ))
            integration = apigwv2_integrations.HttpLambdaIntegration(f"{construct_name}Integration", app_function)
            routes = [("/app/audit/events", apigwv2.HttpMethod.GET)] if mode == "history" else [
                ("/app/me", apigwv2.HttpMethod.GET), ("/app/audit/events", apigwv2.HttpMethod.POST),
            ]
            for path, method in routes:
                public_api.add_routes(
                    path=path, methods=[method], integration=integration,
                    authorizer=app_authorizer,
                    authorization_scopes=["aws.cognito.signin.user.admin"],
                )

        confidence_function_name = f"{resource_prefix}-confidence-review"
        confidence_logs = logs.LogGroup(
            self, "ConfidenceReviewLogGroup",
            log_group_name=f"/aws/lambda/{confidence_function_name}",
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )
        confidence_role = iam.Role(
            self, "ConfidenceReviewRole",
            assumed_by=iam.ServicePrincipal("lambda.amazonaws.com"),
        )
        confidence_logs.grant_write(confidence_role)
        confidence_function = lambda_.Function(
            self, "ConfidenceReviewFunction",
            function_name=confidence_function_name,
            runtime=lambda_.Runtime.PYTHON_3_14,
            architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler",
            code=python_lambda_code(lambda_root / "confidence_review"),
            memory_size=128,
            timeout=Duration.seconds(8),
            log_group=confidence_logs,
            role=confidence_role,
            environment={
                "TABLE_NAME": access_table.table_name,
                "AUDIT_TABLE_NAME": audit_table.table_name,
                "CONFIDENCE_TABLE_NAME": confidence_review_table.table_name,
                "JWT_ISSUER": issuer,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
            },
        )
        confidence_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:GetItem"],
            resources=[access_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*", "TEAM#*"]}},
        ))
        confidence_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
            resources=[confidence_review_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["TEAM#*"]}},
        ))
        confidence_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:PutItem"],
            resources=[audit_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*"]}},
        ))
        confidence_integration = apigwv2_integrations.HttpLambdaIntegration(
            "ConfidenceReviewIntegration", confidence_function,
        )
        for path, method in [
            ("/app/confidence/reviews", apigwv2.HttpMethod.GET),
            ("/app/confidence/reviews/{datapointHash}", apigwv2.HttpMethod.PUT),
            ("/app/confidence/events", apigwv2.HttpMethod.POST),
        ]:
            public_api.add_routes(
                path=path,
                methods=[method],
                integration=confidence_integration,
                authorizer=app_authorizer,
                authorization_scopes=["aws.cognito.signin.user.admin"],
            )

        researcher_tag_function_name = f"{resource_prefix}-researcher-tags"
        researcher_tag_logs = logs.LogGroup(
            self, "ResearcherTagLogGroup",
            log_group_name=f"/aws/lambda/{researcher_tag_function_name}",
            retention=logs.RetentionDays.ONE_MONTH,
            removal_policy=RemovalPolicy.DESTROY,
        )
        researcher_tag_role = iam.Role(
            self, "ResearcherTagRole",
            assumed_by=iam.ServicePrincipal("lambda.amazonaws.com"),
        )
        researcher_tag_logs.grant_write(researcher_tag_role)
        researcher_tag_function = lambda_.Function(
            self, "ResearcherTagFunction",
            function_name=researcher_tag_function_name,
            runtime=lambda_.Runtime.PYTHON_3_14,
            architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler",
            code=python_lambda_code(lambda_root / "researcher_tags"),
            memory_size=128,
            timeout=Duration.seconds(8),
            log_group=researcher_tag_logs,
            role=researcher_tag_role,
            environment={
                "TABLE_NAME": access_table.table_name,
                "AUDIT_TABLE_NAME": audit_table.table_name,
                "RESEARCHER_TAG_TABLE_NAME": researcher_tag_table.table_name,
                "JWT_ISSUER": issuer,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
            },
        )
        researcher_tag_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:GetItem"], resources=[access_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*", "TEAM#*"]}},
        ))
        researcher_tag_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"], resources=[researcher_tag_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["TEAM#*"]}},
        ))
        researcher_tag_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:PutItem"], resources=[audit_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*"]}},
        ))
        researcher_tag_integration = apigwv2_integrations.HttpLambdaIntegration(
            "ResearcherTagIntegration", researcher_tag_function,
        )
        for method in [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT]:
            public_api.add_routes(
                path="/app/researcher-tags", methods=[method], integration=researcher_tag_integration,
                authorizer=app_authorizer, authorization_scopes=["aws.cognito.signin.user.admin"],
            )

        mfa_name = f"{resource_prefix}-mfa-management"
        mfa_logs = logs.LogGroup(self, "MfaManagementLogGroup", log_group_name=f"/aws/lambda/{mfa_name}", retention=logs.RetentionDays.ONE_MONTH, removal_policy=RemovalPolicy.DESTROY)
        mfa_role = iam.Role(self, "MfaManagementRole", assumed_by=iam.ServicePrincipal("lambda.amazonaws.com"))
        mfa_logs.grant_write(mfa_role)
        mfa_function = lambda_.Function(
            self, "MfaManagementFunction", function_name=mfa_name,
            runtime=lambda_.Runtime.PYTHON_3_14, architecture=lambda_.Architecture.ARM_64,
            handler="handler.lambda_handler", code=mfa_management_code(Path(__file__).resolve().parents[1]),
            memory_size=256, timeout=Duration.seconds(15), log_group=mfa_logs, role=mfa_role,
            environment={"TABLE_NAME": access_table.table_name, "AUDIT_TABLE_NAME": audit_table.table_name,
                         "USER_POOL_ID": user_pool.user_pool_id, "CLIENT_ID": user_pool_client.user_pool_client_id,
                         "JWT_ISSUER": issuer},
        )
        mfa_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:GetItem"], resources=[access_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*", "TEAM#*", "MFAOP#*"]}}))
        mfa_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:PutItem"], resources=[access_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["MFAOP#*"]}}))
        mfa_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:UpdateItem"], resources=[access_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*", "MFAOP#*"]}}))
        mfa_function.add_to_role_policy(iam.PolicyStatement(
            actions=["dynamodb:PutItem"], resources=[audit_table.table_arn],
            conditions={"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["USER#*"]}}))
        mfa_function.add_to_role_policy(iam.PolicyStatement(
            actions=["cognito-idp:ListUsers", "cognito-idp:AdminGetUser", "cognito-idp:AdminListGroupsForUser",
                     "cognito-idp:AdminInitiateAuth", "cognito-idp:AdminRespondToAuthChallenge",
                     "cognito-idp:AdminUserGlobalSignOut", "cognito-idp:AdminDeleteSoftwareToken"],
            resources=[user_pool.user_pool_arn]))
        mfa_integration = apigwv2_integrations.HttpLambdaIntegration("MfaManagementIntegration", mfa_function)
        for path, method in [
            ("/app/admin/mfa/users", apigwv2.HttpMethod.GET),
            ("/app/admin/mfa/resets", apigwv2.HttpMethod.POST),
            ("/app/mfa/self-change", apigwv2.HttpMethod.POST),
            ("/app/mfa/operations/{operationId}/step-up/start", apigwv2.HttpMethod.POST),
            ("/app/mfa/operations/{operationId}/step-up/complete", apigwv2.HttpMethod.POST),
            ("/app/mfa/operations/{operationId}/execute", apigwv2.HttpMethod.POST),
            ("/app/mfa/operations/{operationId}/self-associate", apigwv2.HttpMethod.POST),
            ("/app/mfa/operations/{operationId}/self-verify", apigwv2.HttpMethod.POST),
            ("/app/mfa/recovery/status", apigwv2.HttpMethod.GET),
            ("/app/mfa/recovery/complete", apigwv2.HttpMethod.POST),
        ]:
            public_api.add_routes(path=path, methods=[method], integration=mfa_integration,
                authorizer=app_authorizer, authorization_scopes=["aws.cognito.signin.user.admin"])

        # ============================================================
        # Stack outputs
        # ============================================================

        CfnOutput(
            self,
            "AwsRegion",
            value=self.region,
            description=(
                "AWS region containing the "
                "BuzzHub development resources"
            ),
            export_name=f"{resource_prefix}-region",
        )

        CfnOutput(
            self,
            "UserPoolId",
            value=user_pool.user_pool_id,
            description=(
                "BuzzHub Cognito user pool ID"
            ),
            export_name=(
                f"{resource_prefix}-user-pool-id"
            ),
        )

        CfnOutput(
            self,
            "UserPoolClientId",
            value=(
                user_pool_client.user_pool_client_id
            ),
            description=(
                "BuzzHub browser application client ID"
            ),
            export_name=(
                f"{resource_prefix}-"
                "user-pool-client-id"
            ),
        )

        CfnOutput(
            self,
            "AccessTableName",
            value=access_table.table_name,
            description=(
                "BuzzHub users and teams DynamoDB table"
            ),
            export_name=(
                f"{resource_prefix}-"
                "access-table-name"
            ),
        )

        CfnOutput(
            self,
            "AuditTableName",
            value=audit_table.table_name,
            description=(
                "BuzzHub one-year administrator "
                "audit table"
            ),
            export_name=(
                f"{resource_prefix}-"
                "audit-table-name"
            ),
        )

        CfnOutput(
            self,
            "ConfidenceReviewTableName",
            value=confidence_review_table.table_name,
            description="BuzzHub one-year Confidence Review decision table",
            export_name=f"{resource_prefix}-confidence-review-table-name",
        )

        CfnOutput(
            self,
            "ResearcherTagTableName",
            value=researcher_tag_table.table_name,
            description="BuzzHub team-scoped researcher tag mappings",
            export_name=f"{resource_prefix}-researcher-tag-table-name",
        )

        CfnOutput(
            self,
            "PublicApiUrl",
            value=public_api.api_endpoint,
            description=(
                "BuzzHub public registration API URL"
            ),
            export_name=(
                f"{resource_prefix}-public-api-url"
            ),
        )

        CfnOutput(
            self,
            "AdministratorGroup",
            value="Administrators",
            description=(
                "Cognito group for "
                "BuzzHub administrators"
            ),
        )

        CfnOutput(
            self,
            "AssistantManagerGroup",
            value="AssistantManagers",
            description=(
                "Cognito group for BuzzHub "
                "Assistant Managers"
            ),
        )
