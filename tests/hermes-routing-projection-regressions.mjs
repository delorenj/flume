// FLUME-129: the routing half of the Hermes registry, and nothing else of it, for a reader in a container.
// Everything runs against a disposable registry and a made-up token; no live registry, credential or port is touched.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";
import YAML from "yaml";

const cli = resolve(import.meta.dirname, "../packages/flume-hr/dist/index.js");
const dir = mkdtempSync(join(tmpdir(), "flume-129-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const registry = join(dir, "agents-registry.yaml");
const sha = (value) => createHash("sha256").update(value).digest("hex");
const on = (id, extra = {}) => ({ enabled: true, gateway_scope: "fleet", target_agent_id: id, ...extra });

// Every private-looking value carries this word, so one search proves none of them left the registry.
const SECRET = "must-not-leave";
const BOARD = "11111111-1111-4111-8111-111111111111", SHARED = "22222222-2222-4222-8222-222222222222";
const fixture = () => ({
  schema_version: 1,
  gateways: { fleet: { unit: `${SECRET}.service` } },
  agents: {
    "shared-b-pm": { repo: "shared-b", profile_name: "shared-b-pm", bloodbank: on("shared-b-pm"), plane: { workspace: "acme", identifier: "SHR", project_id: SHARED, scope_label: ["Repo:B", "repo:b2"] } },
    "shared-a-pm": { repo: "shared-a", profile_name: "shared-a-pm", bloodbank: on("shared-a-pm"), plane: { workspace: "acme", identifier: "SHR", project_id: SHARED, scope_default: true } },
    "alpha-pm": {
      repo: "alpha", role: "pm", type: "pm", display_name: `${SECRET} name`, profile_name: `${SECRET}-profile`, project_path: `/home/${SECRET}/alpha`, role_dir: `/home/${SECRET}/alpha/agents`,
      bloodbank: on("alpha-pm", { enabled: undefined, note: SECRET }), telegram: { chat_id: SECRET }, slack: { channel: SECRET }, company_identity: { email: `${SECRET}@example.test` },
      plane: { workspace: "acme", identifier: "ALPHA", project_id: BOARD, board_id: "alpha-legacy", member_id: SECRET, key_ref: `op://${SECRET}/key` },
    },
    "unbound-pm": { repo: "unbound", profile_name: "unbound-pm", project_path: `/home/${SECRET}/unbound`, bloodbank: on("unbound-pm"), plane: { workspace: "acme", identifier: "UNB", project_id: "" } },
    "off-pm": { repo: "off", profile_name: "off-pm", bloodbank: on("off-pm", { enabled: false }) },
    "typo-pm": { repo: "typo", profile_name: "typo-pm", bloodbank: on("typo-pm", { enabled: "true" }) },
    "private-pm": { repo: "private", profile_name: "private-pm", bloodbank: on("private-pm", { gateway_scope: "own" }) },
    "renamed-pm": { repo: "renamed", profile_name: "renamed-pm", bloodbank: on("someone-else") },
    "bare-pm": { repo: "bare" },
    "no-profile-pm": { repo: "no-profile", bloodbank: on("no-profile-pm") },
    // A portable specialist has no repository and no board, so it routes nothing.
    "marge": { profile_name: "marge", desk_path: `/home/${SECRET}/marge`, bloodbank: on("marge") },
    // No repository, yet tickets find these two: one by its board, one by its name.
    "desk": { profile_name: "desk", desk_path: `/home/${SECRET}/desk`, bloodbank: on("desk"), plane: { project_id: "desk-board", identifier: 33, scope_label: "area/ui", scope_default: true } },
    "nameless-pm": { profile_name: "nameless-pm", bloodbank: on("nameless-pm") },
    // The gateway compares exactly, so a target or a profile that only looks right does not count.
    "padded-pm": { repo: "padded", profile_name: "padded-pm", bloodbank: on(" padded-pm ") },
    "numeric-pm": { repo: "numeric", profile_name: 123, bloodbank: on("numeric-pm") },
  },
});
const write = (value) => writeFileSync(registry, typeof value === "string" ? value : YAML.stringify(value));
const show = () => spawnSync(process.execPath, [cli, "routing", "show", "--registry", registry], { encoding: "utf8" });

test("the projection holds the routing claims and none of the registry's other fields", () => {
  write(fixture());
  const out = show();
  assert.equal(out.status, 0, out.stderr);
  assert.ok(!out.stdout.includes(SECRET), "a field outside the contract left the registry");
  assert.ok(!/\/home\/|op:\/\//u.test(out.stdout));
  const { agents, provenance, ...head } = JSON.parse(out.stdout);
  assert.deepEqual(head, {
    contract: "flume.hermes-routing.v1",
    precedence: { fleet_activation: "canonical", board_claims: "fallback", board_claims_yield_to: "pjangler-project-registry" },
  });
  assert.equal(provenance.source_sha256, sha(YAML.stringify(fixture())));
  assert.deepEqual([provenance.owner, provenance.source, provenance.source_schema_version], ["flume", "hermes-agents-registry", 1]);
  assert.ok(Math.abs(Date.parse(provenance.read_at) - Date.now()) < 60_000);
  assert.deepEqual(Object.fromEntries(agents.map((agent) => [agent.agent_id, [agent.repo, agent.fleet.eligible, agent.fleet.reason]])), {
    "alpha-pm": ["alpha", true, "eligible"], // no `enabled` key means enabled
    "bare-pm": ["bare", false, "no-profile"],
    "desk": [null, true, "eligible"],
    "nameless-pm": [null, true, "eligible"],
    "no-profile-pm": ["no-profile", false, "no-profile"],
    "numeric-pm": ["numeric", false, "no-profile"],
    "off-pm": ["off", false, "disabled"],
    "padded-pm": ["padded", false, "target-mismatch"],
    "private-pm": ["private", false, "not-fleet"],
    "renamed-pm": ["renamed", false, "target-mismatch"],
    "shared-a-pm": ["shared-a", true, "eligible"],
    "shared-b-pm": ["shared-b", true, "eligible"],
    "typo-pm": ["typo", false, "invalid-activation"],
    "unbound-pm": ["unbound", true, "eligible"],
  });
  const board = (id) => agents.find((agent) => agent.agent_id === id).board;
  assert.deepEqual(board("alpha-pm"), { ids: [BOARD, "alpha-legacy"], workspace: "acme", identifier: "ALPHA", scope_labels: [], scope_default: false });
  assert.equal(board("bare-pm"), null);
  // No board yet, but the name route still needs the workspace to ask the right Plane.
  assert.deepEqual(board("unbound-pm"), { ids: [], workspace: "acme", identifier: "UNB", scope_labels: [], scope_default: false });
  assert.deepEqual(board("desk"), { ids: ["desk-board"], identifier: "33", scope_labels: ["area/ui"], scope_default: true });
  // Two rows claim one board: both claims come through, with what a reader needs to choose between them.
  assert.deepEqual(board("shared-a-pm"), { ids: [SHARED], workspace: "acme", identifier: "SHR", scope_labels: [], scope_default: true });
  assert.deepEqual(board("shared-b-pm"), { ids: [SHARED], workspace: "acme", identifier: "SHR", scope_labels: ["repo:b", "repo:b2"], scope_default: false });
});

const broken = {
  "not YAML": [`agents: [${SECRET}`, "registry-malformed"],
  "a duplicated row": [`schema_version: 1\nagents:\n  a-pm: {repo: a}\n  a-pm: {repo: ${SECRET}}\n`, "registry-malformed"],
  "an empty file": ["", "registry-malformed"],
  "another schema version": [{ ...fixture(), schema_version: 2 }, "registry-malformed"],
  "no agents": [{ schema_version: 1 }, "registry-malformed"],
  "a list of agents": [{ schema_version: 1, agents: [{ repo: SECRET }] }, "registry-malformed"],
  "an agent id that is no slug": [{ schema_version: 1, agents: { [`${SECRET} PM`]: { repo: "a" } } }, "registry-malformed"],
  "a row that is no mapping": [{ schema_version: 1, agents: { "a-pm": SECRET } }, "registry-malformed"],
  "a repo that is no text": [{ schema_version: 1, agents: { "a-pm": { repo: [SECRET] } } }, "registry-malformed"],
  "a path where the repo belongs": [{ schema_version: 1, agents: { "a-pm": { repo: `/home/${SECRET}` } } }, "registry-malformed"],
  "a vault reference where the workspace belongs": [{ schema_version: 1, agents: { "a-pm": { repo: "a", plane: { project_id: BOARD, workspace: `op://${SECRET}/x` } } } }, "registry-malformed"],
  ...Object.fromEntries(Object.entries({
    "a vault reference as a scope label": { scope_label: `op://${SECRET}/x` },
    "a vault reference inside a scope label": { scope_label: ["repo:a", `key op://${SECRET}/x`] },
    "a path inside a scope label": { scope_label: `see /home/${SECRET}` },
    "a home path inside a scope label": { scope_label: `dir=~/${SECRET}` },
    "a scope label that is no text": { scope_label: [7] },
    "a default that is no boolean": { scope_default: SECRET },
    "a board id that is no text": { board_id: [SECRET] },
  }).map(([what, plane]) => [what, [{ schema_version: 1, agents: { "a-pm": { repo: "a", plane: { project_id: BOARD, ...plane } } } }, "registry-malformed"]])),
  "a plane block that is no mapping": [{ schema_version: 1, agents: { "a-pm": { repo: "a", plane: [SECRET] } } }, "registry-malformed"],
};

test("a registry it cannot read whole gives no projection, and the refusal repeats none of it", () => {
  for (const [what, [value]] of Object.entries(broken)) {
    write(value);
    const out = show();
    assert.equal(out.status, 1, what);
    assert.equal(out.stdout, "", what);
    assert.ok(out.stderr.trim() && !out.stderr.includes(SECRET), `${what}: ${out.stderr}`);
  }
  unlinkSync(registry);
  const gone = show();
  assert.equal(gone.status, 1);
  assert.match(gone.stderr, /cannot be read \(ENOENT\)/u);
  assert.ok(!gone.stderr.includes(dir), "the refusal names a host path");
});

const token = randomBytes(32).toString("hex"), next = randomBytes(32).toString("hex"), short = "x".repeat(31);
async function serve(digests, run) {
  const child = spawn(process.execPath, [cli, "routing", "serve", "--registry", registry, "--port", "0"], { env: { ...process.env, FLUME_ROUTING_TOKEN_SHA256: digests }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "", out = "";
  child.stderr.on("data", (chunk) => { log += chunk; });
  try {
    await new Promise((done, fail) => {
      child.stdout.on("data", (chunk) => { out += chunk; if (out.includes("\n")) done(); });
      child.once("exit", (code) => fail(new Error(`the service left with ${code}: ${log}`)));
    });
    const { url } = JSON.parse(out);
    await run(url, () => log, child);
  } finally { child.kill("SIGKILL"); }
}
const get = async (url, bearer, init = {}) => {
  const response = await fetch(url, { ...init, headers: bearer === undefined ? {} : { authorization: bearer } });
  return { status: response.status, body: await response.json(), headers: response.headers };
};

test("only a caller with the token reads it, and a caller without one learns nothing else", async () => {
  write(fixture());
  await serve([sha(token), sha(next)].join(","), async (url, log) => {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/v1\/hermes-routing$/u);
    for (const bearer of [`Bearer ${token}`, `bearer ${next}`]) {
      const ok = await get(url, bearer);
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get("cache-control"), "no-store");
      assert.equal(ok.body.agents.length, 14);
      assert.ok(!JSON.stringify(ok.body).includes(SECRET));
    }
    const denied = [undefined, "", "Bearer", "Bearer ", `Bearer ${"0".repeat(64)}`, `Bearer ${sha(token)}`, token, `Basic ${token}`, `Bearer ${token} `.repeat(2), `Bearer ${token}x`];
    for (const bearer of denied) {
      for (const [target, method] of [[url, "GET"], [new URL("/elsewhere", url), "GET"], [url, "POST"]]) {
        const no = await get(target, bearer, { method });
        assert.deepEqual([no.status, no.body, no.headers.get("www-authenticate")], [401, { ok: false, code: "unauthorized" }, "Bearer"], `${bearer?.slice(0, 7)} ${method}`);
      }
    }
    // The token in the address is not a credential, and never reaches the log.
    assert.equal((await get(`${url}?token=${token}`)).status, 401);
    assert.equal((await get(new URL("/v1/registry", url), `Bearer ${token}`)).status, 404);
    assert.equal((await get(url, `Bearer ${token}`, { method: "POST" })).status, 405);
    assert.equal(log(), "");
  });
  // A token too short to be a secret stays useless even when someone configured its digest.
  await serve(sha(short), async (url) => { assert.equal((await get(url, `Bearer ${short}`)).status, 401); });
});

test("a request target that is no address gets an answer, not a crash", async () => {
  write(fixture());
  await serve(sha(token), async (url) => {
    const { port } = new URL(url);
    const status = await new Promise((done, fail) => httpRequest({ host: "127.0.0.1", port, path: "//[", headers: { authorization: `Bearer ${token}` } }, (response) => { response.resume(); done(response.statusCode); }).on("error", fail).end());
    assert.equal(status, 404);
    assert.equal((await get(url, `Bearer ${token}`)).status, 200);
  });
});

test("a registry that breaks while it runs is refused, never answered from memory, and comes back by itself", async () => {
  write(fixture());
  await serve(sha(token), async (url, log) => {
    const ask = () => get(url, `Bearer ${token}`);
    const first = await ask();
    for (const [what, [value, code]] of Object.entries(broken)) {
      write(value);
      const down = await ask();
      assert.deepEqual([down.status, down.body], [503, { ok: false, code }], what);
    }
    unlinkSync(registry);
    assert.deepEqual((await ask()).body, { ok: false, code: "registry-unavailable" });
    assert.ok(!log().includes(SECRET) && !log().includes(dir) && !log().includes(token), log());
    assert.match(log(), /registry-malformed[\s\S]*registry-unavailable/u);
    const later = fixture();
    later.agents["alpha-pm"].bloodbank.enabled = false;
    write(later);
    const back = await ask();
    assert.equal(back.status, 200);
    assert.notEqual(back.body.provenance.source_sha256, first.body.provenance.source_sha256);
    assert.equal(back.body.agents.find((agent) => agent.agent_id === "alpha-pm").fleet.reason, "disabled");
  });
});

test("it does not start without a usable digest, and never repeats what it was given", () => {
  write(fixture());
  for (const [value, pattern] of [[undefined, /is not set/u], [" , ", /is not set/u], [token.slice(0, 40), /not a lowercase SHA-256/u], [[token, next, sha(token)].map(sha).join(","), /more than two/u], [`${sha(token)},${SECRET}`, /not a lowercase SHA-256/u]]) {
    const env = { ...process.env };
    delete env.FLUME_ROUTING_TOKEN_SHA256;
    if (value !== undefined) env.FLUME_ROUTING_TOKEN_SHA256 = value;
    const out = spawnSync(process.execPath, [cli, "routing", "serve", "--registry", registry, "--port", "0"], { env, encoding: "utf8", timeout: 20_000 });
    assert.equal(out.status, 1, String(pattern));
    assert.match(out.stderr, pattern);
    if (value?.trim().length > 3) assert.ok(!out.stderr.includes(value.split(",").at(-1)), "the refusal repeats the configured value");
  }
});

test("it stops when asked", async () => {
  write(fixture());
  await serve(sha(token), async (url, _log, child) => {
    await get(url, `Bearer ${token}`);
    const left = new Promise((done) => child.once("exit", done));
    child.kill("SIGTERM");
    assert.equal(await left, 0);
  });
});
