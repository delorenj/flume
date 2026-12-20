#!/usr/bin/env python3
"""Switch the Hermes fleet between plain AutomaticAI auto and a routing strategy (`flume gateway strategy`).

A routing strategy is a named auto policy the gateway serves as automaticai/<name>/auto[/orchestrator|/subagent|/fast|
/strong] (client-portal gateway/ops/AUTO-ROUTER.md "Routing strategies"); `metered` is the one for the days the Claude and
OpenAI plans are spent. `tokies strategy` is the front door for strategies; this engine owns only the Hermes side: the
fleet base (~/.hermes/config.yaml), the desk deltas and their rendered configs. Every Hermes surface reads them: the
Telegram desks, the Bloodbank lane, cron jobs and delegated workers.

  show [--desk P ...] [--json]                       which strategy the base and each desk run on (read-only)
  use NAME|auto [--desk P ...] [--apply] [--check-grants] [--json]

use, fleet-wide (no --desk):
  1. grant NAME to every consumer the fleet runs on (`tokies strategy grant`, additive) BEFORE any write; a refused grant
     writes nothing;
  2. back up the base, the deltas and the rendered configs (renderer.backup);
  3. rewrite every auto-family value in the base and in each delta in place (comments and layout kept):
     automaticai/auto[/slot] <-> automaticai/<name>/auto[/slot]; the picker list (providers.automaticai.models) only
     GAINS the target's names, so /model can still reach every family;
  4. render every desk under its profile lock and read it back.
use --desk P (a canary): the base only gains the picker names; the desk's delta gets the overrides that put its effective
config on NAME (the renderer's absorb rule, minimal_delta), and only that desk is rendered. `use auto --desk P` removes them.

Nothing restarts: Hermes reads the model chain per routed profile when it creates an agent. Dry-run by default.
"""
from __future__ import annotations

import argparse
import contextlib
import copy
import importlib.util
import io
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "templates/hermes-agent/scripts/hermes-profile-config.py"
TOKIES = os.environ.get("FLUME_TOKIES_BIN", "tokies")
PROVIDER = "automaticai"
KEY_ENV = "AUTOMATICAI_GATEWAY_KEY"
TOKENS_ITEM = "op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/"
AUTO_NAME = re.compile(r"^automaticai/(?:(?P<strategy>[a-z][a-z0-9-]{1,31})/)?auto(?P<slot>/(?:orchestrator|subagent|fast|strong))?$")
SLOTS = ("", "/orchestrator", "/subagent", "/fast", "/strong")
PICKER = ("providers", PROVIDER, "models")
DELTA_HEADER = "# Override-only delta for this Hermes profile.\n"


class StrategyError(RuntimeError):
    pass


