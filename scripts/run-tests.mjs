#!/usr/bin/env node
// The flume test runner.
//
// It exists because `npm test` used to be one `a && b && c && ...` chain. A
// single red suite short-circuits the shell, so every suite listed after it
// never runs at all -- and a run that stops at the first failure cannot tell
// you whether you broke one thing or twelve. Every suite here is attempted on
// every run; the exit code and the closing summary are decided afterwards from
// the collected results.
//
// Typecheck is the one exception and runs first as a hard gate. `npm run build`
// bundles with esbuild --packages=external, which never typechecks, so a file
// that cannot compile still produces a clean dist. Suites exercise that dist,
// so running them against un-typechecked source reports fiction.
//
// Usage:
//   node scripts/run-tests.mjs                     # everything
//   node scripts/run-tests.mjs fleet-status pjan-48  # only suites matching a filter
//   node scripts/run-tests.mjs --list              # print the suite list and exit
//   node scripts/run-tests.mjs --no-typecheck      # skip the typecheck gate (debugging only)
//   node scripts/run-tests.mjs --no-build          # skip the rebuild (debugging only)

import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/** Wall-clock ceiling for one suite. A hang must not wedge the whole run. */
const SUITE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Suites whose failure is reported loudly but does not fail the run.
 *
 * Keyed by suite name, valued by the reason plus what a real fix requires.
 * This is for a failure that is genuinely environmental -- something this host
 * cannot satisfy -- never for a suite that is merely inconvenient. A quarantined
 * suite still executes on every run and still prints its full output on failure.
 * Empty is the correct steady state; anything in here is a debt with an owner.
 */
const QUARANTINED = new Map([
  // ["some-suite", "why it cannot pass here + what a fix requires"],
]);

/**
 * Every regression suite, in execution order.
 *
 * This list is the single source of truth. package.json's `test` script is a
 * one-line delegation to this file precisely so a new suite is added in one
 * place and can never be silently dropped from the chain.
 */
const SUITES = [
  "tests/engagement-regressions.mjs",
  "tests/org-chart-regressions.mjs",
  "tests/fleet-shared-bloodbank-regressions.mjs",
  "tests/hermes-profile-inheritance-regressions.mjs",
  "tests/runtime-singleton-targets-regressions.mjs",
  "tests/memory-writable-regressions.mjs",
  "tests/launch-token-report-regressions.mjs",
  "tests/pjan-48-regressions.mjs",
  "tests/fleet-contract-regressions.mjs",
  "tests/fleet-inventory-regressions.mjs",
  "tests/fleet-provenance-regressions.mjs",
  "tests/live-process-regressions.mjs",
  "tests/fleet-status-regressions.mjs",
  "tests/fleet-health-regressions.mjs",
  "tests/flume-14-routing-regressions.mjs",
  "tests/fleet-scaffold-regressions.mjs",
  "tests/pjan-103-generated-consumption.mjs",
  "tests/soul-project-bank-regressions.mjs",
  "tests/pm-launch-copy-gate.mjs",
  "tests/pm-launch-mode.mjs",
  "tests/pjan-17-provider-bindings.mjs",
  "tests/pm-reconcile-regressions.mjs",
  "tests/launch-mode-regressions.mjs",
  "tests/project-modes.mjs",
  "tests/scheduling-policy-regressions.mjs",
  "tests/handback-policy-regressions.mjs",
  "tests/reviewed-delivery-policy-regressions.mjs",
  "tests/scheduling-policy-audit-regressions.mjs",
  "tests/policy-refresh-regressions.mjs",
  "tests/named-agent-regressions.mjs",
  "tests/named-agent-recency-regressions.mjs",
  "tests/role-projection-regressions.mjs",
  "tests/role-selection-regressions.mjs",
  "tests/role-hire-regressions.mjs",
  "tests/retired-desk-regressions.mjs",
  "tests/flume-45-hire-manifest.mjs",
  "tests/flume-97-registration-regressions.mjs",
  "tests/flume-97-scaffold-regressions.mjs",
  "tests/flume-149-soul-only-regressions.mjs",
  "tests/telegram-hire-regressions.mjs",
  "tests/registry-comments-regressions.mjs",
  "tests/tree-diff-regressions.mjs",
  "tests/run-step-regressions.mjs",
  "tests/scaffold-conditional-regressions.mjs",
  "tests/role-contract-regressions.mjs",
  "tests/named-agent-contract-regressions.ts",
  "tests/specialist-hire-regressions.mjs",
  "tests/specialist-placement-regressions.mjs",
  "tests/persona-update-regressions.mjs",
  "tests/fleet-profile-regressions.mjs",
  "tests/fleet-systemd-regressions.mjs",
  "tests/pjan-86-hermes-deploy-regressions.mjs",
  "tests/skillex-only-config-regressions.mjs",
  "tests/skillex-resync-regressions.mjs",
  "tests/usage-spec.test.mjs",
  "tests/hub-commands.integration.test.mjs",
  "tests/company-identity-regressions.mjs",
  "tests/employee-access-regressions.mjs",
  "tests/employee-access-schema-regressions.mjs",
  "tests/hermes-routing-projection-regressions.mjs",
  "tests/employee-access-github-regressions.mjs",
  "tests/employee-access-github-comments-regressions.mjs",
  "tests/company-identity-registry-plane-regressions.mjs",
  "tests/registry-lifecycle-projection-regressions.mjs",
  "tests/company-identity-plane-regressions.mjs",
  "tests/identity-provision-regressions.mjs",
  "tests/company-identity-lifecycle-regressions.mjs",
  "tests/employee-access-lifecycle-regressions.mjs",
  "tests/channel-offline-regressions.mjs",
  "tests/identity-manifest-regressions.mjs",
  "tests/plane-enrollment-regressions.mjs",
  "tests/identity-voice-regressions.mjs",
  "tests/retire-regressions.mjs",
  "tests/offboard-regressions.mjs",
  "tests/rehire-regressions.mjs",
  "tests/gateway-key-regressions.mjs",
  "tests/macos-portability-regressions.mjs",
  "tests/host-overlay-regressions.mjs",
];

