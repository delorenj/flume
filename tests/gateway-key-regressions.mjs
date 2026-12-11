// `flume gateway-key`: every Hermes desk on its own AutomaticAI gateway consumer.
//
// Runs the REAL built dist and the REAL engine (scripts/gateway-member-tokens.py) against a constructed fleet in /tmp,
// never the live ~/.hermes. The gateway-tokens tool, `op` and `hermes-gateway-restart` are tiny doubles that log argv.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import YAML from "yaml";

const ROOT = resolve(import.meta.dirname, "..");
const CLI = join(ROOT, "packages", "flume-hr", "dist", "index.js");
if (!existsSync(CLI)) {
  console.error("SKIP gateway-key-regressions: dist/ is not built (npm run build)");
  process.exit(0);
}

const ITEM = "op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki";
const SHARED = `${ITEM}/hermes`;
const work = mkdtempSync("/tmp/flume-gateway-key-");
let failures = 0;
let count = 0;
const check = (name, fn) => {
  count += 1;
  try { fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.error(`FAIL ${name}\n${error.stack}`); }
};

const bin = join(work, "bin");
mkdirSync(bin, { recursive: true });
const calls = join(work, "gateway-calls");
const restarts = join(work, "restart-calls");
const exe = (path, text) => { writeFileSync(path, text); chmodSync(path, 0o755); };
exe(join(bin, "gateway-tokens.py"), `#!/usr/bin/env python3
import os, sys
with open(${JSON.stringify(calls)}, "a") as f: f.write(" ".join(sys.argv[1:]) + "\\n")
name = sys.argv[2]
if name in os.environ.get("FAIL_CONSUMERS", "").split(","): sys.exit(1)
if sys.argv[1] == "rotate" and os.environ.get("ROTATE_THEN_FAIL"): sys.exit(1)
if sys.argv[1] == "rotate": print(f"{name}: token 9 saved; ${ITEM}/{name}")
else: print(f"{name}: existing token; ${ITEM}/{name}")
`);
exe(join(bin, "op"), "#!/usr/bin/env python3\nprint('SENTINEL_FROM_FAKE_VAULT_NOT_A_REAL_KEY_123456')\n");
exe(join(bin, "hermes-gateway-restart"), `#!/bin/sh\necho "$@" >> ${JSON.stringify(restarts)}\n`);

function fleet() {
  const home = join(work, `fleet-${count}`);
  rmSync(home, { recursive: true, force: true });
  mkdirSync(join(home, "profiles"), { recursive: true });
  writeFileSync(join(home, "config.yaml"), YAML.stringify({ secrets: { onepassword: { enabled: true, env: { AUTOMATICAI_GATEWAY_KEY: SHARED } } } }));
  const desk = (profile, delta) => {
    mkdirSync(join(home, "profiles", profile), { recursive: true });
    writeFileSync(join(home, "profiles", profile, "config.delta.yaml"), delta);
    const merged = YAML.parse(delta) ?? {};
    const env = merged.secrets?.onepassword?.env?.AUTOMATICAI_GATEWAY_KEY ?? SHARED;
    writeFileSync(join(home, "profiles", profile, "config.yaml"), YAML.stringify({ ...merged, secrets: { onepassword: { enabled: true, env: { AUTOMATICAI_GATEWAY_KEY: env } } } }));
  };
  desk("owned-pm", `secrets:\n  onepassword:\n    env:\n      AUTOMATICAI_GATEWAY_KEY: ${ITEM}/hermes-owned-pm\n`);
  desk("legacy-pm", "# operator comment\nmodel:\n  default: auto\n");
  writeFileSync(join(home, "agents-registry.yaml"), YAML.stringify({ agents: { "legacy-agent": { profile_name: "legacy-pm" } } }));
  return home;
}

