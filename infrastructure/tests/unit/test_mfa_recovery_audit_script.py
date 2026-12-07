from pathlib import Path
import json
import os
import subprocess
import sys


SCRIPT = (
    Path(__file__).parents[3]
    / "scripts"
    / "write-mfa-recovery-audit.ps1"
).read_text(encoding="utf-8")


def test_helper_supports_each_recovery_evidence_event() -> None:
    for event_type in (
        "MFA_REPLACEMENT_APPROVED",
        "MFA_GLOBAL_SIGN_OUT",
        "MFA_PREFERENCE_RESET",
        "MFA_POST_RESET_READ_BACK",
        "MFA_USER_REENROLLMENT_REPORTED",
        "MFA_REPLACEMENT_COMPLETED",
    ):
        assert event_type in SCRIPT


def test_helper_uses_existing_indexed_schema_and_one_year_expiry() -> None:
    for field in (
        "AUDIT#ADMINISTRATION",
        "GSI1PK",
        "GSI1SK",
        "actorArn",
        "targetUserId",
        "approvalReference",
        "occurredAt",
        "expiresAt",
        "AddDays(365)",
    ):
        assert field in SCRIPT
    assert "attribute_not_exists(PK) AND attribute_not_exists(SK)" in SCRIPT


def test_helper_has_no_secret_or_personal_payload_fields() -> None:
    lowered = SCRIPT.lower()
    for forbidden_field in (
        "password =",
        "token =",
        "code =",
        "secret =",
        "qr =",
        "email =",
    ):
        assert forbidden_field not in lowered
    assert "get-caller-identity" in SCRIPT
    assert "DeletionProtectionEnabled" in SCRIPT


def test_helper_writes_a_synthetic_conditional_event(tmp_path: Path) -> None:
    capture = tmp_path / "captured-item.json"
    fake = tmp_path / "fake_aws.py"
    fake.write_text(
        """import json, os, pathlib, sys
args = sys.argv[1:]
if args[:2] == ['sts', 'get-caller-identity']:
    print(json.dumps({'Account': '598002034620', 'Arn': 'arn:aws:sts::598002034620:assumed-role/Test/operator'}))
elif args[:2] == ['dynamodb', 'describe-table']:
    print(json.dumps({'Table': {'TableStatus': 'ACTIVE', 'DeletionProtectionEnabled': True}}))
elif args[:2] == ['dynamodb', 'put-item']:
    assert args[args.index('--condition-expression') + 1] == 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
    source = args[args.index('--item') + 1].removeprefix('file://')
    pathlib.Path(os.environ['BUZZHUB_CAPTURE']).write_text(pathlib.Path(source).read_text(encoding='utf-8'), encoding='utf-8')
    print('{}')
else:
    raise SystemExit(9)
""",
        encoding="utf-8",
    )
    shim = tmp_path / "aws.cmd"
    shim.write_text(
        f'@"{sys.executable}" "{fake}" %*\n',
        encoding="utf-8",
    )
    env = os.environ.copy()
    env["PATH"] = f"{tmp_path}{os.pathsep}{env['PATH']}"
    env["BUZZHUB_CAPTURE"] = str(capture)
    completed = subprocess.run(
        [
            "powershell.exe", "-NoProfile", "-File", str(Path(__file__).parents[3] / "scripts" / "write-mfa-recovery-audit.ps1"),
            "-EventType", "MFA_REPLACEMENT_APPROVED",
            "-Outcome", "PENDING",
            "-TargetUserId", "11111111-2222-3333-4444-555555555555",
            "-ApprovalReference", "SYNTHETIC-APPROVAL-1",
        ],
        env=env,
        text=True,
        capture_output=True,
        check=False,
    )
    assert completed.returncode == 0, completed.stderr
    item = json.loads(capture.read_text(encoding="utf-8"))
    assert item["eventType"]["S"] == "MFA_REPLACEMENT_APPROVED"
    assert item["action"]["S"] == "APPROVE_REPLACEMENT"
    assert item["outcome"]["S"] == "PENDING"
    assert item["targetUserId"]["S"] == "11111111-2222-3333-4444-555555555555"
    assert item["approvalReference"]["S"] == "SYNTHETIC-APPROVAL-1"
    assert int(item["expiresAt"]["N"]) > 0
    assert not set(item).intersection({"password", "token", "code", "secret", "qr", "email"})
