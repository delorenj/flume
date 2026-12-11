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
    trees = {}
    for relative in ("__init__.py", "bloodbank_hermes_gateway/__init__.py",
                     "bloodbank_hermes_gateway/adapter.py", "bloodbank_hermes_gateway/plugin.py"):
        path = target / relative
        if not path.is_file():
            raise ValueError(f"Bloodbank observer entrypoint unavailable: {path}")
        try:
            trees[relative] = ast.parse(path.read_bytes(), filename=str(path))
        except (SyntaxError, ValueError, UnicodeError) as exc:
            raise ValueError(f"Bloodbank observer entrypoint invalid: {path}") from exc

    def fail(relative, detail):
        raise ValueError(f"Bloodbank observer entrypoint invalid: {target / relative} ({detail})")

    def imported(relative, module, level, symbol):
        # Require the maintained direct, unaliased import; similarly named
        # imports from unrelated modules are not the BB-43 entrypoint chain.
        return any(isinstance(node, ast.ImportFrom) and node.module == module and node.level == level
                   and any(alias.name == symbol and alias.asname in (None, symbol) for alias in node.names)
                   for node in trees[relative].body)

    shim, package = "__init__.py", "bloodbank_hermes_gateway/__init__.py"
    adapter, plugin = "bloodbank_hermes_gateway/adapter.py", "bloodbank_hermes_gateway/plugin.py"
    if not imported(shim, "bloodbank_hermes_gateway", 0, "register"):
        fail(shim, "missing supported package import")
    if not imported(package, "adapter", 1, "register"):
        fail(package, "missing supported adapter import")
    if not imported(adapter, "plugin", 1, "register_hooks"):
        fail(adapter, "missing supported hook import")

    def function(relative, name):
        matches = [node for node in trees[relative].body
                   if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name]
        if len(matches) != 1:
            fail(relative, f"missing or ambiguous {name}")
        return matches[0]

    def synchronous_entrypoint(relative, name):
        node = function(relative, name)
        if not isinstance(node, ast.FunctionDef):
            fail(relative, f"{name} must be synchronous")

        class YieldFinder(ast.NodeVisitor):
            found = False

            def visit_Yield(self, node):
                self.found = True

            def visit_YieldFrom(self, node):
                self.found = True

            # A nested scope's yields do not make the outer function a generator.
            def visit_FunctionDef(self, node):
                pass

            def visit_AsyncFunctionDef(self, node):
                pass

            def visit_Lambda(self, node):
                pass

            def visit_ClassDef(self, node):
                pass

        finder = YieldFinder()
        for statement in node.body:
            finder.visit(statement)
        if finder.found:
            fail(relative, f"{name} must not be a generator")
        return node

    def reachable_prefix(body):
        # The maintained contract uses unconditional top-level calls. A direct
        # return/raise before them cannot count as registration.
        result = []
        for stmt in body:
            if isinstance(stmt, (ast.Return, ast.Raise)):
                break
            result.append(stmt)
        return result

    register = synchronous_entrypoint(adapter, "register")
    if not register.args.args:
        fail(adapter, "register has no context")
    context = register.args.args[0].arg
    if not any(isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Call)
               and isinstance(stmt.value.func, ast.Name) and stmt.value.func.id == "register_hooks"
               and len(stmt.value.args) == 1 and isinstance(stmt.value.args[0], ast.Name)
               and stmt.value.args[0].id == context and not stmt.value.keywords for stmt in reachable_prefix(register.body)):
        fail(adapter, "register does not call register_hooks")
    hooks = synchronous_entrypoint(plugin, "register_hooks")
    if not hooks.args.args:
        fail(plugin, "register_hooks has no context")
    context = hooks.args.args[0].arg
    for name in ("pre_llm_call", "post_llm_call", "on_session_end"):
        function(plugin, name)
        if not any(isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Call)
                   and isinstance(stmt.value.func, ast.Attribute) and stmt.value.func.attr == "register_hook"
                   and isinstance(stmt.value.func.value, ast.Name) and stmt.value.func.value.id == context
                   and len(stmt.value.args) == 2 and isinstance(stmt.value.args[0], ast.Constant)
                   and stmt.value.args[0].value == name and isinstance(stmt.value.args[1], ast.Name)
                   and stmt.value.args[1].id == name for stmt in reachable_prefix(hooks.body)):
            fail(plugin, f"missing direct BB-43 registration: {name}")


def inspect(source, profile, base_config, current_config=False):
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
    if current_config:
        if not config.is_file():
            raise ValueError(f"observer config unavailable: {config}")
        try:
            effective = yaml.safe_load(config.read_text())
        except (yaml.YAMLError, UnicodeError) as exc:
            raise ValueError(f"Bloodbank observer config invalid: {config}") from exc
        if not isinstance(effective, dict) or not isinstance(effective.get("plugins"), dict):
            raise ValueError("Bloodbank observer config invalid: plugins must be a mapping")
        plugins = effective["plugins"]
        enabled, disabled = plugins.get("enabled", []), plugins.get("disabled", [])
        if not isinstance(enabled, list) or not isinstance(disabled, list):
            raise ValueError("Bloodbank observer config invalid: plugins.enabled/disabled must be lists")
        if "bloodbank-platform" not in enabled or "bloodbank-platform" in disabled:
            raise ValueError(f"Bloodbank observer not enabled in profile config: {config}")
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


def run(source, profile, base_config, check, lock_source, current_config=False):
    dest, target, missing = inspect(source, profile, base_config, current_config)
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
        dest, target, missing = inspect(source, profile, base_config, True)
        if missing:
            dest.parent.mkdir(exist_ok=True)
            dest.symlink_to(target)
            if os.environ.get("FLUME_TEST_SPECIALIST_OBSERVER_INTERRUPT") == "after-link":
                os._exit(91)
    return {"changed": ["plugins/bloodbank-platform"] if missing else []}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--current-config", action="store_true")
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--profile", type=Path, required=True)
    parser.add_argument("--base-config", type=Path, required=True)
    parser.add_argument("--lock-source", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.source, args.profile, args.base_config, args.check, args.lock_source, args.current_config)))
    except (ValueError, OSError, RuntimeError) as exc:
        sys.exit(f"specialist observer unready: {exc}")
