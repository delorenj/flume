#!/usr/bin/env python3
"""Read-only, per-PM polish readiness inventory. No persona text or credentials are emitted.

Run with PYTHONDONTWRITEBYTECODE=1; the driver gets a disposable declaration under
TMPDIR, not the project's owner-controlled .launch.yaml. No deployed file is written.
"""
import json
import os
import subprocess
import tempfile
from pathlib import Path

import yaml

REGISTRY = Path(os.environ.get("FLUME_INVENTORY_REGISTRY", "~/.hermes/agents-registry.yaml")).expanduser()
FLEET = Path(os.environ.get("HERMES_FLEET_HOME", "~/.hermes")).expanduser()


def probe(driver, repo):
    if not driver.is_file():
        return "missing"
    try:
        result = subprocess.run(
            ["python3", str(driver), "--check", "--repo", str(repo)],
            cwd=repo, capture_output=True, text=True, timeout=10,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "LAUNCH_REPO": str(repo)},
        )
        if result.returncode:
            return "probe-failed"
        if len(result.stdout) > 16_384:
            return "probe-failed"
        data = json.loads(result.stdout)
        return "supported" if data.get("path") == str(repo / ".launch.yaml") and data.get("mode") == "polish" and data.get("active") is True and not data.get("error") else "unsupported"
    except (OSError, ValueError, subprocess.TimeoutExpired, TypeError, AttributeError):
        return "probe-failed"


def effective_role(profile, role_dir):
    soul = profile / "SOUL.md"
    if not soul.exists():
        return "missing", "none"
    try:
        source = soul.resolve(strict=True)
        text = soul.read_text()
        if source == (role_dir / "runtime" / "SOUL.md").resolve():
            origin = "runtime"
        elif source == (role_dir / "SOUL.md").resolve():
            origin = "tracked"
        else:
            origin = "other"
        marker = "Composed by flume from roles/" in text
        rendered = all(h in text.splitlines() for h in ("## Identity", "## Tone", "## Role-specific behavior"))
        if marker or rendered:
            return ("polish-present" if "## Polish mode" in text else "polish-absent"), origin
        return "authored-preserve", origin
    except OSError:
        return "unreadable", "unknown"


def main():
    rows = yaml.safe_load(REGISTRY.read_text()).get("agents", {})
    result = []
    # tempfile isolates the owner declaration, including projects not currently in polish.
    with tempfile.TemporaryDirectory(prefix="flume-polish-inventory-", dir=os.environ["TMPDIR"]) as temp:
        root = Path(temp)
        (root / ".launch.yaml").write_text("mode: polish\ndeclared: 2026-11-27\nsource: inventory\n")
        for ident, row in sorted(rows.items()):
            if not isinstance(row, dict) or row.get("role") != "pm":
                continue
            role_dir = Path(row.get("role_dir") or "").expanduser()
            profile = FLEET / "profiles" / str(row.get("profile_name") or ident)
            driver = role_dir / ".scripts" / "launch-pass.py"
            state, origin = effective_role(profile, role_dir)
            result.append({"desk": ident, "driver": probe(driver, root), "effective_role": state,
                           "role_origin": origin, "prompt_present": (role_dir / ".scripts" / "polish-pass.prompt.md").is_file()})
    print(json.dumps({"registry_pm_count": len(result), "desks": result}, indent=2))


if __name__ == "__main__":
    main()