function flume(home, args, extraEnv = {}) {
  rmSync(calls, { force: true });
  rmSync(restarts, { force: true });
  const run = spawnSync(process.execPath, [CLI, "gateway-key", ...args, "--json"], {
    encoding: "utf8", timeout: 120_000,
    env: {
      ...process.env, HOME: work, HERMES_FLEET_HOME: home, HERMES_AGENTS_REGISTRY: join(home, "agents-registry.yaml"),
      FLUME_GATEWAY_TOKENS_BIN: join(bin, "gateway-tokens.py"), FLUME_GATEWAY_RESTART_BIN: join(bin, "hermes-gateway-restart"),
      FLUME_HOST_OVERLAY: "none", PATH: `${bin}:${process.env.PATH}`, ...extraEnv,
    },
  });
  assert.ok(!`${run.stdout}${run.stderr}`.includes("SENTINEL_FROM_FAKE_VAULT"), "a key never reaches the output");
  let json;
  try { json = JSON.parse(run.stdout); } catch { throw new Error(`not JSON (exit ${run.status}): ${run.stdout}\n${run.stderr}`); }
  return { status: run.status, json };
}
const lines = (path) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean) : []);
const deltaRef = (home, profile) => YAML.parse(readFileSync(join(home, "profiles", profile, "config.delta.yaml"), "utf8"))?.secrets?.onepassword?.env?.AUTOMATICAI_GATEWAY_KEY;

check("status names the desk on the shared consumer and fails until every desk has its own", () => {
  const home = fleet();
  const { status, json } = flume(home, ["status"]);
  assert.equal(status, 1);
  const rows = Object.fromEntries(json.rows.map((row) => [row.profile, row]));
  assert.equal(rows["owned-pm"].state, "own");
  assert.equal(rows["legacy-pm"].state, "shared");
  assert.equal(rows["legacy-pm"].consumer, "hermes");
  assert.equal(rows["legacy-pm"].own, "hermes-legacy-pm");
  assert.deepEqual(json.counts, { own: 1, shared: 1, none: 0, unreadable: 0 });
  assert.equal(flume(home, ["status", "legacy-agent"]).json.rows[0].profile, "legacy-pm", "a registry id resolves to its profile");
});

check("create --shared previews without touching the gateway or the desk", () => {
  const home = fleet();
  const before = readFileSync(join(home, "profiles", "legacy-pm", "config.delta.yaml"), "utf8");
  const { status, json } = flume(home, ["create", "--shared"]);
  assert.equal(status, 0);
  assert.deepEqual(json.members.map((member) => [member.profile, member.token, member.delta]), [["legacy-pm", "planned", "planned-added"]]);
  assert.equal(lines(calls).length, 0);
  assert.equal(readFileSync(join(home, "profiles", "legacy-pm", "config.delta.yaml"), "utf8"), before);
});