def load_renderer():
    spec = importlib.util.spec_from_file_location("flume_strategy_renderer", RENDERER)
    if spec is None or spec.loader is None:
        raise StrategyError(f"renderer unavailable: {RENDERER}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


# ---------------------------------------------------------------------------------------------------------------------------
# Names


def family_names(target):
    family = "automaticai/auto" if target == "auto" else f"automaticai/{target}/auto"
    return [family + slot for slot in SLOTS]


def strategy_of(value, known):
    match = AUTO_NAME.match(value) if isinstance(value, str) else None
    if not match or (match["strategy"] and match["strategy"] not in known):
        return None
    return match["strategy"] or "auto"


def retarget(value, target, known):
    if strategy_of(value, known) is None:
        return value
    match = AUTO_NAME.match(value)
    return family_names(target)[0] + (match["slot"] or "")


def transform(tree, target, known, path=()):
    """The loaded config with every auto-family value on ``target``; the picker list is left as it is."""
    if path == PICKER:
        return copy.deepcopy(tree)
    if isinstance(tree, dict):
        return {key: transform(value, target, known, (*path, key)) for key, value in tree.items()}
    if isinstance(tree, list):
        return [transform(value, target, known, (*path, "[]")) for value in tree]
    return retarget(tree, target, known)


def strategies_in(tree, known, path=()):
    """Every strategy an auto-family value outside the picker list names."""
    if path == PICKER:
        return set()
    if isinstance(tree, dict):
        return set().union(*(strategies_in(value, known, (*path, key)) for key, value in tree.items())) if tree else set()
    if isinstance(tree, list):
        return set().union(*(strategies_in(value, known, (*path, "[]")) for value in tree)) if tree else set()
    found = strategy_of(tree, known)
    return {found} if found else set()


def verdict(found):
    return "none" if not found else next(iter(found)) if len(found) == 1 else "mixed:" + ",".join(sorted(found))


# ---------------------------------------------------------------------------------------------------------------------------
# Text edits that keep comments and layout


def scalar_edits(node, target, known, path=()):
    if path == PICKER:
        return
    if isinstance(node, yaml.MappingNode):
        for key, value in node.value:
            yield from scalar_edits(value, target, known, (*path, key.value))
    elif isinstance(node, yaml.SequenceNode):
        for value in node.value:
            yield from scalar_edits(value, target, known, (*path, "[]"))
    elif isinstance(node, yaml.ScalarNode) and node.tag == "tag:yaml.org,2002:str":
        new = retarget(node.value, target, known)
        if new != node.value:
            if node.start_mark.line != node.end_mark.line or node.style not in (None, "", "'", '"'):
                raise StrategyError(f"unsupported layout at {'.'.join(map(str, path))}: a block or multi-line scalar")
            yield node.start_mark.index, node.end_mark.index, node.style or "", node.value, new, ".".join(map(str, path))


def rewrite_text(text, target, known):
    """``text`` with every auto-family scalar outside the picker list moved onto ``target``, and the changes."""
    syntax = yaml.compose(text)
    if syntax is None:
        return text, []
    edits = sorted(scalar_edits(syntax, target, known), reverse=True)
    out = text
    for start, end, quote, _old, new, _path in edits:
        out = out[:start] + f"{quote}{new}{quote}" + out[end:]
    before = yaml.safe_load(text)
    if yaml.safe_load(out) != transform(before, target, known):
        raise StrategyError("semantic check failed after the rewrite; nothing written")
    return out, [{"path": path, "from": old, "to": new} for _s, _e, _q, old, new, path in reversed(edits)]


def ensure_picker(text, names):
    """``text`` with ``names`` appended to the block list providers.automaticai.models (only the missing ones)."""
    syntax = yaml.compose(text)
    node = syntax
    for key in PICKER:
        if not isinstance(node, yaml.MappingNode):
            raise StrategyError("the base has no providers.automaticai.models list")
        node = next((value for k, value in node.value if k.value == key), None)
    if not isinstance(node, yaml.SequenceNode) or node.flow_style or not node.value:
        raise StrategyError("providers.automaticai.models must be a non-empty block list")
    held = [item.value for item in node.value]
    missing = [name for name in names if name not in held]
    if not missing:
        return text, []
    last = node.value[-1]
    lines = text.splitlines(keepends=True)
    line = lines[last.start_mark.line]
    indent = line[: line.index("-")]
    insert = "".join(f"{indent}- {name}\n" for name in missing)
    position = sum(len(row) for row in lines[: last.end_mark.line + 1])
    out = text[:position] + insert + text[position:]
    expected = yaml.safe_load(text)
    expected["providers"][PROVIDER]["models"] = held + missing
    if yaml.safe_load(out) != expected:
        raise StrategyError("semantic check failed after the picker edit; nothing written")
    return out, missing


def atomic_write(path, text):
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.strategy-", dir=path.parent)
    try:
        os.fchmod(descriptor, path.stat().st_mode & 0o777 if path.exists() else 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


# ---------------------------------------------------------------------------------------------------------------------------
# tokies


def tokies(*args):
    try:
        done = subprocess.run([TOKIES, "strategy", *args], capture_output=True, text=True, timeout=1800)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise StrategyError(f"tokies strategy {args[0]}: {error}") from error
    try:
        body = json.loads(done.stdout)
    except ValueError as error:
        said = (done.stderr.strip().splitlines() or ["no output"])[-1]
        raise StrategyError(f"tokies strategy {args[0]} answered no JSON ({done.returncode}): {said}") from error
    return done.returncode, body


def known_and_compiled():
    code, body = tokies("list")
    if code != 0:
        raise StrategyError(f"tokies strategy list failed: {body}")
    return set(body.get("specs") or []) | set(body.get("compiled") or []), set(body.get("compiled") or [])


def consumer_of(config):
    ref = (((config or {}).get("secrets") or {}).get("onepassword") or {}).get("env", {}).get(KEY_ENV)
    return ref[len(TOKENS_ITEM):] if isinstance(ref, str) and ref.startswith(TOKENS_ITEM) else None


def grant(target, consumers, apply):
    if target == "auto" or not consumers:
        return {"skipped": "plain auto needs no grant" if target == "auto" else "no consumers", "consumers": []}
    args = ["grant", target, *[part for consumer in sorted(consumers) for part in ("--consumer", consumer)]]
    code, body = tokies(*args, *(["--yes"] if apply else []))
    rows = body.get("consumers") or []
    failed = [row for row in rows if not row.get("ok")]
    if code != 0 or failed or len(rows) != len(consumers):
        names = ", ".join(row.get("consumer", "?") + ": " + str(row.get("said", "")) for row in failed[:5])
        raise StrategyError(f"granting {target} failed for {len(failed) or 'some'} consumer(s); nothing written. {names}")
    return {"applied": apply, "consumers": rows}


# ---------------------------------------------------------------------------------------------------------------------------
# Commands


def desk_dirs(renderer, desks):
    if desks:
        return [renderer.validate_profile(desk) for desk in dict.fromkeys(desks)]
    return renderer.profile_dirs()


def cmd_show(args, renderer):
    known, compiled = known_and_compiled()
    base = renderer.load_yaml(renderer.BASE)
    rows = []
    for pdir in desk_dirs(renderer, args.desk):
        config = renderer.load_yaml(pdir / "config.yaml")
        rows.append({"profile": pdir.name, "strategy": verdict(strategies_in(config, known)), "consumer": consumer_of(config)})
    counts = {}
    for row in rows:
        counts[row["strategy"]] = counts.get(row["strategy"], 0) + 1
    return {"ok": True, "base": verdict(strategies_in(base, known)), "known": ["auto", *sorted(known)],
            "compiled": sorted(compiled), "counts": counts, "desks": rows}


def leading_comments(text):
    """The comment block a delta opens with (kept when the delta is re-serialized), else the standard header."""
    head = []
    for line in text.splitlines(keepends=True):
        if not line.startswith("#"):
            break
        head.append(line)
    return "".join(head) or DELTA_HEADER


def merge(base, override):
    out = copy.deepcopy(base)
    for key, value in override.items():
        out[key] = merge(out[key], value) if isinstance(out.get(key), dict) and isinstance(value, dict) else copy.deepcopy(value)
    return out


def prune_inherited(delta, base, known):
    """``delta`` without the auto-family values (or lists of them) it holds that equal the base's: what a canary on plain
    auto no longer needs. Everything else the delta says stays, even where it equals the base."""
    out = {}
    for key, value in delta.items():
        inherited = base.get(key) if isinstance(base, dict) else None
        if isinstance(value, dict) and isinstance(inherited, dict):
            kept = prune_inherited(value, inherited, known)
            if kept or not value:
                out[key] = kept
        elif value == inherited and strategies_in(value, known):
            continue
        else:
            out[key] = copy.deepcopy(value)
    return out


def canary_delta(renderer, base, pdir, target, known):
    """The desk's new delta: what it says now, plus the overrides that put its effective config on ``target`` (only the
    values that differ, as the renderer's minimal_delta finds them); on plain auto the redundant ones are dropped."""
    old = renderer.load_yaml(pdir / "config.delta.yaml")
    current = renderer.expected_config(base, old, pdir.name)
    desired = transform(current, target, known)
    new = merge(old, renderer.minimal_delta(desired, current))
    if target == "auto":
        new = prune_inherited(new, base, known)
    if renderer.without_render_pins(renderer.expected_config(base, new, pdir.name)) != renderer.without_render_pins(desired):
        raise StrategyError(f"{pdir.name}: the new delta does not render the desired config; nothing written")
    return old, new


def cmd_use(args, renderer):
    known, compiled = known_and_compiled()
    target = args.name
    if target != "auto" and target not in compiled:
        raise StrategyError(f"{target} is not a compiled strategy the gateway serves (compiled: {', '.join(sorted(compiled)) or 'none'})")
    base_text = renderer.BASE.read_text()
    base = yaml.safe_load(base_text)
    targets = desk_dirs(renderer, args.desk)
    canary = bool(args.desk)

    # The new base text: the picker gains the target's names; fleet-wide, every value moves.
    new_base, picker_added = ensure_picker(base_text, family_names(target))
    base_changes = []
    if not canary:
        new_base, base_changes = rewrite_text(new_base, target, known)
    new_base_tree = yaml.safe_load(new_base)

    # Every desk's new delta.
    plans = []
    for pdir in targets:
        delta_path = pdir / "config.delta.yaml"
        text = delta_path.read_text() if delta_path.exists() else ""
        if canary:
            old, new = canary_delta(renderer, new_base_tree, pdir, target, known)
            new_text = text if new == old else leading_comments(text) + renderer.dump_yaml(new)
            changes = [] if new == old else [{"path": "(delta)", "from": "", "to": f"overrides for {target}"}]
        else:
            new_text, changes = rewrite_text(text, target, known) if text.strip() else (text, [])
        # The consumer the desk will run on: base plus its delta, never a rendered file that may be stale.
        effective = renderer.expected_config(base, renderer.load_yaml(delta_path), pdir.name)
        plans.append({"pdir": pdir, "delta": delta_path, "text": new_text, "changed": new_text != text, "changes": changes,
                      "consumer": consumer_of(effective)})

    consumers = {plan["consumer"] for plan in plans if plan["consumer"]}
    if not canary and consumer_of(base):
        consumers.add(consumer_of(base))
    report = {"ok": True, "target": target, "apply": args.apply, "scope": "desk" if canary else "fleet",
              "base": {"file": str(renderer.BASE), "picker_added": picker_added, "changes": base_changes},
              "consumers": sorted(consumers), "restart": "not-needed: Hermes reads the model chain per routed profile on agent create"}
    if args.apply or args.check_grants:
        report["grant"] = grant(target, consumers, args.apply)
    if not args.apply:
        report["desks"] = [{"profile": plan["pdir"].name, "delta": "planned" if plan["changed"] else "unchanged",
                            "changes": len(plan["changes"]), "render": "planned"} for plan in plans]
        report["hint"] = "rerun with --apply to switch"
        return report

    paths = [renderer.BASE] + [p for plan in plans for p in (plan["delta"], plan["pdir"] / "config.yaml")]
    with contextlib.redirect_stdout(io.StringIO()):
        report["backup"] = str(renderer.backup(paths, f"strategy-{target}") or "")
    if new_base != base_text:
        atomic_write(renderer.BASE, new_base)
    rows, base_tree = [], renderer.load_yaml(renderer.BASE)
    for plan in plans:
        pdir, row = plan["pdir"], {"profile": plan["pdir"].name, "changes": len(plan["changes"])}
        try:
            with renderer.PROFILE_LOCK.ProfileConfigLock(pdir):
                if plan["changed"]:
                    atomic_write(plan["delta"], plan["text"])
                row["delta"] = "written" if plan["changed"] else "unchanged"
                expected = renderer.expected_config(base_tree, renderer.load_yaml(plan["delta"]), pdir.name)
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    renderer.write_generated(pdir / "config.yaml", expected)
                actual = renderer.load_yaml(pdir / "config.yaml")
                row["render"] = "rendered"
                row["strategy"] = verdict(strategies_in(actual, known))
                row["ok"] = row["strategy"] == target
        except Exception as error:  # noqa: BLE001 - one desk's failure is reported, the rest still render
            row.update(ok=False, error=f"{type(error).__name__}: {error}")
        rows.append(row)
    report["desks"] = rows
    report["ok"] = all(row.get("ok") for row in rows)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    show = sub.add_parser("show")
    show.add_argument("--desk", action="append", default=[])
    show.add_argument("--json", action="store_true")
    use = sub.add_parser("use")
    use.add_argument("name", help="a compiled routing strategy, or auto")
    use.add_argument("--desk", action="append", default=[], help="only this desk (a canary); repeat")
    use.add_argument("--apply", action="store_true")
    use.add_argument("--check-grants", action="store_true", help="plan: also dry-run the grants (one gateway call per consumer)")
    use.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    try:
        renderer = load_renderer()
        report = cmd_show(args, renderer) if args.command == "show" else cmd_use(args, renderer)
    except (StrategyError, ValueError, OSError, yaml.YAMLError) as error:
        report = {"ok": False, "error": str(error)}
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(render_text(report))
    return 0 if report.get("ok") else 1


def render_text(report):
    if "error" in report:
        return f"✗ {report['error']}"
    if "counts" in report:
        lines = [f"base: {report['base']}", *(f"{row['strategy']:>10}  {row['profile']}" for row in report["desks"])]
        lines.append(", ".join(f"{count} {name}" for name, count in sorted(report["counts"].items())) + f" ({len(report['desks'])} desks)")
        return "\n".join(lines)
    base = report["base"]
    lines = [f"{report['scope']} -> {report['target']}{'' if report['apply'] else ' (plan)'}",
             f"base: {len(base['changes'])} value(s), picker +{len(base['picker_added'])}",
             f"consumers to grant: {len(report['consumers'])}"]
    for row in report.get("desks", []):
        mark = "✓" if row.get("ok", True) else "✗"
        lines.append(f"{mark} {row['profile']}: delta={row.get('delta')} render={row.get('render')}"
                     + (f" strategy={row['strategy']}" if "strategy" in row else "") + (f" error={row['error']}" if "error" in row else ""))
    if "hint" in report:
        lines.append(report["hint"])
    return "\n".join(lines)


if __name__ == "__main__":
    sys.exit(main())