const args = process.argv.slice(2);
const filters = args.filter((arg) => !arg.startsWith("-"));
const listOnly = args.includes("--list");
const skipTypecheck = args.includes("--no-typecheck");
const skipBuild = args.includes("--no-build");

/** A step is selected when it has no filters to satisfy or matches one. */
const selects = (name) => filters.length === 0 || filters.some((f) => name.includes(f));

const steps = SUITES.filter((script) => selects(script)).map((script) => ({
  name: script.replace(/^tests\//, "").replace(/\.(mjs|ts)$/, ""),
  script,
  kind: "suite",
}));

if (listOnly) {
  for (const step of steps) console.log(`suite  ${step.name}`);
  console.log(`\n${steps.length} step(s)`);
  process.exit(0);
}

const duration = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

if (!skipTypecheck) {
  process.stdout.write("gate  typecheck ... ");
  const started = Date.now();
  const typecheck = spawnSync("npm", ["run", "typecheck"], { cwd: root, encoding: "utf8" });
  if (typecheck.status !== 0) {
    console.log(`FAIL (${duration(Date.now() - started)})`);
    process.stdout.write(typecheck.stdout ?? "");
    process.stderr.write(typecheck.stderr ?? "");
    console.error(
      "\ntypecheck failed. It is a hard gate: esbuild bundles without typechecking, so\n" +
        "every suite below would run against a dist that does not match this source.\n" +
        "No suite was attempted.",
    );
    process.exit(1);
  }
  console.log(`ok (${duration(Date.now() - started)})`);
}

// Typecheck proves the SOURCE compiles. It does not put that source into
// packages/*/dist, and every suite below runs that dist. Without this, a stale
// bundle lets every suite pass while certifying code that is no longer in the
// tree -- the run reports fiction just as loudly as an un-typechecked one does,
// and says so just as confidently.
if (!skipBuild) {
  process.stdout.write("gate  build ... ");
  const started = Date.now();
  const build = spawnSync("npm", ["run", "build"], { cwd: root, encoding: "utf8" });
  if (build.status !== 0) {
    console.log(`FAIL (${duration(Date.now() - started)})`);
    process.stdout.write(build.stdout ?? "");
    process.stderr.write(build.stderr ?? "");
    console.error("\nbuild failed. Every suite below runs dist/, so none was attempted.");
    process.exit(1);
  }
  console.log(`ok (${duration(Date.now() - started)})`);
}

/**
 * A regression suite must never carry the operator's production credentials.
 *
 * Blanking the ticket-provider credentials here makes the whole suite hermetic
 * by construction -- the adapter is unreachable, so anything that would reach
 * for a board takes its no-credential path instead of creating a real one.
 *
 * Most legacy suites require /tmp for their package-root fixtures. The native
 * usage, hub-command and reviewed-delivery-policy suites support the caller's
 * isolated scratch TMPDIR; pass that through only for those audited suites. Do
 * not widen this change to operational suites without auditing fixture resolution.
 */
const HERMETIC_ENV = {
  PYTHONDONTWRITEBYTECODE: "1",
  TMPDIR: "/tmp",
  PLANE_API_KEY: "",
  PLANE_DEFAULT_API_KEY: "",
  PLANE_33GOD_API_KEY: "",
  PLANE_AUTOMATICAI_API_KEY: "",
  PLANE_INTELLIFORIA_API_KEY: "",
  PLANE_LASERTOAST_API_KEY: "",
  TRELLO_KEY: "",
  TRELLO_API_KEY: "",
  TRELLO_TOKEN: "",
  HERMES_FLEET_ENV: join(root, "scripts", "no-such-fleet.env"),
  // No per-host overlay: a developer's own ~/.config/flume/host-overlay.yaml must not change a suite's outcome.
  // tests/host-overlay-regressions.mjs sets its own overlay for the processes it spawns.
  FLUME_HOST_OVERLAY: "none",
  // No live scheduler: `flume offboard` archives every Candybar that runs a profile, so a suite must never reach the
  // host's Candybar API or binary. A suite that tests schedules runs its own fixture server and sets both.
  FLUME_CANDYBAR_API_URL: "http://127.0.0.1:9",
  FLUME_CANDYBAR_BIN: "false",
  // No live gateway: a hire mints and reads back the employee's own gateway key through scripts/gateway-member-tokens.py, which
  // otherwise falls back to the host's real gateway-tokens.py. A suite that hires points this at its own fixture CLI (with a
  // fixture `op`); one that forgets fails closed with `gateway-mint-or-confirm-failed` instead of minting a real token.
  FLUME_GATEWAY_TOKENS_BIN: join(root, "scripts", "no-such-gateway-tokens.py"),
  // No live host gateway: `flume gateway-key` restarts it through hermes-gateway-restart. A suite that tests the restart
  // points this at its own fake; one that forgets fails the restart instead of cutting every agent's turn.
  FLUME_GATEWAY_RESTART_BIN: join(root, "scripts", "no-such-gateway-restart"),
};

const results = [];
for (const [index, step] of steps.entries()) {
  const label = `[${String(index + 1).padStart(2)}/${steps.length}] ${step.name}`;
  process.stdout.write(`${label} ... `);
  const started = Date.now();
  const nativeUsageSuite = step.script === "tests/usage-spec.test.mjs" ||
    step.script === "tests/hub-commands.integration.test.mjs";
  const env = { ...process.env, ...HERMETIC_ENV };
  if (nativeUsageSuite || step.script === "tests/reviewed-delivery-policy-regressions.mjs" || step.script === "tests/flume-149-soul-only-regressions.mjs") {
    // These audited suites support caller scratch, not legacy package-root fixtures.
    env.TMPDIR = process.env.TMPDIR ?? "";
  }
  if (nativeUsageSuite && process.env.SKILLEX_CLI) env.SKILLEX_CLI = process.env.SKILLEX_CLI;
  const run = spawnSync(process.execPath, [step.script], {
    cwd: root,
    encoding: "utf8",
    env,
    timeout: SUITE_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
  });
  const elapsed = Date.now() - started;
  const timedOut = run.error && run.error.code === "ETIMEDOUT";
  const ok = !run.error && run.status === 0;
  const quarantined = QUARANTINED.has(step.name);
  const status = ok ? "PASS" : timedOut ? "TIMEOUT" : "FAIL";
  console.log(`${status}${!ok && quarantined ? " (quarantined)" : ""} (${duration(elapsed)})`);
  if (!ok) {
    process.stdout.write(run.stdout ?? "");
    process.stderr.write(run.stderr ?? "");
    if (run.error && !timedOut) console.error(String(run.error.message));
  }
  results.push({ ...step, status, ok, quarantined, elapsed });
}

const failed = results.filter((r) => !r.ok && !r.quarantined);
const quarantineFailures = results.filter((r) => !r.ok && r.quarantined);
const passed = results.filter((r) => r.ok);
const total = results.reduce((sum, r) => sum + r.elapsed, 0);

console.log(`\n${"=".repeat(72)}`);
console.log(
  `SUMMARY  attempted ${results.length}  passed ${passed.length}  failed ${failed.length}` +
    `  quarantined-failing ${quarantineFailures.length}  (${duration(total)})`,
);
console.log("=".repeat(72));

for (const result of quarantineFailures) {
  console.log(`QUARANTINED FAIL  ${result.name}`);
  console.log(`                  ${QUARANTINED.get(result.name)}`);
}
for (const result of failed) console.log(`${result.status.padEnd(8)}  ${result.name}`);

if (failed.length === 0) {
  console.log(
    quarantineFailures.length === 0
      ? "All suites passed."
      : "All non-quarantined suites passed. The quarantined failures above are still real debt.",
  );
}
process.exit(failed.length === 0 ? 0 : 1);
