#!/usr/bin/env python3
"""flume channel-state: ONE locked, rollback-safe write of an employee's channel state.

`flume channel offline|online` plans in TypeScript and verifies against Telegram/Slack; this is
the only part that writes. It takes the registry flock, then the renderer's own per-profile
config lock (the same order the channel transaction uses), re-checks what the plan assumed,
writes the profile DELTA, renders that ONE profile through the canonical renderer
(`hermes-profile-config.py`, never an absorb), and writes the registry row last. A failure at
any step puts every file back byte for byte.

A second mode, ``"mode": "desk-refs"`` (see `apply_desk_refs`), sets only
``secrets.onepassword.env`` references on one desk (the employee's own Plane key) under the same
locks and render, without reading or writing the registry.

stdin  : one JSON request (see `apply` / `apply_desk_refs`)
stdout : one JSON result. `ok: false` carries `code` and `error`; exit 1.

It never reads, resolves, or prints a credential: references are `op://` strings and are
written verbatim. Values never pass through here.
"""
from __future__ import annotations

import fcntl
import importlib.util
import json
import os
import re
import stat
import sys
import tempfile
import time
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover
    print(json.dumps({"ok": False, "code": "no-yaml", "error": "PyYAML required"}))
    sys.exit(1)

OP_REF = re.compile(r"^op://[^/\s\"'`$\\]+/[^/\s\"'`$\\]+/[^\s\"'`$\\]+$")
PROFILE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")


