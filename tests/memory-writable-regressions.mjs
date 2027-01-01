// hermes.memory-writable (FLUME-134): an agent can save to its own memory.
//
// Hermes refuses every add and rewrite once MEMORY.md or USER.md is over its
// character limit, or holds one entry longer than it. The runtime scaffold
// shipped both files that way, so most of the fleet was hired unable to save
// anything, and only the agents' own transcripts said so.
//
// Every case drives the real built CLI against a scratch fleet home.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const cli = join(root, "packages", "flume-hr", "dist", "index.js");
const template = join(root, "templates", "hermes-agent");
const RULE = "hermes.memory-writable";
const MINE = "The release branch is cut on Thursdays.";
const roots = [];
after(() => roots.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const retired = JSON.parse(readFileSync(join(template, "scripts", "data", "retired-memory-scaffold.json"), "utf8"));
// The biggest files the old scaffold could have left: every paragraph it ever shipped, as one entry.
const NAMES = { display_name: "Demo PM", agent_id: "demo-pm", role: "pm", repo: "demo" };
const oldScaffold = (file) => retired[file].join("\n\n").replace(/\{\{\s*(\w+)\s*\}\}/gu, (_, key) => NAMES[key] ?? assert.fail(`unknown placeholder ${key}`));

function desk({ memory, user, roles = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-writable-"));
  roots.push(home);
  const repo = join(home, "repo");
  const fleet = join(home, ".hermes");
  const role = join(repo, "agents", "hermes", "pm");
  const memories = join(role, "runtime", "memories");
  const profile = join(fleet, "profiles", "demo-pm");
  for (const dir of [repo, memories, profile]) mkdirSync(dir, { recursive: true });
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: repo }).status, 0);
  if (roles) writeFileSync(join(role, "role.yaml"), "repo: demo\nrole: pm\nagent_id: demo-pm\nprofile: demo-pm\n");
  writeFileSync(join(fleet, "config.yaml"), "{}\n");
  symlinkSync(memories, join(profile, "memories"));
  if (memory !== undefined) writeFileSync(join(memories, "MEMORY.md"), memory);
  if (user !== undefined) writeFileSync(join(memories, "USER.md"), user);
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: join(home, "state"), HERMES_FLEET_HOME: fleet };
  const run = (...args) => {
    const r = spawnSync("node", [cli, ...args, "--json"], { cwd: repo, env, encoding: "utf8", timeout: 120000 });
    assert.ok(r.stdout, `no stdout from flume ${args.join(" ")}: ${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  return {
    home,
    memories,
    read: (file) => readFileSync(join(memories, file), "utf8"),
    audit: () => run("audit", "--rules", RULE).rules.find((rule) => rule.id === RULE),
    remediate: (...extra) => run("remediate", RULE, ...extra).results.find((item) => item.id === RULE),
  };
}

test("the scaffold a new agent gets today is writable", () => {
  const shipped = (file) => readFileSync(join(template, "runtime-scaffold", "memories", file), "utf8");
  const finding = desk({ memory: shipped("MEMORY.md"), user: shipped("USER.md") }).audit();
  assert.equal(finding.status, "pass", finding.details.join("\n"));
});

test("the old scaffold fails, and remediation keeps what the agent wrote", () => {
  const s = desk({ memory: `${oldScaffold("MEMORY.md")}\n§\n${MINE}`, user: oldScaffold("USER.md") });
  const before = s.read("MEMORY.md");
  const finding = s.audit();
  assert.equal(finding.status, "fail");
  assert.equal(finding.fixable, true);
  assert.deepEqual(finding.details.map((line) => line.split(":")[0]).sort(), ["demo-pm MEMORY.md", "demo-pm USER.md"]);

  const plan = s.remediate("--dry-run");
  assert.equal(plan.status, "skipped", JSON.stringify(plan));
  assert.equal(s.read("MEMORY.md"), before, "a dry run writes nothing");

  const done = s.remediate();
  assert.equal(done.status, "applied", JSON.stringify(done));
  assert.ok(s.read("MEMORY.md").split("\n§\n").includes(MINE), "the agent's own entry survives, on its own");
  assert.equal(s.audit().status, "pass");
  assert.equal(s.remediate().status, "noop", "and a second run has nothing to do");
  const kept = done.details.map((line) => /old text kept at (\S+)\)/u.exec(line)?.[1]);
  assert.ok(kept.every((path) => path && existsSync(path)), "each replaced file is kept");
  assert.ok(kept.some((path) => readFileSync(path, "utf8") === before), "byte for byte");
  assert.ok(!readdirSync(s.memories).some((name) => /bak|backup/u.test(name)), "and not beside the live one");
});

test("text only the agent could shorten is reported, never cut", () => {
  const own = "x".repeat(5000);
  const s = desk({ memory: own });
  const result = s.remediate();
  assert.equal(result.status, "blocked", JSON.stringify(result));
  assert.ok(result.details.some((line) => line.includes("ask that agent to shorten")));
  assert.equal(s.read("MEMORY.md"), own);
});

test("no memory yet is fine, and a repo without roles is skipped", () => {
  assert.equal(desk().audit().status, "pass");
  assert.equal(desk({ roles: false }).audit().status, "skip");
});

test("the rule is registered where its siblings are", () => {
  const contract = JSON.parse(readFileSync(join(root, "skills", "agent-fleet-operations", "references", "pm-deployment-contract.json"), "utf8"));
  assert.ok(contract.employee_rule_ids.includes(RULE), "pm-deployment-contract.json employee_rule_ids");
  assert.match(readFileSync(join(root, "packages", "flume-hr", "src", "org", "status.ts"), "utf8"), /"hermes\.memory-writable":\s*"profile"/u, "RULE_DOMAIN in src/org/status.ts");
  assert.match(readFileSync(join(root, "skills", "agent-fleet-operations", "SKILL.md"), "utf8"), /\| `hermes\.memory-writable` \| project \|/u, "the rules table");
});
