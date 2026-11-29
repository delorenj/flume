// FLUME-108: private HTTP origin, signed synthetic identities, no vault or provider transport.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { SignJWT, exportJWK, exportSPKI, generateKeyPair } from "jose";
import YAML from "yaml";

const root = resolve(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "flume108-"));
const home = join(work, "home"), registry = join(home, ".hermes/agents-registry.yaml"), state = join(work, "state");
const definition = join(home, ".agents/workforce/ada/agent.yaml");
for (const path of [dirname(registry), dirname(definition), join(work, "bin")]) mkdirSync(path, { recursive: true });
symlinkSync(join(root, "node_modules"), join(work, "node_modules"), "dir");
symlinkSync(join(root, "templates"), join(work, "templates"), "dir");
mkdirSync(join(work, "contracts"));
for (const name of ["handbook.yaml", "named-agent.schema.json"]) writeFileSync(join(work, "contracts", name), readFileSync(join(root, "contracts", name)));
writeFileSync(join(work, "package.json"), '{"type":"module"}');
// Any credential lookup is a test failure and leaves an inspectable sentinel.
writeFileSync(join(work, "bin/op"), `#!/bin/sh\nprintf forbidden >> '${join(work, "forbidden")}'\nexit 90\n`, { mode: 0o755 });
const env = { PATH: `${join(work, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, TMPDIR: work,
  HERMES_FLEET_HOME: join(home, ".hermes"), HERMES_AGENTS_REGISTRY: registry, HERMES_FLEET_REGISTRY_FILE: registry,
  FLUME_ACCESS_STATE: state, FLUME_IDENTITY_STATE: join(work, "identity"), FLUME_HOST_OVERLAY: "none" };
const keys = await generateKeyPair("RS256"), runKeys = await generateKeyPair("EdDSA", { extractable: true });
const otherKeys = await generateKeyPair("RS256");
const jwk = { ...await exportJWK(keys.publicKey), kid: "fixture", alg: "RS256" };
const edge = createServer((req, res) => {
  assert.equal(req.url, "/cdn-cgi/access/certs");
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ keys: [jwk] }));
});
await new Promise(done => edge.listen(0, "127.0.0.1", done));
const issuer = `http://127.0.0.1:${edge.address().port}`, audience = "fixture-audience", subject = randomUUID();
const identity = { version: 1, subject, handle: "ada", email: "ada@agents.delo.sh", status: "active", enrolled_at: "2026-11-29T00:00:00Z",
  bindings: { cloudflare_access: { instance: issuer, principal: "ada-client", credential_ref: "op://Fixture/ada/credential" } } };
const plain = { schema_version: 2, id: "ada", display_name: "Ada", role: "infra", charter: { purpose: "Synthetic employee" }, skills: { set: "fixture" }, memory: { write_bank: "agent-ada" }, company_identity: identity };
const expanded = { ...plain, department: "engineering", reports_to: "director", title: "Engineer" };
const save = value => writeFileSync(definition, typeof value === "string" ? value : YAML.stringify(value));
const cleanRegistry = () => writeFileSync(registry, "schema_version: 1\nagents: {}\n");
cleanRegistry(); save(plain);
const config = join(work, "access.yaml");
writeFileSync(config, YAML.stringify({ version: 1, url: issuer, listen: { host: "127.0.0.1", port: 0 }, cloudflare_access: { issuer, audience },
  launcher: { public_key: await exportSPKI(runKeys.publicKey), signing_key_ref: "op://Fixture/launcher/key" },
  grants: [{ subject, service: "fixture", resource: "repo:alpha", permissions: ["read"], max_lifetime_seconds: 60 }] }));
env.FLUME_ACCESS_CONFIG = config;
const run = await new SignJWT({ harness: "fixture" }).setProtectedHeader({ alg: "EdDSA" }).setIssuer("flume-launcher").setAudience("flume-access").setSubject(subject).setJti(randomUUID()).setIssuedAt().setExpirationTime("5m").sign(runKeys.privateKey);
const assertion = async (client = "ada-client", key = keys.privateKey, overrides = {}) => new SignJWT({ common_name: client }).setProtectedHeader({ alg: "RS256", kid: "fixture" }).setIssuer(overrides.issuer ?? issuer).setAudience(overrides.audience ?? audience).setIssuedAt().setExpirationTime(overrides.exp ?? "5m").sign(key);
const children = new Set(), outputs = [];
async function start(cli) {
  const child = spawn(process.execPath, [cli, "access", "serve", "--port", "0"], { cwd: work, env, stdio: ["ignore", "pipe", "pipe"] });
  children.add(child); const output = { stdout: "", stderr: "" }; outputs.push(output);
  child.stderr.on("data", b => output.stderr += b);
  const listening = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`startup timeout ${output.stderr}`)), 15000);
    child.once("exit", code => { clearTimeout(timer); fail(new Error(`startup exit ${code}: ${output.stderr}`)); });
    child.stdout.on("data", b => { output.stdout += b; const line = output.stdout.split("\n").find(l => l.includes('"listening"')); if (line) { clearTimeout(timer); done(JSON.parse(line)); } });
  });
  return { child, ...listening };
}
async function stop(facade) { const exited = new Promise(done => facade.child.once("exit", done)); facade.child.kill("SIGTERM"); await exited; children.delete(facade.child); }
async function send(facade, path, token, runToken = run, extra = {}) {
  const response = await fetch(`${facade.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { "cf-access-jwt-assertion": token } : {}), ...(runToken ? { "x-flume-run-assertion": runToken } : {}) },
    body: JSON.stringify(path.includes("mail") ? { operation: "list", ...extra } : { version: 1, request_id: randomUUID(), service: "fixture", resource: "repo:alpha", permissions: ["read"], ...extra }), signal: AbortSignal.timeout(10000) });
  return { status: response.status, body: await response.json() };
}
const paths = ["/v1/access/requests", "/v1/mail/authorize"];
function denied(result, status, code) { assert.equal(result.status, status, JSON.stringify(result)); assert.equal(result.body.code, code); for (const field of ["credential", "subject", "handle", "mailbox_prefix"]) assert.equal(result.body[field], undefined); }
let count = 0;
const pass = name => { count++; console.log(`PASS ${name}`); };
// Compile the historical schema and historical facade unchanged through their real dispatcher.
const HISTORICAL_READER = "5fe691595057de867ccae38d492720aa30d5f54a"; // parent of org-field expansion 5d8abb65
const historical = path => execFileSync("git", ["show", `${HISTORICAL_READER}:${path}`], { cwd: root, encoding: "utf8" });
const oldSchema = historical("contracts/named-agent.schema.json");
assert.equal(JSON.parse(oldSchema).additionalProperties, false);
for (const key of ["department", "reports_to", "title"]) assert.equal(JSON.parse(oldSchema).properties[key], undefined);
async function oldBundle(legacy) {
  const outfile = join(work, legacy ? "legacy.mjs" : "stale.mjs");
  await build({ stdin: { contents: `import { startAccessServer, loadAccessConfig } from ${JSON.stringify(join(root, "packages/flume-hr/src/workforce/access.ts"))}; const {server,url}=await startAccessServer(loadAccessConfig()); console.log(JSON.stringify({event:'listening',url})); process.on('SIGTERM',()=>server.close(()=>process.exit(0)));`, resolveDir: root, sourcefile: "fixture-entry.ts" },
    bundle: true, packages: "external", platform: "node", format: "esm", outfile,
    plugins: [{ name: "historical-closed-schema", setup(b) {
      b.onLoad({ filter: /contracts\/named-agent\.schema\.json$/ }, () => ({ contents: oldSchema, loader: "json" }));
      if (legacy) b.onLoad({ filter: /workforce\/access\.ts$/ }, args => ({ contents: historical("packages/flume-hr/src/workforce/access.ts"), loader: "ts", resolveDir: dirname(args.path) }));
    } }] });
  return outfile;
}
try {
  const token = await assertion();
  let facade = await start(await oldBundle(true));
  for (const path of paths) { const valid = await send(facade, path, token); assert.equal(valid.status, 200, JSON.stringify({ valid, outputs })); save(expanded); denied(await send(facade, path, token), 403, "unknown-client"); save(plain); }
  await stop(facade); pass("historical closed schema + historical HTTP dispatcher: plain success, org fields become unknown-client");

  facade = await start(await oldBundle(false)); save(expanded);
  for (const path of paths) { const r = await send(facade, path, token); denied(r, 503, "identity-definitions-unavailable"); assert.equal(r.body.runtime.build.source_sha256, null); }
  await stop(facade); pass("new dispatcher + historical closed schema: no identity recovered; sanitized unavailable, custom build unknown");

  // Exercise the supported build on private source copies, not a second allowlist implementation.
  const snapshot = JSON.parse(readFileSync(join(root, "packages/flume-hr/dist/build-inputs.json"), "utf8"));
  for (const name of ["scheduling-policy", "handback-policy", "bounded-policy", "read-audit-text"]) {
    assert.ok(snapshot.inputs.some(input => input.path === `scripts/lib/${name}.mjs`));
  }
  const buildRoot = join(work, "build-copy");
  for (const input of snapshot.inputs) {
    const target = join(buildRoot, input.path); mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(join(root, input.path)));
  }
  symlinkSync(join(root, "node_modules"), join(buildRoot, "node_modules"), "dir");
  const compile = (imports = []) => execFileSync(process.execPath, [...imports, join(buildRoot, "scripts/build-hr.mjs")], { cwd: buildRoot, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
  const copyCli = join(buildRoot, "packages/flume-hr/dist/index.js");
  const helper = join(buildRoot, "scripts/lib/scheduling-policy.mjs"), originalHelper = readFileSync(helper, "utf8");
  compile();
  facade = await start(copyCli);
  const controlRuntime = facade.runtime;
  assert.equal(controlRuntime.build.source_sha256, snapshot.source_sha256);
  for (const path of paths) assert.equal((await send(facade, path, token)).status, 200);
  await stop(facade);
  const marker = "FLUME108_CAPTURED_MJS_MUTATION";
  writeFileSync(helper, `${originalHelper}\nprocess.stderr.write(${JSON.stringify(`${marker}\n`)});\n`);
  compile(); facade = await start(copyCli);
  assert.notEqual(facade.runtime.build.source_sha256, controlRuntime.build.source_sha256);
  assert.deepEqual(facade.runtime.schemas, controlRuntime.schemas);
  for (const path of paths) {
    const result = await send(facade, path, token); assert.equal(result.status, 200);
    assert.deepEqual(result.body.runtime, facade.runtime);
  }
  await stop(facade);
  assert.ok(outputs.at(-1).stderr.includes(marker));
  pass("bundled .mjs mutation changes reported build identity and executes through both signed HTTP routes");

  // A new transitive module outside src must be discovered, not just existing .mjs names.
  const transitive = join(buildRoot, "scripts/lib/flume108-transitive.cjs"), transitiveMarker = "FLUME108_NEW_TRANSITIVE_CJS";
  writeFileSync(transitive, `process.stderr.write(${JSON.stringify(`${transitiveMarker}\n`)});\n`);
  writeFileSync(helper, `${originalHelper}\nimport './flume108-transitive.cjs';\n`);
  compile(); facade = await start(copyCli);
  assert.notEqual(facade.runtime.build.source_sha256, controlRuntime.build.source_sha256);
  assert.ok(JSON.parse(readFileSync(join(buildRoot, "packages/flume-hr/dist/build-inputs.json"), "utf8")).inputs.some(input => input.path === "scripts/lib/flume108-transitive.cjs"));
  for (const path of paths) assert.equal((await send(facade, path, token)).status, 200);
  await stop(facade); assert.ok(outputs.at(-1).stderr.includes(transitiveMarker));
  pass("new transitive local .cjs input is captured, fingerprinted and compiled without a maintained file list");

  // Same loaded source bytes, different local package metadata: tree-shaking semantics must be fingerprinted too.
  const effectSource = join(buildRoot, "scripts/lib/flume108-effect.mjs"), packageMetadata = join(buildRoot, "scripts/lib/package.json");
  const effectMarker = "FLUME108_LOCAL_SIDE_EFFECTS", variants = [];
  writeFileSync(effectSource, `process.stderr.write(${JSON.stringify(`${effectMarker}\n`)});\n`);
  writeFileSync(helper, `${originalHelper}\nimport './flume108-effect.mjs';\n`);
  for (const sideEffects of [true, false]) {
    writeFileSync(packageMetadata, JSON.stringify({ type: "module", sideEffects }));
    compile();
    const captured = JSON.parse(readFileSync(join(buildRoot, "packages/flume-hr/dist/build-inputs.json"), "utf8"));
    facade = await start(copyCli);
    assert.equal(captured.source_sha256, facade.runtime.build.source_sha256);
    for (const path of paths) {
      const result = await send(facade, path, token); assert.equal(result.status, 200);
      assert.deepEqual(result.body.runtime, facade.runtime);
    }
    variants.push({ captured, runtime: facade.runtime });
    await stop(facade); assert.equal(outputs.at(-1).stderr.includes(effectMarker), sideEffects);
  }
  assert.deepEqual(variants[0].captured.inputs, variants[1].captured.inputs);
  assert.notDeepEqual(variants[0].captured.resolutions, variants[1].captured.resolutions);
  assert.notEqual(variants[0].runtime.build.source_sha256, variants[1].runtime.build.source_sha256);
  assert.deepEqual(variants[0].runtime.schemas, variants[1].runtime.schemas);
  rmSync(packageMetadata);
  pass("same-source local sideEffects metadata changes executed behavior and loaded build fingerprint");

  // Replace the .mjs on disk immediately after capture. Replay must neither reopen it nor compile the replacement.
  writeFileSync(helper, originalHelper);
  const lateMarker = "FLUME108_UNCAPTURED_LATE_DISK_BYTES", preload = join(work, "replace-after-capture.mjs");
  writeFileSync(preload, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
const read = fs.readFileSync; let captured = false;
fs.readFileSync = function(path, ...args) {
  const bytes = read.call(this, path, ...args);
  if (path === ${JSON.stringify(helper)}) {
    if (captured) throw new Error('local input reread after capture');
    captured = true; fs.writeFileSync(path, ${JSON.stringify(`${originalHelper}\nprocess.stderr.write('${lateMarker}\\n');\n`)});
  }
  return bytes;
}; syncBuiltinESMExports();`);
  compile(["--import", preload]);
  assert.ok(readFileSync(helper, "utf8").includes(lateMarker));
  facade = await start(copyCli);
  assert.equal(facade.runtime.build.source_sha256, controlRuntime.build.source_sha256);
  for (const path of paths) assert.equal((await send(facade, path, token)).status, 200);
  await stop(facade); assert.ok(!outputs.at(-1).stderr.includes(lateMarker));
  pass("mid-build .mjs replacement cannot change captured build identity or executed bytes");

  const lastBundle = readFileSync(copyCli);
  writeFileSync(join(buildRoot, "scripts/lib/flume108-unsupported.txt"), "not a supported bundled loader");
  writeFileSync(helper, `${originalHelper}\nimport './flume108-unsupported.txt';\n`);
  assert.throws(() => compile(), error => error.status !== 0 && error.stderr.includes("Unsupported local bundled loader"));
  assert.deepEqual(readFileSync(copyCli), lastBundle);
  writeFileSync(helper, `${originalHelper}\nimport ${JSON.stringify(preload)};\n`);
  assert.throws(() => compile(), error => error.status !== 0 && error.stderr.includes("outside the local source boundary"));
  assert.deepEqual(readFileSync(copyCli), lastBundle);
  pass("unsupported loaders and out-of-repository bundled inputs fail before publishing output");

  // Replace the on-disk installed bundle and schema AFTER startup. The live process must report its own loaded inputs.
  const installed = join(work, "installed.mjs"); writeFileSync(installed, readFileSync(join(root, "packages/flume-hr/dist/index.js")));
  facade = await start(installed);
  assert.match(facade.runtime.build.source_sha256, /^[0-9a-f]{64}$/); assert.ok(Date.parse(facade.runtime.build.built_at));
  const schema = JSON.parse(readFileSync(join(root, "contracts/named-agent.schema.json"), "utf8"));
  assert.equal(snapshot.source_sha256, facade.runtime.build.source_sha256);
  assert.ok(snapshot.inputs.some(input => input.path === "scripts/lib/scheduling-policy.mjs"));
  const inputHash = createHash("sha256");
  for (const input of snapshot.inputs) {
    const bytes = readFileSync(join(root, input.path));
    assert.equal(input.sha256, createHash("sha256").update(bytes).digest("hex"));
    inputHash.update(input.path).update("\0").update(bytes).update("\0");
  }
  assert.equal(snapshot.version, 2);
  inputHash.update("resolutions\0").update(JSON.stringify(snapshot.resolutions)).update("\0");
  assert.equal(facade.runtime.build.source_sha256, inputHash.digest("hex"));
  assert.equal(facade.runtime.schemas.named_agent, createHash("sha256").update(JSON.stringify(schema)).digest("hex"));
  writeFileSync(installed, "throw new Error('replacement must not be read');\n");
  writeFileSync(join(work, "contracts/named-agent.schema.json"), oldSchema);
  for (const path of paths) { const r = await send(facade, path, token); assert.equal(r.status, 200); assert.equal(r.body.subject, subject); assert.deepEqual(r.body.runtime, facade.runtime); }
  pass("built CLI accepts expanded definitions; loaded build/schema stay fixed after disk replacement");

  const audit = () => existsSync(join(state, "audit.jsonl")) ? readFileSync(join(state, "audit.jsonl"), "utf8").trim().split("\n").map(JSON.parse) : [];
  const granted = () => audit().filter(row => ["granted", "authorized"].includes(row.outcome)).length;
  const before = granted();
  for (const path of paths) {
    denied(await send(facade, path, await assertion("stranger")), 403, "unknown-client");
    denied(await send(facade, path, undefined), 401, "missing-assertion");
    denied(await send(facade, path, await assertion("ada-client", otherKeys.privateKey)), 401, "invalid-assertion");
    denied(await send(facade, path, await assertion("ada-client", keys.privateKey, { audience: "foreign" })), 401, "invalid-assertion");
    denied(await send(facade, path, await assertion("ada-client", keys.privateKey, { issuer: "https://foreign.invalid" })), 401, "invalid-assertion");
    denied(await send(facade, path, await assertion("ada-client", keys.privateKey, { exp: 1 })), 401, "invalid-assertion");
    assert.equal((await send(facade, path, token, "invalid-run")).body.code, "invalid-run");
    denied(await send(facade, path, token, null), 401, "missing-run");
    assert.equal((await send(facade, path, token)).status, 200);
  }
  assert.equal(granted(), before + 2);
  pass("both routes retain unknown-client and signature/issuer/audience/expiry/run denials with valid controls");

  const failuresBefore = granted();
  for (const broken of [{ ...expanded, unexpected: "secret-marker-value" }, { ...expanded, company_identity: { ...identity, email: "wrong@agents.delo.sh" } }, "company_identity: [broken\nsecret-marker-value"]) {
    save(broken);
    for (const path of paths) {
      for (const t of [token, await assertion("stranger")]) { const r = await send(facade, path, t); denied(r, 503, "identity-definitions-unavailable"); assert.ok(!JSON.stringify(r).includes("secret-marker-value")); }
      denied(await send(facade, path, "invalid-assertion"), 401, "invalid-assertion");
    }
  }
  save(expanded);
  const second = join(home, ".agents/workforce/bob/agent.yaml"); mkdirSync(dirname(second), { recursive: true }); writeFileSync(second, "bad: [\n");
  for (const path of paths) denied(await send(facade, path, token), 503, "identity-definitions-unavailable");
  rmSync(second);
  const roleDir = join(work, "post"); mkdirSync(roleDir);
  writeFileSync(join(roleDir, "role.yaml"), YAML.stringify({ role: "pm", agent_id: "bob-pm", profile: "bob-pm", identity: { name: "Invalid Name" }, company_identity: identity }));
  writeFileSync(registry, YAML.stringify({ agents: { "bob-pm": { role_dir: roleDir, profile_name: "bob-pm" } } }));
  for (const path of paths) denied(await send(facade, path, token), 503, "identity-definitions-unavailable");
  writeFileSync(registry, "agents: [broken\n");
  for (const path of paths) denied(await send(facade, path, token), 503, "identity-definitions-unavailable");
  cleanRegistry();
  assert.equal(granted(), failuresBefore); pass("invalid definitions, hidden conflicts and unreadable census cannot authorize, expose identity or bypass authentication");

  writeFileSync(registry, YAML.stringify({ agents: { missing: { employment: "portable-specialist", definition_path: join(work, "absent.yaml"), company_identity: identity } } }));
  for (const path of paths) denied(await send(facade, path, token), 503, "identity-definitions-unavailable");
  writeFileSync(registry, YAML.stringify({ agents: { missing: { role_dir: join(work, "absent-role") } } }));
  for (const path of paths) assert.equal((await send(facade, path, token)).status, 200);
  cleanRegistry();
  writeFileSync(second, YAML.stringify({ ...expanded, id: "bob", memory: { write_bank: "agent-bob" }, company_identity: { ...identity, subject: randomUUID(), handle: "bob", email: "bob@agents.delo.sh" } }));
  for (const path of paths) denied(await send(facade, path, token), 403, "ambiguous-client");
  rmSync(second);
  for (const status of ["suspended", "retired"]) { save({ ...expanded, company_identity: { ...identity, status } }); for (const path of paths) assert.equal((await send(facade, path, token)).body.code, `employee-${status}`); }
  save(expanded);
  const approval = await send(facade, paths[0], token, run, { resource: "repo:not-approved" }); assert.equal(approval.body.status, "approval_required"); assert.equal(approval.body.credential, undefined);
  for (const path of paths) assert.equal((await send(facade, path, token)).status, 200);
  pass("missing-definition custody, duplicate binding, employment and scope controls retain fail-closed behavior and recovery");
  await stop(facade);
  assert.equal(existsSync(join(work, "forbidden")), false);
  const artifacts = outputs.map(o => o.stdout + o.stderr).join("\n") + audit().map(JSON.stringify).join("\n");
  for (const secret of [token, run, "secret-marker-value"]) assert.ok(!artifacts.includes(secret));
  pass("no vault execution or secret-bearing diagnostic/audit output");
  console.log(`${count} passed; 0 failed`);
} finally {
  const terminations = [...children].map(child => new Promise(done => { child.once("exit", done); child.kill("SIGKILL"); }));
  await Promise.all(terminations);
  await new Promise(done => edge.close(done)); rmSync(work, { recursive: true, force: true });
}