class Refusal(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def load_renderer(source: Path, fleet_home: Path, registry: Path):
    """Import THE renderer bound to this fleet home (it reads its env at import)."""
    if source.is_symlink() or not source.is_file():
        raise Refusal("renderer-missing", f"canonical profile renderer not found: {source}")
    os.environ["HERMES_FLEET_HOME"] = str(fleet_home)
    os.environ["HERMES_AGENTS_REGISTRY"] = str(registry)
    spec = importlib.util.spec_from_file_location("flume_channel_renderer", source)
    if spec is None or spec.loader is None:
        raise Refusal("renderer-unloadable", f"cannot load renderer: {source}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class RegistryLock:
    """The registry flock other writers take (`<registry>.lock`); acquired BEFORE the profile lock."""

    def __init__(self, registry: Path):
        self.registry = registry
        self.path = registry.with_name(registry.name + ".lock")
        self.fd: int | None = None

    def __enter__(self):
        if self.path.parent.is_symlink() or not self.path.parent.is_dir():
            raise Refusal("registry-lock", f"registry parent must be a real directory: {self.path.parent}")
        if self.path.is_symlink():
            raise Refusal("registry-lock", f"refusing registry lock symlink: {self.path}")
        flags = os.O_RDWR | os.O_CREAT | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(self.path, flags, 0o600)
        deadline = time.monotonic() + float(os.environ.get("HERMES_REGISTRY_LOCK_TIMEOUT_SECONDS", "30"))
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    os.close(fd)
                    raise Refusal("registry-lock", f"timed out waiting for registry lock: {self.path}")
                time.sleep(0.05)
        self.fd = fd
        return self

    def __exit__(self, *_exc):
        if self.fd is not None:
            try:
                fcntl.flock(self.fd, fcntl.LOCK_UN)
            finally:
                os.close(self.fd)
            self.fd = None


def read_bytes(path: Path) -> bytes | None:
    try:
        if path.is_symlink():
            raise Refusal("symlink", f"refusing symlink: {path}")
        return path.read_bytes()
    except FileNotFoundError:
        return None


def write_atomic(path: Path, content: bytes, mode: int) -> None:
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.channel-", dir=path.parent)
    tmp = Path(name)
    try:
        os.fchmod(descriptor, mode)
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def file_mode(path: Path, default: int) -> int:
    try:
        return stat.S_IMODE(path.stat().st_mode)
    except FileNotFoundError:
        return default


def before_render(r, generated: Path) -> list[tuple[Path, bytes | None, int]]:
    """config.yaml and the renderer's record of it, as they are now. They go back together: a record left
    from an undone render would make a later one take the restored values for edits made by hand."""
    record = r.render_record_path(generated) if hasattr(r, "render_record_path") else None
    return [(path, read_bytes(path), file_mode(path, 0o600)) for path in (generated, record) if path]


def put_back(written: list[tuple[Path, bytes | None, int]]) -> None:
    for path, content, mode in reversed(written):
        try:
            if content is None:
                path.unlink(missing_ok=True)
            elif read_bytes(path) != content:
                write_atomic(path, content, mode)
        except (OSError, Refusal):
            pass  # keep restoring the rest; the error being raised is the original one


def render_delta(delta: dict, original: bytes | None) -> bytes:
    """The full-dump FALLBACK: keep the original's comment lines, then the mapping.

    Lossy on purpose only as a last resort (comments hoisted to the top, inline comments dropped, `off` re-spelled
    `false`): `edit_delta` is the path every write takes, and this runs only when that targeted edit cannot be proven.
    """
    comments: list[str] = []
    for line in (original or b"").decode("utf-8").splitlines():
        if line.lstrip().startswith("#") and line not in comments:
            comments.append(line)
    head = ("\n".join(comments) + "\n") if comments else ""
    return (head + yaml.safe_dump(delta, sort_keys=False, allow_unicode=True)).encode("utf-8")


PLAIN_SCALAR = re.compile(r"[A-Za-z0-9_./:@+%=-]+")
KEY_LINE = re.compile(r"^( *)([A-Za-z0-9_][A-Za-z0-9_.-]*)[ \t]*:(?=[ \t]|$)(.*)$")


def scalar_text(value) -> str:
    """One YAML scalar as it would be typed: true/false, a plain op:// reference, else a JSON (double-quoted) string."""
    if isinstance(value, bool):
        return "true" if value else "false"
    text = str(value)
    if PLAIN_SCALAR.fullmatch(text):
        try:
            if yaml.safe_load(text) == text:
                return text
        except yaml.YAMLError:
            pass
    return json.dumps(text, ensure_ascii=False)


def split_value(rest: str) -> tuple[str, str]:
    """`rest` is what follows `key:` on a line: (the value text, the inline comment with its leading space, or "")."""
    stripped = rest.lstrip()
    lead = rest[: len(rest) - len(stripped)]
    if stripped[:1] in ('"', "'"):
        quote, i = stripped[0], 1
        while i < len(stripped):
            if quote == '"' and stripped[i] == "\\":
                i += 2
                continue
            if stripped[i] == quote:
                if quote == "'" and stripped[i + 1 : i + 2] == "'":
                    i += 2
                    continue
                break
            i += 1
        value, tail = stripped[: i + 1], stripped[i + 1 :]
        comment = re.search(r"[ \t]+#.*$", tail)
        return value, comment.group(0) if comment else ""
    if stripped.startswith("#"):
        return "", lead + stripped if lead else " " + stripped
    comment = re.search(r"[ \t]+#.*$", stripped)
    return (stripped[: comment.start()] if comment else stripped).strip(), comment.group(0) if comment else ""


def set_scalar(text: str, path: list[str], value) -> str | None:
    """Set ONE nested block-style mapping key to a scalar and touch no other byte: comments (full-line and inline),
    ordering, quoting and non-ASCII text all survive. A missing key (or missing parent mappings) is inserted at the end
    of its parent block. Returns None when the layout is not plain block style (a flow mapping, a quoted or complex key
    that could hide a duplicate, a key that holds a mapping, tab indentation), so the caller falls back and verifies."""
    lines = text.splitlines(keepends=True)
    if lines and not lines[-1].endswith("\n"):
        lines[-1] += "\n"

    def indent(line: str) -> int:
        return len(line) - len(line.lstrip(" "))

    def blank(line: str) -> bool:
        return not line.strip() or line.lstrip().startswith("#")

    def list_item(line: str) -> bool:
        body = line.strip()
        return body == "-" or body.startswith("- ")

    if any(line[indent(line) : indent(line) + 1] == "\t" for line in lines if line.strip()):
        return None
    start, end, parent = 0, len(lines), -1
    for depth, key in enumerate(path):
        last = depth == len(path) - 1
        child = None
        found = None
        for i in range(start, end):
            line = lines[i]
            if blank(line):
                continue
            if child is None:
                child = indent(line)
            if indent(line) != child or list_item(line):
                continue  # deeper content, or a sequence written at its key's own indent
            match = KEY_LINE.match(line.rstrip("\n"))
            if not match:
                return None  # a quoted, complex or flow key: a miss here could write a duplicate
            if match.group(2) == key and found is None:
                found = i
        if found is None:
            pad = child if child is not None else parent + 2 if parent >= 0 else 0
            at = end
            while at > start and blank(lines[at - 1]):
                at -= 1
            fresh = []
            for offset, name in enumerate(path[depth:]):
                prefix = " " * (pad + 2 * offset)
                fresh.append(f"{prefix}{name}: {scalar_text(value)}\n" if depth + offset == len(path) - 1 else f"{prefix}{name}:\n")
            lines[at:at] = fresh
            return "".join(lines)
        match = KEY_LINE.match(lines[found].rstrip("\n"))
        value_text, comment = split_value(match.group(3))
        block_end = end
        for i in range(found + 1, end):
            if not blank(lines[i]) and indent(lines[i]) <= indent(lines[found]) and not list_item(lines[i]):
                block_end = i
                break
        has_children = any(not blank(lines[i]) for i in range(found + 1, block_end))
        if last:
            if has_children or value_text[:1] in ("{", "[", "|", ">", "&", "*", "!"):
                return None
            lines[found] = f"{match.group(1)}{key}: {scalar_text(value)}{comment}\n"
            return "".join(lines)
        if value_text:
            return None  # `key: {}` / `key: [..]` / a scalar where a mapping is needed: not a plain block
        start, end, parent = found + 1, block_end, indent(lines[found])
    return None


def edit_delta(original: bytes | None, edits: list[tuple[list[str], object]], target: dict) -> bytes:
    """Apply `edits` to the delta TEXT in place; proven by re-parsing to exactly `target`, else the full-dump fallback."""
    text = (original or b"").decode("utf-8")
    for path, value in edits:
        edited = set_scalar(text, path, value)
        if edited is None:
            return render_delta(target, original)
        text = edited
    try:
        same = (yaml.safe_load(text) or {}) == target
    except yaml.YAMLError:
        same = False
    return text.encode("utf-8") if same else render_delta(target, original)


def other_claims(agents: dict, agent_id: str, platform: str, fields: dict[str, str]):
    """Another agent whose `platform` block carries every one of `fields` (all non-empty)."""
    if not fields or any(not str(value) for value in fields.values()):
        return None
    for other_id, row in agents.items():
        if other_id == agent_id or not isinstance(row, dict):
            continue
        block = row.get(platform)
        if not isinstance(block, dict):
            continue
        if all(str(block.get(key) or "") == str(value) for key, value in fields.items()):
            return other_id
    return None


def edit_platform_block(text: str, agent_id: str, platform: str, block: dict) -> str | None:
    """Rewrite ONE `agents.<id>.<platform>` block in place and touch no other byte of the registry.

    A whole-file `yaml.safe_dump` re-indents every list and re-escapes every non-ASCII string in the
    fleet registry (73 lines of churn on the live one), and other agents write that file too. Returns
    None when the layout is not the plain block style this expects; the caller then verifies and falls
    back to a full dump.
    """
    lines = text.splitlines(keepends=True)

    def indent(line: str) -> int:
        return len(line) - len(line.lstrip(" "))

    def blank(line: str) -> bool:
        return not line.strip() or line.lstrip().startswith("#")

    start = next((i for i, line in enumerate(lines) if line.rstrip("\n") == "agents:"), None)
    if start is None:
        return None
    row = next((i for i in range(start + 1, len(lines)) if re.fullmatch(rf"  {re.escape(agent_id)}:\s*", lines[i].rstrip("\n"))), None)
    if row is None:
        return None
    row_end = len(lines)
    for i in range(row + 1, len(lines)):
        if not blank(lines[i]) and indent(lines[i]) <= 2:
            row_end = i
            break
    while row_end > row + 1 and blank(lines[row_end - 1]):
        row_end -= 1
    head = next((i for i in range(row + 1, row_end) if re.match(rf"    {re.escape(platform)}:", lines[i])), None)
    rendered = yaml.safe_dump(block, sort_keys=False, default_flow_style=False, allow_unicode=True)
    body = [f"      {line}\n" if line else "\n" for line in rendered.rstrip("\n").split("\n")]
    fresh = [f"    {platform}:\n", *body] if block else [f"    {platform}: {{}}\n"]
    if head is None:
        lines[row_end:row_end] = fresh
    else:
        end = head + 1
        while end < row_end and (blank(lines[end]) or indent(lines[end]) > 4):
            end += 1
        while end > head + 1 and blank(lines[end - 1]):
            end -= 1
        lines[head:end] = fresh
    return "".join(lines)


def apply(req: dict) -> dict:
    fleet = Path(req["fleet_home"])
    registry = Path(req["registry"])
    agent_id = req["employee"]
    platform = req["platform"]
    profile_name = req["profile_name"]
    if not PROFILE_NAME.fullmatch(profile_name or ""):
        raise Refusal("invalid-profile", f"invalid profile name: {profile_name!r}")
    for ref in (req.get("delta_refs") or {}).values():
        if not isinstance(ref, str) or not OP_REF.fullmatch(ref):
            raise Refusal("invalid-reference", "a credential reference must be op://<vault>/<item>/<field>")
    r = load_renderer(Path(req["renderer"]), fleet, registry)
    pdir = r.PROFILES / profile_name
    if pdir.is_symlink() or not pdir.is_dir():
        raise Refusal("desk", f"profile must be a real directory: {pdir}")
    delta_path = pdir / "config.delta.yaml"
    generated_path = pdir / "config.yaml"

    with RegistryLock(registry):
        with r.PROFILE_LOCK.ProfileConfigLock(pdir):
            reg_before = read_bytes(registry)
            delta_before = read_bytes(delta_path)
            gen_before = before_render(r, generated_path)
            if reg_before is None:
                raise Refusal("registry-missing", f"registry not found: {registry}")
            data = yaml.safe_load(reg_before.decode("utf-8")) or {}
            agents = data.get("agents") if isinstance(data, dict) else None
            row = agents.get(agent_id) if isinstance(agents, dict) else None
            if not isinstance(row, dict):
                raise Refusal("unknown-employee", f"{agent_id} has no registry row")
            if str(row.get("profile_name") or agent_id) != profile_name:
                raise Refusal("stale-plan", f"{agent_id} now maps to profile {row.get('profile_name')!r}, not {profile_name!r}")
            block = row.get(platform)
            if block is not None and not isinstance(block, dict):
                raise Refusal("registry-shape", f"{agent_id}.{platform} is not a mapping")
            block = dict(block or {})
            if "expect_status" in req and (block.get("provisioning_status") or None) != req["expect_status"]:
                raise Refusal("stale-plan", f"{agent_id}.{platform} status changed from "
                              f"{req['expect_status']!r} to {block.get('provisioning_status')!r} since the preview")
            for fields in req.get("unique") or []:
                owner = other_claims(agents, agent_id, platform, fields)
                if owner:
                    raise Refusal("duplicate-bot", f"{platform} bot identity is already assigned to {owner}")

            for key, value in (req.get("registry_set") or {}).items():
                block[key] = value
            for key in req.get("registry_unset") or []:
                block.pop(key, None)
            row[platform] = block
            # Touch only this row's block; keep a full dump as the verified fallback.
            edited = edit_platform_block(reg_before.decode("utf-8"), agent_id, platform, block)
            try:
                same = edited is not None and yaml.safe_load(edited) == data
            except yaml.YAMLError:
                same = False
            reg_after = edited.encode("utf-8") if same else yaml.safe_dump(data, sort_keys=False).encode("utf-8")

            try:
                delta = r.load_yaml(delta_path)
            except SystemExit as exc:
                raise Refusal("delta-unreadable", str(exc))
            if not isinstance(delta, dict):
                raise Refusal("delta-shape", "config.delta.yaml is not a mapping")
            plats = delta.setdefault("platforms", {})
            if not isinstance(plats, dict):
                raise Refusal("delta-shape", "platforms in the delta is not a mapping")
            plat = plats.setdefault(platform, {})
            if not isinstance(plat, dict):
                raise Refusal("delta-shape", f"platforms.{platform} in the delta is not a mapping")
            plat["enabled"] = bool(req["delta_enabled"])
            refs = req.get("delta_refs") or {}
            if refs:
                onepassword = delta.setdefault("secrets", {}).setdefault("onepassword", {})
                if not isinstance(onepassword, dict):
                    raise Refusal("delta-shape", "secrets.onepassword in the delta is not a mapping")
                # Only the env keys: `enabled` is the fleet base's to declare, not a desk delta's.
                env = onepassword.setdefault("env", {})
                if not isinstance(env, dict):
                    raise Refusal("delta-shape", "secrets.onepassword.env in the delta is not a mapping")
                env.update(refs)
            edits = [(["platforms", platform, "enabled"], bool(req["delta_enabled"]))]
            edits += [(["secrets", "onepassword", "env", key], ref) for key, ref in refs.items()]
            delta_after = edit_delta(delta_before, edits, delta)

            base = r.load_yaml(r.BASE)
            # THE expected config (merge + renderer pins) from the delta as it will be written.
            expected = r.expected_config(base, delta, pdir)
            # A failure restores exactly what changed: put_back leaves a file that still has its bytes alone.
            written: list[tuple[Path, bytes | None, int]] = []
            try:
                backup = r.backup([generated_path, delta_path], "channel")
                write_atomic(delta_path, delta_after, 0o600)
                written.append((delta_path, delta_before, file_mode(delta_path, 0o600)))
                written += gen_before  # before the call: a render can fail between its two files
                r.write_generated(generated_path, expected)
                write_atomic(registry, reg_after, file_mode(registry, 0o600))
            except BaseException:
                put_back(written)
                raise
    return {
        "ok": True,
        "profile": profile_name,
        "delta": str(delta_path),
        "generated": str(generated_path),
        "registry": str(registry),
        "backup": str(backup) if backup else None,
    }


def apply_desk_refs(req: dict) -> dict:
    """``mode: desk-refs``: set ``secrets.onepassword.env`` references on ONE desk and nothing else.

    The employee's own Plane key (``flume`` org.plane-credential / ``identity provision``) is a desk fact,
    not a channel: no registry row is read or written and no platform is toggled, so a portable specialist
    with no registry row is served the same way. Same locks (registry, then the renderer's profile lock),
    same canonical render of the one profile, same byte-for-byte rollback as ``apply``.

    ``expect_refs`` maps an env key to the reference the plan saw in the delta (``None`` = absent); any
    difference is a ``stale-plan`` refusal, so a concurrent edit is never overwritten.
    """
    fleet = Path(req["fleet_home"])
    registry = Path(req["registry"])
    profile_name = req["profile_name"]
    if not PROFILE_NAME.fullmatch(profile_name or ""):
        raise Refusal("invalid-profile", f"invalid profile name: {profile_name!r}")
    refs = req.get("delta_refs") or {}
    if not isinstance(refs, dict) or not refs:
        raise Refusal("invalid-request", "desk-refs needs at least one delta_refs entry")
    for key, ref in refs.items():
        if not isinstance(key, str) or not re.fullmatch(r"[A-Z][A-Z0-9_]{0,63}", key):
            raise Refusal("invalid-request", f"invalid env key: {key!r}")
        if not isinstance(ref, str) or not OP_REF.fullmatch(ref):
            raise Refusal("invalid-reference", "a credential reference must be op://<vault>/<item>/<field>")
    r = load_renderer(Path(req["renderer"]), fleet, registry)
    pdir = r.PROFILES / profile_name
    if pdir.is_symlink() or not pdir.is_dir():
        raise Refusal("desk", f"profile must be a real directory: {pdir}")
    delta_path = pdir / "config.delta.yaml"
    generated_path = pdir / "config.yaml"

    with RegistryLock(registry):
        with r.PROFILE_LOCK.ProfileConfigLock(pdir):
            delta_before = read_bytes(delta_path)
            gen_before = before_render(r, generated_path)
            try:
                delta = r.load_yaml(delta_path)
            except SystemExit as exc:
                raise Refusal("delta-unreadable", str(exc))
            if not isinstance(delta, dict):
                raise Refusal("delta-shape", "config.delta.yaml is not a mapping")
            secrets = delta.get("secrets")
            current_env = {}
            if isinstance(secrets, dict) and isinstance(secrets.get("onepassword"), dict) and isinstance(secrets["onepassword"].get("env"), dict):
                current_env = secrets["onepassword"]["env"]
            for key, want in (req.get("expect_refs") or {}).items():
                if current_env.get(key) != want:
                    raise Refusal("stale-plan", f"{profile_name}: delta {key} changed since the plan")
            onepassword = delta.setdefault("secrets", {})
            if not isinstance(onepassword, dict):
                raise Refusal("delta-shape", "secrets in the delta is not a mapping")
            onepassword = onepassword.setdefault("onepassword", {})
            if not isinstance(onepassword, dict):
                raise Refusal("delta-shape", "secrets.onepassword in the delta is not a mapping")
            # Only the env keys: `enabled` is the fleet base's to declare (the handbook owns no delta path for it).
            env = onepassword.setdefault("env", {})
            if not isinstance(env, dict):
                raise Refusal("delta-shape", "secrets.onepassword.env in the delta is not a mapping")
            env.update(refs)
            # A targeted textual edit: every other byte of the delta (comments, quoting, non-ASCII, `off`) is kept.
            delta_after = edit_delta(delta_before, [(["secrets", "onepassword", "env", key], ref) for key, ref in refs.items()], delta)

            base = r.load_yaml(r.BASE)
            expected = r.expected_config(base, delta, pdir)
            written: list[tuple[Path, bytes | None, int]] = []
            try:
                backup = r.backup([generated_path, delta_path], "desk-refs")
                write_atomic(delta_path, delta_after, 0o600)
                written.append((delta_path, delta_before, file_mode(delta_path, 0o600)))
                written += gen_before  # before the call: a render can fail between its two files
                r.write_generated(generated_path, expected)
            except BaseException:
                put_back(written)
                raise
    return {
        "ok": True,
        "profile": profile_name,
        "delta": str(delta_path),
        "generated": str(generated_path),
        "backup": str(backup) if backup else None,
    }


def main() -> int:
    try:
        request = json.load(sys.stdin)
        result = apply_desk_refs(request) if request.get("mode") == "desk-refs" else apply(request)
    except Refusal as exc:
        print(json.dumps({"ok": False, "code": exc.code, "error": str(exc)}))
        return 1
    except SystemExit as exc:
        print(json.dumps({"ok": False, "code": "renderer-exit", "error": str(exc)}))
        return 1
    except Exception as exc:  # the files were restored by apply(); say what failed, never a value
        print(json.dumps({"ok": False, "code": "internal", "error": f"{type(exc).__name__}: {exc}"}))
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
