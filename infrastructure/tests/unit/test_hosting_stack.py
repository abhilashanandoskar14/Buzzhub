from aws_cdk import (
    App,
    Environment,
)
from aws_cdk.assertions import (
    Match,
    Template,
)

from infrastructure.hosting_stack import (
    BuzzHubHostingStack,
)


def create_template() -> Template:
    app = App()

    stack = BuzzHubHostingStack(
        app,
        "BuzzHubHostingTestStack",
        env=Environment(
            account="123456789012",
            region="ap-south-1",
        ),
    )

    return Template.from_stack(stack)


def test_private_website_bucket_is_created() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::S3::Bucket",
        1,
    )

    template.has_resource_properties(
        "AWS::S3::Bucket",
        Match.object_like(
            {
                "BucketEncryption": {
                    "ServerSideEncryptionConfiguration": [
                        {
                            "ServerSideEncryptionByDefault": {
                                "SSEAlgorithm": "AES256",
                            }
                        }
                    ]
                },
                "OwnershipControls": {
                    "Rules": [
                        {
                            "ObjectOwnership": (
                                "BucketOwnerEnforced"
                            )
                        }
                    ]
                },
                "PublicAccessBlockConfiguration": {
                    "BlockPublicAcls": True,
                    "BlockPublicPolicy": True,
                    "IgnorePublicAcls": True,
                    "RestrictPublicBuckets": True,
                },
            }
        ),
    )


def test_origin_access_control_is_created() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::CloudFront::OriginAccessControl",
        1,
    )

    template.has_resource_properties(
        "AWS::CloudFront::OriginAccessControl",
        Match.object_like(
            {
                "OriginAccessControlConfig": (
                    Match.object_like(
                        {
                            "OriginAccessControlOriginType": (
                                "s3"
                            ),
                            "SigningBehavior": "always",
                            "SigningProtocol": "sigv4",
                        }
                    )
                )
            }
        ),
    )


def test_cloudfront_distribution_is_secure() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::CloudFront::Distribution",
        1,
    )

    template.has_resource_properties(
        "AWS::CloudFront::Distribution",
        Match.object_like(
            {
                "DistributionConfig": (
                    Match.object_like(
                        {
                            "DefaultRootObject": (
                                "index.html"
                            ),
                            "Enabled": True,
                            "HttpVersion": "http2and3",
                            "IPV6Enabled": True,
                            "PriceClass": (
                                "PriceClass_All"
                            ),
                            "DefaultCacheBehavior": (
                                Match.object_like(
                                    {
                                        "Compress": True,
                                        "ViewerProtocolPolicy": (
                                            "redirect-to-https"
                                        ),
                                        "AllowedMethods": [
                                            "GET",
                                            "HEAD",
                                        ],
                                        "CachedMethods": [
                                            "GET",
                                            "HEAD",
                                        ],
                                        "FunctionAssociations": [
                                            Match.object_like(
                                                {
                                                    "EventType": (
                                                        "viewer-request"
                                                    )
                                                }
                                            )
                                        ],
                                    }
                                )
                            ),
                        }
                    )
                )
            }
        ),
    )


def test_spa_router_function_is_created() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::CloudFront::Function",
        1,
    )

    template.has_resource_properties(
        "AWS::CloudFront::Function",
        Match.object_like(
            {
                "AutoPublish": True,
                "FunctionConfig": (
                    Match.object_like(
                        {
                            "Runtime": (
                                "cloudfront-js-2.0"
                            )
                        }
                    )
                ),
                "FunctionCode": (
                    Match.string_like_regexp(
                        "index\\.html"
                    )
                ),
            }
        ),
    )


def test_security_headers_policy_is_created() -> None:
    template = create_template()

    template.resource_count_is(
        "AWS::CloudFront::ResponseHeadersPolicy",
        1,
    )

    template.has_resource_properties(
        "AWS::CloudFront::ResponseHeadersPolicy",
        Match.object_like(
            {
                "ResponseHeadersPolicyConfig": (
                    Match.object_like(
                        {
                            "SecurityHeadersConfig": (
                                Match.object_like(
                                    {
                                        "ContentSecurityPolicy": (
                                            Match.object_like(
                                                {
                                                    "Override": True,
                                                }
                                            )
                                        ),
                                        "ContentTypeOptions": {
                                            "Override": True,
                                        },
                                        "FrameOptions": {
                                            "FrameOption": "DENY",
                                            "Override": True,
                                        },
                                        "StrictTransportSecurity": (
                                            Match.object_like(
                                                {
                                                    "Override": True,
                                                }
                                            )
                                        ),
                                    }
                                )
                            )
                        }
                    )
                )
            }
        ),
    )


def test_required_hosting_outputs_exist() -> None:
    template = create_template()

    template.has_output(
        "WebsiteBucketName",
        Match.object_like(
            {
                "Export": {
                    "Name": (
                        "buzzhub-dev-website-bucket"
                    )
                }
            }
        ),
    )

    template.has_output(
        "DistributionId",
        Match.object_like(
            {
                "Export": {
                    "Name": (
                        "buzzhub-dev-distribution-id"
                    )
                }
            }
        ),
    )

    template.has_output(
        "WebsiteUrl",
        Match.object_like(
            {
                "Export": {
                    "Name": (
                        "buzzhub-dev-website-url"
                    )
                }
            }
        ),
    )