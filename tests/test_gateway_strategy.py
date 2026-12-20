"""Offline regressions for scripts/gateway-strategy.py (`flume gateway strategy`). A stub tokies stands in for the gateway."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "scripts/gateway-strategy.py"
spec = importlib.util.spec_from_file_location("gateway_strategy_test", ENGINE)
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)
KNOWN = {"metered"}

BASE = """\
# fleet base
model:
  provider: automaticai
  default: automaticai/auto   # the main model
  aliases:
    auto: automaticai/auto
    fast: 'automaticai/auto/fast'
fallback_providers:
- provider: automaticai
  model: automaticai/auto/subagent
providers:
  automaticai:
    api: https://api.automaticai.io/v1
    key_env: AUTOMATICAI_GATEWAY_KEY
    default_model: automaticai/auto
    models:
    - automaticai/personal/glm-5.3
    - automaticai/auto
    - automaticai/auto/fast
delegation:
  provider: automaticai
  model: automaticai/auto/subagent
other:
  ipm: automaticai/ipm-auto
  explicit: automaticai/personal/glm-5.3
secrets:
  onepassword:
    env:
      AUTOMATICAI_GATEWAY_KEY: op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/hermes
"""


def test_retarget_moves_only_auto_family_names():
    assert g.retarget("automaticai/auto", "metered", KNOWN) == "automaticai/metered/auto"
    assert g.retarget("automaticai/auto/strong", "metered", KNOWN) == "automaticai/metered/auto/strong"
    assert g.retarget("automaticai/metered/auto/fast", "auto", KNOWN) == "automaticai/auto/fast"
    for name in ["automaticai/ipm-auto", "automaticai/genesis/auto", "automaticai/personal/glm-5.3", 3, None]:
        assert g.retarget(name, "metered", KNOWN) == name


def test_rewrite_keeps_comments_quotes_and_the_picker():
    text, changes = g.rewrite_text(BASE, "metered", KNOWN)
    assert "# fleet base" in text and "# the main model" in text
    assert "fast: 'automaticai/metered/auto/fast'" in text
    tree = yaml.safe_load(text)
    assert tree["model"]["default"] == "automaticai/metered/auto"
    assert tree["delegation"]["model"] == "automaticai/metered/auto/subagent"
    assert tree["fallback_providers"][0]["model"] == "automaticai/metered/auto/subagent"
    assert tree["providers"]["automaticai"]["models"][1:] == ["automaticai/auto", "automaticai/auto/fast"]
    assert tree["other"] == {"ipm": "automaticai/ipm-auto", "explicit": "automaticai/personal/glm-5.3"}
    assert len(changes) == 6
    back, _ = g.rewrite_text(text, "auto", KNOWN)
    assert back == BASE


def test_picker_only_gains_missing_names():
    text, added = g.ensure_picker(BASE, g.family_names("metered"))
    assert added == g.family_names("metered")
    models = yaml.safe_load(text)["providers"]["automaticai"]["models"]
    assert models[:3] == ["automaticai/personal/glm-5.3", "automaticai/auto", "automaticai/auto/fast"]
    assert models[3:] == g.family_names("metered")
    again, none = g.ensure_picker(text, g.family_names("metered"))
    assert (again, none) == (text, [])


def test_block_scalars_refuse():
    with pytest.raises(g.StrategyError):
        g.rewrite_text("model:\n  default: >\n    automaticai/auto\n", "metered", KNOWN)


def fleet(tmp_path, delta="# keep me\ntts:\n  provider: vox\n"):
    home = tmp_path / "hermes"
    desk = home / "profiles/demo-pm"
    desk.mkdir(parents=True)
    (home / "config.yaml").write_text(BASE)
    (desk / "config.delta.yaml").write_text(delta)
    (desk / "config.yaml").write_text("# generated\n")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    log = tmp_path / "tokies.log"
    tokies = bin_dir / "tokies"
    tokies.write_text(f"""#!{sys.executable}
import json, sys
args = sys.argv[1:]
open({str(log)!r}, "a").write(json.dumps(args) + "\\n")
if args[:2] == ["strategy", "list"]:
    print(json.dumps({{"specs": ["metered"], "compiled": ["metered"]}}))
