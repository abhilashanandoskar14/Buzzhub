from aws_cdk import (
    CfnOutput,
    Duration,
    RemovalPolicy,
    Stack,
    Tags,
    aws_cloudfront as cloudfront,
    aws_cloudfront_origins as origins,
    aws_s3 as s3,
)
from constructs import Construct


class BuzzHubHostingStack(Stack):
    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        **kwargs,
    ) -> None:
        super().__init__(
            scope,
            construct_id,
            **kwargs,
        )

        environment_name = "dev"
        resource_prefix = f"buzzhub-{environment_name}"

        Tags.of(self).add(
            "Application",
            "BuzzHub",
        )

        Tags.of(self).add(
            "Environment",
            environment_name,
        )

        Tags.of(self).add(
            "ManagedBy",
            "AWS-CDK",
        )

        website_bucket = s3.Bucket(
            self,
            "WebsiteBucket",
            block_public_access=(
                s3.BlockPublicAccess.BLOCK_ALL
            ),
            encryption=(
                s3.BucketEncryption.S3_MANAGED
            ),
            enforce_ssl=True,
            object_ownership=(
                s3.ObjectOwnership.BUCKET_OWNER_ENFORCED
            ),
            versioned=False,
            removal_policy=RemovalPolicy.DESTROY,
            auto_delete_objects=True,
        )

        spa_router = cloudfront.Function(
            self,
            "SpaRouterFunction",
            function_name=(
                f"{resource_prefix}-spa-router"
            ),
            comment=(
                "Routes BuzzHub React application paths "
                "to index.html"
            ),
            runtime=(
                cloudfront.FunctionRuntime.JS_2_0
            ),
            auto_publish=True,
            code=cloudfront.FunctionCode.from_inline(
                """
function handler(event) {
    var request = event.request;
    var uri = request.uri;

    if (uri.charAt(uri.length - 1) === "/") {
        request.uri = uri + "index.html";
    } else if (uri.indexOf(".") === -1) {
        request.uri = "/index.html";
    }

    return request;
}
""".strip()
            ),
        )

        content_security_policy = " ".join(
            [
                "default-src 'self';",
                "base-uri 'self';",
                (
                    "connect-src 'self' "
                    "https://cognito-idp."
                    "ap-south-1.amazonaws.com "
                    "https://eabnasrmw8.execute-api."
                    "ap-south-1.amazonaws.com;"
                ),
                "font-src 'self' data:;",
                "form-action 'self';",
                "frame-ancestors 'none';",
                "img-src 'self' data: blob:;",
                "object-src 'none';",
                "script-src 'self';",
                (
                    "style-src 'self' "
                    "'unsafe-inline';"
                ),
                "upgrade-insecure-requests;",
            ]
        )

        security_headers = (
            cloudfront.ResponseHeadersPolicy(
                self,
                "SecurityHeadersPolicy",
                response_headers_policy_name=(
                    f"{resource_prefix}-security-headers"
                ),
                comment=(
                    "Security headers for the BuzzHub "
                    "development website"
                ),
                security_headers_behavior=(
                    cloudfront.ResponseSecurityHeadersBehavior(
                        content_security_policy=(
                            cloudfront
                            .ResponseHeadersContentSecurityPolicy(
                                content_security_policy=(
                                    content_security_policy
                                ),
                                override=True,
                            )
                        ),
                        content_type_options=(
                            cloudfront
                            .ResponseHeadersContentTypeOptions(
                                override=True,
                            )
                        ),
                        frame_options=(
                            cloudfront
                            .ResponseHeadersFrameOptions(
                                frame_option=(
                                    cloudfront
                                    .HeadersFrameOption
                                    .DENY
                                ),
                                override=True,
                            )
                        ),
                        referrer_policy=(
                            cloudfront
                            .ResponseHeadersReferrerPolicy(
                                referrer_policy=(
                                    cloudfront
                                    .HeadersReferrerPolicy
                                    .STRICT_ORIGIN_WHEN_CROSS_ORIGIN
                                ),
                                override=True,
                            )
                        ),
                        strict_transport_security=(
                            cloudfront
                            .ResponseHeadersStrictTransportSecurity(
                                access_control_max_age=(
                                    Duration.days(365)
                                ),
                                include_subdomains=True,
                                preload=False,
                                override=True,
                            )
                        ),
                        xss_protection=(
                            cloudfront
                            .ResponseHeadersXSSProtection(
                                protection=True,
                                mode_block=True,
                                override=True,
                            )
                        ),
                    )
                ),
                remove_headers=[
                    "Server",
                ],
            )
        )

        website_origin = (
            origins
            .S3BucketOrigin
            .with_origin_access_control(
                website_bucket,
                origin_access_levels=[
                    cloudfront.AccessLevel.READ,
                ],
            )
        )

        distribution = cloudfront.Distribution(
            self,
            "WebsiteDistribution",
            comment=(
                "BuzzHub development web application"
            ),
            default_root_object="index.html",
            default_behavior=(
                cloudfront.BehaviorOptions(
                    origin=website_origin,
                    allowed_methods=(
                        cloudfront
                        .AllowedMethods
                        .ALLOW_GET_HEAD
                    ),
                    cached_methods=(
                        cloudfront
                        .CachedMethods
                        .CACHE_GET_HEAD
                    ),
                    cache_policy=(
                        cloudfront
                        .CachePolicy
                        .CACHING_OPTIMIZED
                    ),
                    compress=True,
                    viewer_protocol_policy=(
                        cloudfront
                        .ViewerProtocolPolicy
                        .REDIRECT_TO_HTTPS
                    ),
                    response_headers_policy=(
                        security_headers
                    ),
                    function_associations=[
                        cloudfront.FunctionAssociation(
                            event_type=(
                                cloudfront
                                .FunctionEventType
                                .VIEWER_REQUEST
                            ),
                            function=spa_router,
                        )
                    ],
                )
            ),
            enable_ipv6=True,
            enable_logging=False,
            http_version=(
                cloudfront.HttpVersion.HTTP2_AND_3
            ),
            price_class=(
                cloudfront.PriceClass.PRICE_CLASS_ALL
            ),
        )

        CfnOutput(
            self,
            "WebsiteBucketName",
            description=(
                "Private S3 bucket containing the "
                "BuzzHub development frontend"
            ),
            value=website_bucket.bucket_name,
            export_name=(
                f"{resource_prefix}-website-bucket"
            ),
        )

        CfnOutput(
            self,
            "DistributionId",
            description=(
                "CloudFront distribution ID for "
                "BuzzHub development"
            ),
            value=distribution.distribution_id,
            export_name=(
                f"{resource_prefix}-distribution-id"
            ),
        )

        CfnOutput(
            self,
            "WebsiteUrl",
            description=(
                "Public HTTPS URL for the BuzzHub "
                "development website"
            ),
            value=(
                "https://"
                f"{distribution.distribution_domain_name}"
            ),
            export_name=(
                f"{resource_prefix}-website-url"
            ),
        )