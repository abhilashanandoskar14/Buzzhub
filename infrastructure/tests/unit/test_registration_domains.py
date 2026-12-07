import importlib.util
import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import MagicMock
from uuid import uuid4

import pytest


INFRASTRUCTURE_ROOT = (
    Path(__file__).resolve().parents[2]
)


class FakeClientError(Exception):
    pass


def install_fake_aws_modules(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_boto3 = ModuleType("boto3")

    fake_resource = MagicMock()
    fake_resource.return_value.Table.return_value = (
        MagicMock()
    )

    fake_client = MagicMock()

    setattr(
        fake_boto3,
        "resource",
        fake_resource,
    )

    setattr(
        fake_boto3,
        "client",
        fake_client,
    )

    fake_botocore = ModuleType("botocore")

    fake_exceptions = ModuleType(
        "botocore.exceptions"
    )

    setattr(
        fake_exceptions,
        "ClientError",
        FakeClientError,
    )

    setattr(
        fake_botocore,
        "exceptions",
        fake_exceptions,
    )

    monkeypatch.setitem(
        sys.modules,
        "boto3",
        fake_boto3,
    )

    monkeypatch.setitem(
        sys.modules,
        "botocore",
        fake_botocore,
    )

    monkeypatch.setitem(
        sys.modules,
        "botocore.exceptions",
        fake_exceptions,
    )


def load_handler(
    handler_folder: str,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(
        "TABLE_NAME",
        "buzzhub-test-access",
    )

    monkeypatch.setenv(
        "AUDIT_TABLE_NAME",
        "buzzhub-test-audit",
    )

    monkeypatch.setenv(
        "APPROVED_EMAIL_DOMAINS",
        "forbesadvisor.com,marketplace.co",
    )

    install_fake_aws_modules(monkeypatch)

    handler_path = (
        INFRASTRUCTURE_ROOT
        / "lambda"
        / handler_folder
        / "handler.py"
    )

    module_name = (
        f"buzzhub_{handler_folder}_{uuid4().hex}"
    )

    specification = (
        importlib.util.spec_from_file_location(
            module_name,
            handler_path,
        )
    )

    assert specification is not None
    assert specification.loader is not None

    module = importlib.util.module_from_spec(
        specification
    )

    specification.loader.exec_module(module)

    return module


@pytest.mark.parametrize(
    "handler_folder",
    [
        "pre_signup",
        "post_confirmation",
    ],
)
def test_exact_approved_domains_are_accepted(
    handler_folder: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    handler = load_handler(
        handler_folder,
        monkeypatch,
    )

    accepted_emails = [
        "researcher@forbesadvisor.com",
        "researcher@marketplace.co",
        "RESEARCHER@MARKETPLACE.CO",
        " researcher@forbesadvisor.com ",
    ]

    for email in accepted_emails:
        assert handler.is_approved_email(email)


@pytest.mark.parametrize(
    "handler_folder",
    [
        "pre_signup",
        "post_confirmation",
    ],
)
def test_unapproved_and_subdomains_are_rejected(
    handler_folder: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    handler = load_handler(
        handler_folder,
        monkeypatch,
    )

    rejected_emails = [
        "researcher@gmail.com",
        "researcher@research.marketplace.co",
        "researcher@marketplace.co.example.com",
        "researcher@fakeforbesadvisor.com",
        "marketplace.co",
        "@marketplace.co",
    ]

    for email in rejected_emails:
        assert not handler.is_approved_email(email)