import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import YAML from "yaml";
import { canonicalPolicy, policySection, START, END } from "../scripts/lib/handback-policy.mjs";

const root = resolve(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "flume-reviewed-delivery-"));
const cache = join(root, "node_modules/.cache", `reviewed-delivery-${process.pid}`);
const policy = canonicalPolicy(root);
const heading = "### Reviewed delivery: finish through the accountable owner";
const flat = text => text.replace(/\s+/gu, " ");
const scenarios = [
  ["accountable integration, not new authority", /promptly route the immutable candidate and evidence to its accountable integration owner under standing authority/, /unresolved ownership is a blocker/, /ticket acceptance is not merge approval/, /grants no new implementation, review, merge, publication or lifecycle authority/],
  ["scope-valid independent evidence", /required checks and independent adversarial review/, /scope is unchanged and valid for the candidate\/target/, /change invalidates affected evidence only/, /focused checks and independent review needed for that changed scope/, /Do not recycle an approval across changed content/],
  ["unpublished executable prerequisite", /source\/schema revision, command, validation\/result\/exit semantics and real execution receipt/, /33GOD-151 \(Krebs\) and PX-41 \(Pilot\) owners before binding/, /including legacy paths/, /unpublished, unavailable or unbound interface leaves executable binding and enforcement incomplete/, /do not fabricate a checker, command, schema or receipt/, /text is not installed enforcement/],
  ["fresh qualified configured target", /qualified remote repository and full target ref/, /`origin`, `origin\/HEAD`, a tracking ref or local `main` does not select authority/, /operation-bound successful remote read\/fetch evidence with source, observation time and target OID/, /integration proof bound to that OID/, /Missing, failed, stale, ambiguous or conflicting evidence stays unknown/],
  ["squash and cherry-pick content/provenance", /not ancestry alone/, /owner-supported proof/, /squash or cherry-pick may land without candidate ancestry/, /retain the original immutable candidate and its evidence-bound mapping/, /Neither absent ancestry alone nor an identical tree or patch alone settles delivery/, /Rewrites retain explicit candidate lineage/],
  ["candidate-preserving bounded recovery", /Failed checks, conflicts, target drift and rejected pushes preserve the candidate and evidence/, /concrete failure, owner and next bounded action/, /revalidate the remote target before destructive cleanup/, /Krebs' existing deduplicated recovery\/ownership path/, /not another implementer, repeated sign-off, a duplicate job or a private retry clock/],
  ["unknown protections never permit cleanup", /Missing worker\/hold evidence is unknown, never idle/, /Done\/Cancelled status does not authorize deleting unique, dirty, untracked or unpublished work/, /including FLUME-112, stays local/],
  ["delivery stages require separate native receipts", /`implemented`, `integrated`, `deployed` and `store-published` are distinct claims, each requiring its own native receipts/, /implementation\/check results, fresh verified remote integration proof, actual deployment\/readback receipts, and the store's confirmed publication receipt, respectively/, /Integration proves neither deployment nor store publication/, /Report missing evidence as unverified, not as a later stage/, /grant no deployment or publishing authority and never relax publication restrictions/],
  ["rollout is separate evidence", /not proof of runtime enforcement or employee installation/, /PJAN-242's authoritative target inventory/, /native per-target preview\/apply/, /read back the instructions actually loaded/, /unchanged second preview\/no-op and preserve unrelated bytes/, /Never override an authored persona, hand-edit a deployed SOUL, widen permissions, hire staff, add clocks or restart services/, /missing\/refused targets and remaining prerequisites/],
  ["a local-only hold is never self-issued", /Such an instruction comes from Jarad or from whoever owns or assigned the ticket/, /a "local-only" note you wrote yourself is not an instruction and never keeps reviewed work off the default branch/, /A hold somebody else set stands until they or Jarad lift it/, /Close a ticket that has commits with `px close` and name the commits, never with a bare state change/],
  ["existing restrictive handback survives", /Explicit local-only, no-publication and no-commit instructions remain binding/, /no-publication means no push, upload, PR or deployment/, /NEVER authorizes stashing, resetting, checking out, committing or discarding another agent's changes/, /never widen authority or start a new clock/],
];
let checks = 0;
const check = (name, fn) => { fn(); checks++; console.log(`PASS ${name}`); };
const assertScenarios = section => {
  for (const [scenario, ...clauses] of scenarios) for (const clause of clauses) assert.match(flat(section), clause, scenario);
};
const assertContract = text => {
  const section = policySection(text);
  assert.equal(section, policy);
  assert.equal(section.split(heading).length - 1, 1);
  assertScenarios(section);
};
try {
  mkdirSync(cache, { recursive: true });
  const entry = join(work, "entry.ts"), bundle = join(cache, "consumer.mjs");
  writeFileSync(entry, `export { composeSoul, RetiredRoleError } from ${JSON.stringify(join(root, "packages/flume-hr/src/parity/rules.ts"))};\nexport { specialistPolicyRequest, specialistSchedulingRequest } from ${JSON.stringify(join(root, "packages/flume-hr/src/workforce/scheduling.ts"))};\n`);
  buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", packages: "external", outfile: bundle, logLevel: "silent", nodePaths: [join(root, "node_modules")] });
  const { composeSoul, RetiredRoleError, specialistPolicyRequest, specialistSchedulingRequest } = await import(pathToFileURL(bundle).href);
  const declarations = readdirSync(join(root, "roles")).filter(name => name.endsWith(".md") && !name.startsWith("_") && name !== "README.md").map(name => ({ role: name.slice(0, -3), front: YAML.parse(readFileSync(join(root, "roles", name), "utf8").split(/^---$/mu)[1]) }));
  const active = declarations.filter(({ front }) => front.retired == null).map(({ role }) => role);
  const retired = declarations.filter(({ front }) => front.retired != null).map(({ role }) => role);
  const identity = (role, named = false) => ({ agentId: `fixture-${role}`, role, repo: "fixture", displayName: "Fixture", profileName: `fixture-${role}`, purpose: "Keep this purpose", botHandle: "", soulTone: "direct", ...(named ? { named: { name: "alice", writeBank: "agent-alice", recallBanks: ["agent-alice"] } } : {}) });
  const outputs = new Map();
  check("every active role and future fallback inherits the exact shared contract, named and unnamed", () => {
    assert.ok(active.includes("pm") && active.includes("dev") && active.includes("review") && active.includes("director"));
    for (const role of [...active, "future-role"]) for (const named of [false, true]) {
      const id = identity(role, named), text = composeSoul(root, id).text;
      assertContract(text);
      assert.equal(composeSoul(root, id, text).text, text);
      assert.equal(text.split(START).length - 1, 1);
      assert.equal(text.split(END).length - 1, 1);
      assert.doesNotMatch(text, /\{\{|\}\}/);
      assert.match(text, /Keep this purpose/);
      outputs.set(`${role}-${named}`, text);
    }
    assert.ok(retired.length);
    for (const role of retired) for (const named of [false, true]) assert.throws(() => composeSoul(root, identity(role, named)), RetiredRoleError);
    console.log(`coverage: ${active.sort().join(",")} + fallback; ${outputs.size} composed outputs; ${retired.length * 2} retired refusals`);
  });
  check("historical generated roles recompose to current guidance without changing identity or tone", () => {
    const historicalRoot = join(work, "historical");
    cpSync(join(root, "roles"), join(historicalRoot, "roles"), { recursive: true });
    const base = readFileSync(join(historicalRoot, "roles/_base.md"), "utf8");
    writeFileSync(join(historicalRoot, "roles/_base.md"), base.replace(`${policy}\n`, `${policy.slice(0, policy.indexOf(heading)).trimEnd()}\n${END}\n`));
    for (const role of [...active, "future-role"]) for (const named of [false, true]) {
      const id = identity(role, named), historical = composeSoul(historicalRoot, id).text;
      assert.equal(historical.includes(heading), false);
      const upgraded = composeSoul(root, id, historical).text;
      assert.equal(upgraded, outputs.get(`${role}-${named}`));
      assertContract(upgraded);
    }
  });
  check("portable full requests inherit policy without mutating persona; narrow scheduling refresh stays narrow", () => {
    const definition = { schema_version: 1, id: "alice", display_name: "Alice", role: "specialist", charter: { purpose: "Keep purpose", directives: ["Keep directive"], tone: "candid" }, memory: { write_bank: "agent-alice" } };
    const before = structuredClone(definition), request = specialistPolicyRequest(definition, root);
    assertContract(request.charter.purpose);
    assert.deepEqual(definition, before);
    assert.equal(request.charter.tone, before.charter.tone);
    assert.deepEqual(request.charter.directives, before.charter.directives);
    assert.equal(specialistSchedulingRequest(definition, root).charter.purpose.includes(START), false);
    for (const marker of [START, END]) for (const field of ["purpose", "directives", "tone"]) {
      const charter = { ...definition.charter, [field]: field === "directives" ? [marker] : marker };
      assert.throws(() => specialistPolicyRequest({ ...definition, charter }, root), /must not author/);
    }
  });
  check("PJAN-21/23: a PM ends every close with one improvement pass that files its own ticket", () => {
    const title = "## After every close: one improvement pass";
    const verify = text => {
      assert.equal(text.split(title).length - 1, 1);
      const section = flat(text.slice(text.indexOf(title), text.indexOf("## Launch mode")));
      for (const requirement of [
        /once `px close` succeeds, make one short pass over that ticket's own record/,
        /1\. What hurt\?.*2\. What one change would have prevented it\?.*3\. Where does it belong: this repo, or something shared/,
        /\*\*Nothing hurt:\*\* stop\. Write nothing/,
        /file the change yourself, never ask the operator to file it/,
        /`px task create "<the change>" --idempotency-key improve:<closed ref> -d /,
        /\*\*Filing fails, or you may not write to that board:\*\* say exactly that in one comment on the closed ticket, with the proposed change and its owner/,
        /Never say a ticket was filed without its ref/,
        /never paste logs, credentials, personal details or private paths/,
        /never delays or reopens the close, starts the improvement, or adds a clock/,
      ]) assert.match(section, requirement);
    };
    for (const named of [false, true]) verify(outputs.get(`pm-${named}`));
    for (const role of active.filter(name => name !== "pm")) assert.equal(outputs.get(`${role}-false`).includes(title), false, `${role} closes no tickets`);
    assert.throws(() => verify(outputs.get("pm-false").replace("never ask the operator to file it", "ask the operator to file it")), assert.AssertionError);
  });
  check("PM proportionate verification parses and composes without waiving evidence or authority", () => {
    const front = YAML.parse(readFileSync(join(root, "roles/pm.md"), "utf8").split(/^---$/mu)[1]);
    const directive = front.prime_directives.find(line => line.includes("**Proportionate verification, honest handback**"));
    assert.ok(directive);
    const verify = text => {
      for (const requirement of [
        /permission to proceed is not evidence of success/,
        /already-authorized, cheaply reversible work, use bounded relevant checks and reuse unchanged valid evidence/,
        /do not invent infrastructure or repeat unchanged review/,
        /unavailable optional tool or imperfect evidence does not block independent work/,
        /report the unchecked gap and concrete follow-up, never claim that review passed/,
        /cursor-free capture and a provisional local edit can proceed without optional gateway motion review; retain the original evidence and public-release limits/,
        /Required checks and independent adversarial review still apply to their scope/,
        /independently substantiate handback claims, report what passed, failed or was not run/,
        /never call a failed or unrunnable check a pass/,
        /Missing acceptance or delivery evidence means no close/,
        /Return unmet implementation criteria for repair; preserve reviewed candidates for integration-only recovery/,
        /actual tool or access refusals, explicit owner or human holds, irreversible reserved effects, or demonstrated failures making it unsafe or impossible; continue independent work/,
        /Preserve project contracts and existing authority; never bypass a refusal or hold/,
      ]) assert.match(text, requirement);
      assert.doesNotMatch(text, /A named check that fails, or that you cannot run, is a `px release`/);
    };
    verify(directive);
    verify(outputs.get("pm-false"));
    verify(outputs.get("pm-true"));
    assert.throws(() => verify(directive.replace("never claim that review passed", "claim that review passed")), assert.AssertionError);
    assert.throws(() => verify(directive.replace("independent adversarial review", "optional review")), assert.AssertionError);
  });
  check("PM no-code/no-merge and contributor/reviewer/director authority remain intact", () => {
    const pm = outputs.get("pm-false"), dev = outputs.get("dev-false"), review = outputs.get("review-false"), director = outputs.get("director-false");
    assert.match(pm, /Never mutate code/);
    assert.match(pm, /You do not write application code\. You do not approve merges\./);
    assert.match(pm, /ticket review verdict, not merge approval/);
    assert.match(pm, /Only after delivery is verified, close/);
    assert.match(pm, /Integration-only failures preserve the reviewed candidate/);
    assert.match(flat(pm), /published build alone does not bypass that gate/);
    assert.match(flat(pm), /close only after shared reviewed-delivery verification/);
    assert.match(flat(pm), /Silence is approval, not a delivery receipt or merge approval/);
    assert.match(pm, /Only `plane` activates/);
    assert.match(pm, /never add or remove `agent:working`/);
    assert.doesNotMatch(pm, /origin\/main|git merge-base --is-ancestor|rebase onto `origin|push to `main`/);
    assert.match(dev, /You do not merge/);
    assert.match(review, /You hold the merge gate for non-trivial changes/);
    assert.match(review, /you do not fix what you are reviewing/);
    assert.match(director, /Never edit submodule \(child-repo\) code/);
    assert.equal(declarations.find(({ role }) => role === "director").front.behavior.may_merge, false);
    assert.equal(declarations.find(({ role }) => role === "review").front.behavior.may_merge, true);
    assert.match(readFileSync(join(root, "roles/_base.md"), "utf8"), /This does not change who may implement, review, approve or integrate/);
  });
  check("real runner preserves reviewed-delivery scratch and fences without executing legacy suites", () => {
    const callerScratch = join(work, "runner-scratch");
    mkdirSync(callerScratch);
    const scripts = ["tests/reviewed-delivery-policy-regressions.mjs", "tests/handback-policy-regressions.mjs", "tests/usage-spec.test.mjs", "tests/hub-commands.integration.test.mjs"];
    const probe = `
      import assert from "node:assert/strict";
      import childProcess from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      const scripts = ${JSON.stringify(scripts)};
      childProcess.spawnSync = (command, args, options) => {
        assert.equal(command, process.execPath);
        assert.equal(args.length, 1);
        const script = args[0];
        assert.ok(scripts.includes(script), "unexpected runner child: " + script);
        const expectedScratch = script === "tests/handback-policy-regressions.mjs" ? "/tmp" : process.env.TMPDIR;
        assert.equal(options.env.TMPDIR, expectedScratch, script);
        for (const key of ["PLANE_API_KEY", "PLANE_DEFAULT_API_KEY", "PLANE_33GOD_API_KEY", "PLANE_AUTOMATICAI_API_KEY", "PLANE_INTELLIFORIA_API_KEY", "PLANE_LASERTOAST_API_KEY", "TRELLO_KEY", "TRELLO_API_KEY", "TRELLO_TOKEN"]) assert.equal(options.env[key], "", key);
        assert.equal(options.env.PYTHONDONTWRITEBYTECODE, "1");
        assert.equal(options.env.FLUME_HOST_OVERLAY, "none");
        assert.equal(options.env.FLUME_CANDYBAR_API_URL, "http://127.0.0.1:9");
        assert.equal(options.env.FLUME_CANDYBAR_BIN, "false");
        assert.ok(options.env.HERMES_FLEET_ENV.endsWith("/scripts/no-such-fleet.env"));
        assert.ok(options.env.FLUME_GATEWAY_TOKENS_BIN.endsWith("/scripts/no-such-gateway-tokens.py"));
        console.log("RUNNER_ENV_PROBE " + JSON.stringify({ script, caller: process.env.TMPDIR, child: options.env.TMPDIR, executed: false }));
        return { status: 0, stdout: "", stderr: "" };
      };
      syncBuiltinESMExports();
      process.argv = [process.execPath, ${JSON.stringify(join(root, "scripts/run-tests.mjs"))}, "--no-typecheck", "--no-build", ...scripts];
      await import(${JSON.stringify(pathToFileURL(join(root, "scripts/run-tests.mjs")).href)});
    `;
    const run = spawnSync(process.execPath, ["--input-type=module", "--eval", probe], {
      cwd: root, encoding: "utf8", timeout: 30_000,
      env: { ...process.env, TMPDIR: callerScratch, PLANE_API_KEY: "fixture-must-be-blanked", TRELLO_TOKEN: "fixture-must-be-blanked" },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const receipts = [...run.stdout.matchAll(/RUNNER_ENV_PROBE (\{[^\n]+\})/gu)].map(match => JSON.parse(match[1]));
    assert.deepEqual(receipts.map(receipt => receipt.script).sort(), [...scripts].sort());
    assert.ok(receipts.every(receipt => receipt.executed === false && receipt.caller === callerScratch));
    assert.equal(receipts.find(receipt => receipt.script === scripts[0]).child, callerScratch);
    console.log("runner proof: reviewed-delivery/native scratch retained; legacy /tmp unchanged; credential fences retained; all suite spawns intercepted, no /tmp fixture writes");
  });
  check("contract guard rejects removed requirements and duplicate policy rather than blessing stale output", () => {
    for (const phrase of ["including legacy", "operation-bound", "squash or cherry-pick", "FLUME-112", "PJAN-242", "`implemented`", "`integrated`", "`deployed`", "`store-published`", "native receipts", "implementation/check results", "fresh verified remote integration proof", "deployment/readback receipts", "store's confirmed publication receipt", "Integration proves neither", "Report missing evidence as unverified", "no deployment or publishing authority", "never relax"]) {
      assert.ok(policy.includes(phrase));
      assert.throws(() => assertScenarios(policy.replace(phrase, "REMOVED")), assert.AssertionError);
    }
    assert.throws(() => assertContract(`${policy}\n${policy}`), /exactly one/);
  });
  console.log(`reviewed-delivery-policy: ${checks} groups passed; ${scenarios.length} instruction scenarios; source policy only, no executable gate or live rollout tested`);
} finally {
  rmSync(work, { recursive: true, force: true });
  rmSync(cache, { recursive: true, force: true });
}