elif args[:2] == ["strategy", "grant"]:
    names = [args[i + 1] for i, a in enumerate(args) if a == "--consumer"]
    refuse = "hermes-refused" in names
    print(json.dumps({{"consumers": [{{"consumer": n, "ok": n != "hermes-refused", "said": "x"}} for n in names]}}))
    sys.exit(2 if refuse else 0)
""")
    tokies.chmod(0o755)
    env = {**os.environ, "HERMES_FLEET_HOME": str(home), "FLUME_TOKIES_BIN": str(tokies),
           "HERMES_AGENTS_REGISTRY": str(home / "agents-registry.yaml"), "PYTHONDONTWRITEBYTECODE": "1"}
    return home, desk, log, env


def run(env, *args):
    done = subprocess.run([sys.executable, str(ENGINE), *args, "--json"], capture_output=True, text=True, env=env, timeout=120)
    return done.returncode, json.loads(done.stdout)


def test_fleet_switch_grants_first_rewrites_and_renders(tmp_path):
    home, desk, log, env = fleet(tmp_path, "# keep me\ndelegation:\n  model: automaticai/auto/fast\n")
    code, plan = run(env, "use", "metered")
    assert code == 0 and plan["apply"] is False and not log.read_text().count("grant")
    assert (home / "config.yaml").read_text() == BASE
    code, done = run(env, "use", "metered", "--apply")
    assert code == 0, done
    grants = [json.loads(line) for line in log.read_text().splitlines() if '"grant"' in line]
    assert grants and "--yes" in grants[0] and "hermes" in grants[0]
    base = yaml.safe_load((home / "config.yaml").read_text())
    assert base["model"]["default"] == "automaticai/metered/auto"
    assert base["providers"]["automaticai"]["models"][-5:] == g.family_names("metered")
    assert "# keep me" in (desk / "config.delta.yaml").read_text()
    rendered = yaml.safe_load((desk / "config.yaml").read_text())
    assert rendered["delegation"]["model"] == "automaticai/metered/auto/fast"
    assert done["desks"][0]["strategy"] == "metered"
    code, shown = run(env, "show")
    assert shown["base"] == "metered" and shown["counts"] == {"metered": 1}
    code, back = run(env, "use", "auto", "--apply")
    assert code == 0
    assert yaml.safe_load((home / "config.yaml").read_text())["model"]["default"] == "automaticai/auto"


def test_refused_grant_writes_nothing(tmp_path):
    home, desk, log, env = fleet(tmp_path, "secrets:\n  onepassword:\n    env:\n"
                                 "      AUTOMATICAI_GATEWAY_KEY: op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/hermes-refused\n")
    before = (desk / "config.delta.yaml").read_text()
    code, report = run(env, "use", "metered", "--apply")
    assert code == 1 and "granting metered failed" in report["error"]
    assert (home / "config.yaml").read_text() == BASE
    assert (desk / "config.delta.yaml").read_text() == before


def test_canary_desk_adds_overrides_and_auto_removes_them(tmp_path):
    home, desk, log, env = fleet(tmp_path)
    code, done = run(env, "use", "metered", "--desk", "demo-pm", "--apply")
    assert code == 0, done
    base = yaml.safe_load((home / "config.yaml").read_text())
    assert base["model"]["default"] == "automaticai/auto", "a canary never moves the base"
    assert base["providers"]["automaticai"]["models"][-5:] == g.family_names("metered")
    delta = (desk / "config.delta.yaml").read_text()
    assert delta.startswith("# keep me\n") and yaml.safe_load(delta)["tts"] == {"provider": "vox"}
    rendered = yaml.safe_load((desk / "config.yaml").read_text())
    assert rendered["model"]["default"] == "automaticai/metered/auto"
    assert rendered["other"]["ipm"] == "automaticai/ipm-auto"
    code, back = run(env, "use", "auto", "--desk", "demo-pm", "--apply")
    assert code == 0, back
    assert yaml.safe_load((desk / "config.delta.yaml").read_text()) == {"tts": {"provider": "vox"}}


def test_unknown_target_is_refused(tmp_path):
    _home, _desk, _log, env = fleet(tmp_path)
    code, report = run(env, "use", "nope")
    assert code == 1 and "not a compiled strategy" in report["error"]
