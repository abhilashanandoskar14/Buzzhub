import hashlib
import importlib.util
import gzip
import json
from pathlib import Path


ROOT = Path(__file__).parents[2]


def load_builder():
    spec = importlib.util.spec_from_file_location("mfa_asset_builder", ROOT / "build_mfa_asset.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def identity(files):
    digest = hashlib.sha256()
    for name, value in sorted(files.items()):
        digest.update(name.encode()); digest.update(value.encode())
    return digest.hexdigest()


def test_mfa_asset_is_complete_deterministic_and_bytecode_free(tmp_path):
    builder = load_builder()
    first = builder.build(tmp_path / "first")
    second = builder.build(tmp_path / "second")
    assert first["boto3"] == second["boto3"] == "1.43.111"
    assert first["botocore"] == second["botocore"] == "1.43.111"
    assert first["operation"] == "AdminDeleteSoftwareToken"
    assert first["files"] == second["files"]
    assert "handler.py" in first["files"]
    assert any(name.endswith("cognito-idp/2016-04-18/service-2.json.gz") for name in first["files"])
    model_file = next((tmp_path / "first").glob("botocore/data/cognito-idp/*/service-2.json.gz"))
    with gzip.open(model_file, "rt", encoding="utf-8") as stream:
        model = json.load(stream)
    initiate = model["shapes"][model["operations"]["AdminInitiateAuth"]["input"]["shape"]]
    context = model["shapes"][initiate["members"]["ContextData"]["shape"]]
    assert "ContextData" not in initiate["required"]
    assert set(context["required"]) == {"IpAddress", "ServerName", "ServerPath", "HttpHeaders"}
    assert not any("__pycache__" in name or name.endswith((".pyc", ".pyo")) for name in first["files"])
    original = identity(first["files"])
    changed = dict(first["files"]); changed["handler.py"] = hashlib.sha256(b"real source change").hexdigest()
    assert identity(changed) != original
