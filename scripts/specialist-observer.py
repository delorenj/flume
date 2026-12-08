#!/usr/bin/env python3
"""Reconcile the BB-43 profile observer link under the canonical profile lock.

The fleet plugin is installed by Bloodbank; Flume only projects its link into
owned portable profiles. Check never creates a profile or a lock file.
"""
import argparse
import ast
import importlib.util
import json
import os
from pathlib import Path
import sys
import yaml


def source_ready(target):
    """Check the BB-43 shim/adapter/hook chain without importing plugin code.

    The vendored package may itself be a symlink to Bloodbank's sibling source.
    Syntax and entrypoint shape are installation evidence, not proof that Hermes
    successfully imported the module or registered callbacks at runtime.
    """
    manifest = target / "plugin.yaml"
    if manifest.is_symlink() or not manifest.is_file():
        raise ValueError(f"Bloodbank observer source unavailable: {manifest}")
    try:
        metadata = yaml.safe_load(manifest.read_text())
    except (yaml.YAMLError, UnicodeError) as exc:
        raise ValueError(f"Bloodbank observer manifest invalid: {manifest}") from exc
    if not isinstance(metadata, dict) or metadata.get("name") != "bloodbank-platform" or metadata.get("kind") != "platform":
        raise ValueError(f"Bloodbank observer manifest invalid: {manifest} (expected bloodbank-platform platform)")
    for relative, required in (
        ("__init__.py", "register"),
        ("bloodbank_hermes_gateway/__init__.py", "register"),
        ("bloodbank_hermes_gateway/adapter.py", "register"),
        ("bloodbank_hermes_gateway/plugin.py", "register_hooks"),
    ):
        path = target / relative
        if not path.is_file():
            raise ValueError(f"Bloodbank observer entrypoint unavailable: {path}")
        try:
            syntax = ast.parse(path.read_bytes(), filename=str(path))
        except (SyntaxError, ValueError, UnicodeError) as exc:
            raise ValueError(f"Bloodbank observer entrypoint invalid: {path}") from exc
        declared = {
            name for node in syntax.body
            for name in (
                [node.name] if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) else
                [alias.asname or alias.name for alias in node.names] if isinstance(node, ast.ImportFrom) else
                []
            )
        }
        if required not in declared:
            raise ValueError(f"Bloodbank observer entrypoint invalid: {path} (missing {required})")
        if relative == "bloodbank_hermes_gateway/plugin.py":
            hooks = {
                node.args[0].value for node in ast.walk(syntax)
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                and node.func.attr == "register_hook" and node.args
                and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str)
            }
            if not {"pre_llm_call", "post_llm_call", "on_session_end"} <= hooks:
                raise ValueError(f"Bloodbank observer entrypoint invalid: {path} (missing BB-43 hook registration)")


def inspect(source, profile, base_config):
    dest = profile / "plugins/bloodbank-platform"
    config = profile / "config.yaml"
    for directory in (profile, profile / "plugins"):
        if directory.is_symlink() or (directory.exists() and not directory.is_dir()):
            raise ValueError(f"observer ownership conflict: {directory}")
    for path in (base_config, config):
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise ValueError(f"observer config unavailable: {path}")
    if not base_config.is_file():
        raise ValueError(f"observer config unavailable: {base_config}")
    try:
        effective = yaml.safe_load(config.read_text() if config.exists() else base_config.read_text())
    except (yaml.YAMLError, UnicodeError) as exc:
        raise ValueError(f"Bloodbank observer config invalid: {config if config.exists() else base_config}") from exc
    if not isinstance(effective, dict) or not isinstance(effective.get("plugins"), dict):
        raise ValueError("Bloodbank observer config invalid: plugins must be a mapping")
    plugins = effective["plugins"]
    enabled, disabled = plugins.get("enabled", []), plugins.get("disabled", [])
    if not isinstance(enabled, list) or not isinstance(disabled, list):
        raise ValueError("Bloodbank observer config invalid: plugins.enabled/disabled must be lists")
    if "bloodbank-platform" not in enabled or "bloodbank-platform" in disabled:
        raise ValueError(f"Bloodbank observer not enabled in profile config: {config if config.exists() else base_config}")
    if not source.is_symlink() or not source.is_dir():
        raise ValueError(f"Bloodbank observer source unavailable: {source}")
    target = source.resolve(strict=True)
    source_ready(target)
    if dest.is_symlink():
        if os.readlink(dest) != str(target) or not dest.is_dir():
            raise ValueError(f"observer ownership conflict: {dest}")
        return dest, target, False
    if dest.exists():
        raise ValueError(f"observer ownership conflict: {dest}")
    return dest, target, True


def run(source, profile, base_config, check, lock_source):
    dest, target, missing = inspect(source, profile, base_config)
    if check or not missing:
        return {"changed": ["plugins/bloodbank-platform"] if missing else []}
    if not profile.is_dir():
        raise ValueError(f"specialist profile unavailable: {profile}")
    if lock_source.is_symlink() or not lock_source.is_file():
        raise ValueError(f"canonical profile lock unavailable: {lock_source}")
    spec = importlib.util.spec_from_file_location("flume_observer_profile_lock", lock_source)
    if spec is None or spec.loader is None:
        raise ValueError(f"canonical profile lock unavailable: {lock_source}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with module.ProfileConfigLock(profile):
        dest, target, missing = inspect(source, profile, base_config)
        if missing:
            dest.parent.mkdir(exist_ok=True)
            dest.symlink_to(target)
            if os.environ.get("FLUME_TEST_SPECIALIST_OBSERVER_INTERRUPT") == "after-link":
                os._exit(91)
    return {"changed": ["plugins/bloodbank-platform"] if missing else []}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--profile", type=Path, required=True)
    parser.add_argument("--base-config", type=Path, required=True)
    parser.add_argument("--lock-source", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.source, args.profile, args.base_config, args.check, args.lock_source)))
    except (ValueError, OSError, RuntimeError) as exc:
        sys.exit(f"specialist observer unready: {exc}")
