#!/usr/bin/env python3

import os

import aws_cdk as cdk

from infrastructure.hosting_stack import (
    BuzzHubHostingStack,
)
from infrastructure.infrastructure_stack import (
    BuzzHubAuthStack,
)


app = cdk.App()

deployment_environment = cdk.Environment(
    account=os.environ.get(
        "CDK_DEFAULT_ACCOUNT"
    ),
    region=os.environ.get(
        "CDK_DEFAULT_REGION",
        "ap-south-1",
    ),
)

BuzzHubAuthStack(
    app,
    "BuzzHubAuthDevStack",
    env=deployment_environment,
    description=(
        "BuzzHub development authentication "
        "and access foundation"
    ),
)

BuzzHubHostingStack(
    app,
    "BuzzHubHostingDevStack",
    env=deployment_environment,
    description=(
        "BuzzHub development frontend hosting "
        "with private S3 and CloudFront"
    ),
)

app.synth()