import json
from pathlib import Path

from aws_cdk import App, Stack, aws_lambda as lambda_

from infrastructure.infrastructure_stack import python_lambda_code


def synthesize_asset(source: Path, output: Path) -> tuple[str, set[str]]:
    app = App(outdir=str(output))
    stack = Stack(app, "AssetTestStack")
    lambda_.Function(
        stack,
        "Function",
        runtime=lambda_.Runtime.PYTHON_3_14,
        architecture=lambda_.Architecture.ARM_64,
        handler="handler.lambda_handler",
        code=python_lambda_code(source),
    )
    app.synth()

    template = json.loads((output / "AssetTestStack.template.json").read_text())
    function = next(
        resource
        for resource in template["Resources"].values()
        if resource["Type"] == "AWS::Lambda::Function"
    )
    asset_id = Path(function["Properties"]["Code"]["S3Key"]).stem
    staged = output / f"asset.{asset_id}"
    files = {
        item.relative_to(staged).as_posix()
        for item in staged.rglob("*")
        if item.is_file()
    }
    return asset_id, files


def test_python_lambda_assets_exclude_generated_bytecode_without_hiding_source_changes(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "handler.py").write_text("def lambda_handler(event, context):\n    return 1\n")
    (source / "dependency.py").write_text("VALUE = 1\n")
    (source / "root.pyc").write_bytes(b"root-one")
    (source / "root.pyo").write_bytes(b"optimized-one")
    (source / "__pycache__").mkdir()
    (source / "__pycache__" / "handler.cpython-313.pyc").write_bytes(b"cache-one")
    nested = source / "package"
    nested.mkdir()
    (nested / "module.py").write_text("VALUE = 2\n")
    (nested / "module.pyc").write_bytes(b"nested-one")
    (nested / "module.pyo").write_bytes(b"nested-optimized-one")
    (nested / "__pycache__").mkdir()
    (nested / "__pycache__" / "module.cpython-313.pyc").write_bytes(b"nested-cache-one")

    first_id, first_files = synthesize_asset(source, tmp_path / "first")
    assert first_files == {"dependency.py", "handler.py", "package/module.py"}

    (source / "root.pyc").write_bytes(b"root-two")
    (nested / "__pycache__" / "module.cpython-313.pyc").write_bytes(b"nested-cache-two")
    ignored_id, ignored_files = synthesize_asset(source, tmp_path / "ignored-change")
    assert ignored_id == first_id
    assert ignored_files == first_files

    (source / "handler.py").write_text("def lambda_handler(event, context):\n    return 2\n")
    source_id, source_files = synthesize_asset(source, tmp_path / "source-change")
    assert source_id != first_id
    assert source_files == first_files