check("create --shared --apply --restart gives the desk its own key and restarts the host gateway once", () => {
  const home = fleet();
  const { status, json } = flume(home, ["create", "--shared", "--apply", "--restart"]);
  assert.equal(status, 0, JSON.stringify(json));
  assert.equal(json.members[0].consumer, "hermes-legacy-pm");
  assert.equal(json.members[0].delta, "added");
  assert.equal(json.restart.state, "restarted");
  assert.equal(deltaRef(home, "legacy-pm"), `${ITEM}/hermes-legacy-pm`);
  assert.match(readFileSync(join(home, "profiles", "legacy-pm", "config.delta.yaml"), "utf8"), /# operator comment/u);
  assert.match(lines(calls)[0], /^mint hermes-legacy-pm --preset owner-no-anthropic --group aai-personal/u);
  assert.equal(lines(restarts).length, 1);
  assert.match(lines(restarts)[0], /^--reason flume gateway-key create legacy-pm$/u);
  const after = flume(home, ["status"]);
  assert.equal(after.status, 0);
  assert.deepEqual(after.json.counts, { own: 2, shared: 0, none: 0, unreadable: 0 });
  const again = flume(home, ["create", "--shared", "--apply", "--restart"]);
  assert.equal(again.json.members.length, 0, "nothing left to move");
  assert.equal(lines(restarts).length, 0);
});

check("create without --restart leaves the running gateway alone and says how to pick the key up", () => {
  const home = fleet();
  const { json } = flume(home, ["create", "legacy-agent", "--apply"]);
  assert.equal(json.ok, true);
  assert.equal(json.restart.state, "not-requested");
  assert.match(json.restart.command, /^hermes-gateway-restart --reason/u);
  assert.equal(lines(restarts).length, 0);
});

check("rotate rotates the desk's own consumer and restarts; --no-restart does not; the shared consumer never rotates", () => {
  const home = fleet();
  const preview = flume(home, ["rotate", "owned-pm"]);
  assert.equal(preview.json.members[0].token, "planned");
  assert.equal(lines(calls).length, 0);
  const { status, json } = flume(home, ["rotate", "owned-pm", "--apply"]);
  assert.equal(status, 0, JSON.stringify(json));
  assert.equal(json.members[0].token, "rotated");
  assert.equal(lines(calls)[0], "rotate hermes-owned-pm --group aai-personal --days -1");
  assert.equal(json.restart.state, "restarted");
  assert.equal(lines(restarts).length, 1);
  const quiet = flume(home, ["rotate", "owned-pm", "--apply", "--no-restart"]);
  assert.equal(quiet.json.restart.state, "not-requested");
  assert.equal(lines(restarts).length, 0);
  const shared = flume(home, ["rotate", "legacy-pm", "--apply"]);
  assert.equal(shared.status, 1);
  assert.equal(shared.json.members[0].error, "no-own-consumer");
  assert.equal(lines(calls).length, 0);
  assert.equal(lines(restarts).length, 0, "a failed rotate restarts nothing");
});

check("set maps an existing consumer without minting, and refuses the shared one", () => {
  const home = fleet();
  const { status, json } = flume(home, ["set", "owned-pm", "--consumer", "hermes-other-desk", "--apply"]);
  assert.equal(status, 0, JSON.stringify(json));
  assert.equal(json.members[0].delta, "replaced");
  assert.equal(deltaRef(home, "owned-pm"), `${ITEM}/hermes-other-desk`);
  assert.equal(lines(calls).length, 0);
  const shared = flume(home, ["set", "owned-pm", "--consumer", "hermes", "--apply"]);
  assert.equal(shared.status, 1);
  assert.equal(shared.json.members[0].error, "shared-consumer");
});

check("a create batch that fails part-way keeps the desks it moved but withholds the restart", () => {
  const home = fleet();
  mkdirSync(join(home, "profiles", "second-pm"));
  writeFileSync(join(home, "profiles", "second-pm", "config.delta.yaml"), "model:\n  default: auto\n");
  writeFileSync(join(home, "profiles", "second-pm", "config.yaml"), YAML.stringify({ secrets: { onepassword: { env: { AUTOMATICAI_GATEWAY_KEY: SHARED } } } }));
  const { status, json } = flume(home, ["create", "--shared", "--apply", "--restart"], { FAIL_CONSUMERS: "hermes-second-pm" });
  assert.equal(status, 1);
  const byDesk = Object.fromEntries(json.members.map((member) => [member.profile, member]));
  assert.equal(byDesk["legacy-pm"].ok, true, "the desk before the failure is kept");
  assert.equal(byDesk["second-pm"].error, "gateway-mint-or-confirm-failed");
  assert.equal(json.restart.state, "withheld");
  assert.equal(lines(restarts).length, 0);
});

check("a rotate whose authority failed after it ran still restarts the host gateway", () => {
  const home = fleet();
  const { status, json } = flume(home, ["rotate", "owned-pm", "--apply"], { ROTATE_THEN_FAIL: "1" });
  assert.equal(status, 1);
  assert.equal(json.members[0].rotation_invoked, true);
  assert.equal(json.restart.state, "restarted");
  assert.equal(lines(restarts).length, 1);
});

check("an unknown desk is refused before the engine runs", () => {
  const home = fleet();
  const { status, json } = flume(home, ["create", "nobody", "--apply"]);
  assert.equal(status, 1);
  assert.match(json.error, /no Hermes desk named nobody/u);
  assert.equal(lines(calls).length, 0);
});

rmSync(work, { recursive: true, force: true });
console.log(`${count - failures}/${count} gateway-key checks passed`);
process.exit(failures ? 1 : 0);
