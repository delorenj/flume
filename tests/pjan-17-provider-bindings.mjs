// Supported-project bootstrap/guidance is the neighboring level (belsky-doctrine).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import YAML from "yaml";

const root = resolve(import.meta.dirname, "..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "pjan17-flume-binding-"));
const bundle = join(root, ".pjan17-hire-bindings.mjs");
const source = "packages/flume-hr/src/hire/";
const savedEnv = { ...process.env };
try {
  buildSync({ stdin: { contents: ["PromptForAgentConfig", "ValidateHermesOptions", "RunCopierTemplate", "HireRecipe", "ApplyDeferredExternalEffects"].map(name =>
    `export * from ${JSON.stringify(join(root, source, `${name}.ts`))};`).join("\n"), resolveDir: root },
    bundle: true, platform: "node", format: "esm", packages: "external", outfile: bundle, logLevel: "silent" });
  const { resolveHireTicketProvider, PromptForAgentConfig, ValidateHermesOptions, RunCopierTemplate, HireRecipe, ApplyDeferredExternalEffects } = await import(pathToFileURL(bundle));
  const copier = spawnSync("which", ["copier"], { encoding: "utf8" });
  assert.equal(copier.status, 0, copier.stderr);
  const bin = join(scratch, "bin"), home = join(scratch, "home");
  mkdirSync(bin); mkdirSync(home);
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, {
    PATH: `${bin}:${savedEnv.PATH}`, HOME: home, TMPDIR: scratch, NO_COLOR: "1",
    XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(home, ".local/state"),
    XDG_CACHE_HOME: join(home, ".cache"), XDG_DATA_HOME: join(home, ".local/share"),
    FLUME_HOST_OVERLAY: "none", FLUME_ROOT: root, FLUME_ROLES_ROOT: root,
    HERMES_FLEET_ENV: join(scratch, "empty-fleet.env"),
    GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_ALLOW_PROTOCOL: "file",
    PYTHONDONTWRITEBYTECODE: "1",
  });
  writeFileSync(process.env.HERMES_FLEET_ENV, "");
  const calls = join(scratch, "calls.jsonl");
  const executable = (name, code) => writeFileSync(join(bin, name), `#!${process.execPath}\n${code}\n`, { mode: 0o755 });
  for (const name of ["op", "curl", "wget", "systemctl", "gh", "hermes", "flume", "pj", "skillex"]) {
    executable(name, `import {appendFileSync} from 'node:fs';appendFileSync(${JSON.stringify(calls)},${JSON.stringify(name + "\n")});process.exit(97);`);
  }
  // Use real Copier and the pinned board script. Only unrelated host tasks are
  // fenced off; exit 42 AFTER step 42 so the recipe cannot reach later phases.
  executable("copier", `
import {appendFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
appendFileSync(${JSON.stringify(calls)},'copier\\n');
if (!process.env.PJAN17_BOARD_PROBE) process.exit(97);
const args=process.argv.slice(2), role=args[2];
const render=spawnSync(${JSON.stringify(copier.stdout.trim())},[...args,'--skip-tasks'],{encoding:'utf8',env:process.env});
if(render.status!==0){process.stderr.write(render.stdout+render.stderr);process.exit(render.status??1);}
const provider=process.env.PJAN17_PROVIDER;
writeFileSync(join(role,'.scripts/providers',provider+'.sh'),${JSON.stringify('#!/bin/sh\nprintf called >> "$PJAN17_ADAPTER_MARKER"\nprintf \'{"board_id":"fixture-created","identifier":"FIX"}\\n\'\n')},{mode:0o755});
writeFileSync(process.env.PJAN17_GRANT,JSON.stringify({skip:process.env.SKIP_PLANE,credentials:['PLANE_API_KEY','TRELLO_KEY','TRELLO_TOKEN'].filter(k=>process.env[k])}));
const step=spawnSync('bash',[join(role,'.scripts/42-ticket-provider.sh')],{encoding:'utf8',env:{...process.env,ROLE_DIR:role}});
writeFileSync(process.env.PJAN17_STEP,JSON.stringify({status:step.status,stdout:step.stdout,stderr:step.stderr}));
process.exit(step.status===0?42:98);
`);
  const bind = (label, manifest) => {
    const dir = join(scratch, label); mkdirSync(dir);
    if (manifest !== undefined) writeFileSync(join(dir, ".project.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
    return dir;
  };
  const tree = dir => readdirSync(dir, { recursive: true }).sort().map(path => [path, readFileSync(join(dir, path), "utf8")]);
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { requests++; throw new Error("network forbidden"); };
  try {
    const invalid = [
      ["linear", { ticket_provider: { type: "linear", board_id: "old" } }, "plane"],
      ["jira", { ticket_provider: { type: "jira" } }, undefined],
      ["none", { ticket_provider: { type: "none", state: "skipped" } }, undefined],
      ["absent-binding", {}, undefined], ["empty-binding", { ticket_provider: {} }, undefined],
      ["untyped-board", { ticket_provider: { board_id: "native" } }, "plane"],
      ["cross-provider", { ticket_provider: { type: "trello", board_id: "native" } }, "plane"],
      ["cross-provider-boardless", { ticket_provider: { type: "plane", board_id: "" } }, "trello"],
      ["null-binding", { ticket_provider: null }, "plane"], ["bad-json", "{", "plane"],
      ["array-manifest", "[]", "plane"], ["explicit-unsupported", { ticket_provider: { type: "plane" } }, "linear"],
      ["object-board", { ticket_provider: { type: "plane", board_id: { wrong: "shape" }, workspace: "33god" } }],
      ["number-board", { ticket_provider: { type: "trello", board_id: 17 } }],
      ["object-workspace", { ticket_provider: { type: "plane", board_id: "existing-board", workspace: { wrong: "shape" } } }],
    ];
    for (const [label, manifest, requested] of invalid) {
      const dir = bind(label, manifest), before = tree(dir);
      process.env.HERMES_TEMPLATE_CONFIG = join(scratch, `${label}-config.toml`);
      const context = () => ({ targetDir: dir, pjanglerRoot: root, repoRoot: dir, yes: true, quiet: true,
        targetRepo: "fixture", role: "pm", agentId: "fixture-pm", ticketProvider: requested });
      for (const Command of [PromptForAgentConfig, ValidateHermesOptions, RunCopierTemplate]) {
        for (const dryRun of [false, true]) {
          const result = await new Command({ ...context(), dryRun }).invoke();
          assert.equal(result.success, false, `${label}: ${Command.name}`);
          assert.match(result.message, /provider|binding|canonical|object/i);
          assert.deepEqual(tree(dir), before, `${label}: unchanged bytes and paths`);
          assert.equal(existsSync(process.env.HERMES_TEMPLATE_CONFIG), false, `${label}: no host config`);
          assert.equal(existsSync(calls), false, `${label}: no copier/adapter/credential/network subprocess`);
        }
      }
      for (const dryRun of [false, true]) {
        const result = await new HireRecipe().init({ ...context(), dryRun }, {});
        assert.equal(result.ok, false, label);
        assert.deepEqual(result.phases.map(phase => phase.id), ["PromptForAgentConfig"]);
        assert.deepEqual(tree(dir), before, `${label}: hire stops before effects`);
        assert.equal(existsSync(process.env.HERMES_TEMPLATE_CONFIG), false, `${label}: recipe no host config`);
        assert.equal(existsSync(calls), false, `${label}: recipe no external tools`);
      }
    }
    assert.equal(requests, 0);
    console.log(`PJAN-17 F2: ${invalid.length} rejection matrices; direct + recipe dry/APPLY; zero paths/config/Copier/adapter/network effects`);
    for (const provider of ["plane", "trello"]) {
      for (const state of ["skipped", "deferred"]) {
        const binding = { type: provider, state, board_id: "", workspace: provider === "plane" ? "33god" : "" };
        const dir = bind(`${provider}-${state}-apply`, { project_id: "fixture", ticket_provider: binding });
        const marker = join(scratch, `${provider}-${state}-adapter-called`);
        Object.assign(process.env, {
          HERMES_TEMPLATE_CONFIG: join(scratch, `${provider}-${state}-config.toml`),
          PJAN17_BOARD_PROBE: "1", PJAN17_PROVIDER: provider, PJAN17_ADAPTER_MARKER: marker,
          PJAN17_GRANT: join(scratch, `${provider}-${state}-grant.json`),
          PJAN17_STEP: join(scratch, `${provider}-${state}-step.json`),
          // Disposable credentials must be present at the caller, not absent by accident.
          PLANE_API_KEY: "disposable-fixture", TRELLO_KEY: "disposable-fixture", TRELLO_TOKEN: "disposable-fixture",
        });
        const ctx = { targetDir: dir, repoRoot: dir, pjanglerRoot: root, yes: true, quiet: true,
          targetRepo: "fixture", role: "pm", dryRun: false };
        assert.equal(ctx.local, undefined); assert.equal(ctx.skipPlane, undefined);
        const result = await new HireRecipe().init(ctx, {});
        assert.equal(result.ok, false, "fixture stops only after real board phase");
        assert.deepEqual(result.phases.map(phase => phase.id), ["PromptForAgentConfig", "ValidateHermesOptions", "EnsureTemplateConfig", "RunCopierTemplate", "hire.rollback"]);
        assert.match(result.errors.join("\n"), /42/, JSON.stringify(result));
        const step = JSON.parse(readFileSync(process.env.PJAN17_STEP, "utf8"));
        assert.equal(step.status, 0, JSON.stringify(step));
        const grant = JSON.parse(readFileSync(process.env.PJAN17_GRANT, "utf8"));
        const after = JSON.parse(readFileSync(join(dir, ".project.json"), "utf8")).ticket_provider;
        if (state === "skipped") {
          assert.equal(grant.skip, "1"); assert.deepEqual(grant.credentials, []);
          assert.match(step.stderr, /SKIPPED/);
          assert.equal(existsSync(marker), false, `${provider}: no adapter invocation`);
          assert.deepEqual(after, binding, `${provider}: canonical skipped binding retained`);
          // Also enforce the negative grant for direct render and deferred callers.
          const direct = { ...ctx, dryRun: true, roleDir: undefined, skipPlane: false };
          // The failed hire was undone, so occupy the role directory on purpose.
          const occupied = join(dir, "agents/hermes/pm");
          assert.equal(existsSync(occupied), false, "the failed hire left no role directory");
          mkdirSync(occupied, { recursive: true }); writeFileSync(join(occupied, "role.yaml"), "role: pm\n");
          assert.equal((await new RunCopierTemplate(direct).invoke()).success, false, "occupied render fails safely");
          assert.equal(direct.skipPlane, true);
          const deferred = await new ApplyDeferredExternalEffects({ ...ctx, skipPlane: false,
            deferredExternalEffects: { ticketBoard: true, systemd: false, owner: "hermes" } }).invoke();
          assert.equal(deferred.success, true); assert.equal(deferred.outcome, "unchanged");
          assert.equal(existsSync(marker), false);
        } else {
          assert.equal(grant.skip, "0"); assert.equal(grant.credentials.length, 3);
          assert.equal(readFileSync(marker, "utf8"), "called", `${provider}: positive adapter control`);
          assert.equal(after.state, "linked"); assert.equal(after.board_id, "fixture-created");
        }
        assert.equal(readFileSync(calls, "utf8").trim().split("\n").every(call => call === "copier"), true);
      }
    }
    assert.equal(requests, 0);
    console.log("PJAN-17 F1: ordinary recipe APPLY for Plane/Trello skipped; real Copier + pinned step 42; adapter calls 0, bindings retained; deferred controls each call fixture adapter once");
    for (const key of ["PJAN17_BOARD_PROBE", "PLANE_API_KEY", "TRELLO_KEY", "TRELLO_TOKEN"]) delete process.env[key];
    for (const provider of ["plane", "trello"]) {
      const dir = bind(provider, { ticket_provider: { type: provider, board_id: "", workspace: "" } });
      const ctx = { targetDir: dir, yes: true };
      assert.equal((await new PromptForAgentConfig(ctx).invoke()).success, true);
      assert.equal(ctx.ticketProvider, provider);
      assert.equal(resolveHireTicketProvider(bind(`${provider}-explicit`, { ticket_provider: { type: "none", state: "skipped" } }), provider), provider);
    }
    assert.equal(resolveHireTicketProvider(bind("fresh", undefined)), "plane", "fresh-project compatibility");
  } finally { globalThis.fetch = originalFetch; }

  // Materialize the consumer's committed gitlink, not an environment override.
  const template = join(root, "templates/hermes-agent");
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr); return result.stdout.trim();
  };
  const pin = git("ls-tree", "HEAD", "templates/hermes-agent").split(/\s+/)[2];
  assert.equal(git("-C", template, "rev-parse", "HEAD"), pin);
  const sourceReview = readFileSync(join(template, "template/.scripts/sentinel/docs/autonomous-delegated-review.md"), "utf8");
  for (const provider of ["plane", "trello"]) {
    const role = join(scratch, `render-${provider}`);
    const result = spawnSync(copier.stdout.trim(), ["copy", "--skip-tasks", "--defaults", "--trust", "--vcs-ref=HEAD",
      "--data", "target_repo=fixture", "--data", `ticket_provider=${provider}`, template, role],
    { encoding: "utf8", timeout: 60000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const actual = YAML.parse(readFileSync(join(role, "role.yaml"), "utf8"));
    assert.equal(actual.ticket_provider.name, provider);
    const review = readFileSync(join(role, ".scripts/sentinel/docs/autonomous-delegated-review.md"), "utf8");
    assert.equal(review, sourceReview);
    assert.match(review, /explicit `plane` binding activates the Plane-only review/);
    assert.match(review, /For `trello`, use only supported Trello reads/);
    assert.doesNotMatch(review, /works identically|provider-agnostic/);
    assert.equal(existsSync(join(role, ".scripts/providers/linear.sh")), false);
  }
  console.log("PJAN-17: 15 rejection matrices, ordinary skipped APPLY/positive controls, zero live requests; both providers rendered through committed gitlink");
} finally {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, savedEnv);
  rmSync(bundle, { force: true });
  rmSync(scratch, { recursive: true, force: true });
}
