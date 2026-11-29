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
try {
  buildSync({ stdin: { contents: ["PromptForAgentConfig", "ValidateHermesOptions", "RunCopierTemplate", "HireRecipe"].map(name =>
    `export * from ${JSON.stringify(join(root, source, `${name}.ts`))};`).join("\n"), resolveDir: root },
    bundle: true, platform: "node", format: "esm", packages: "external", outfile: bundle, logLevel: "silent" });
  const { resolveHireTicketProvider, PromptForAgentConfig, ValidateHermesOptions, RunCopierTemplate, HireRecipe } = await import(pathToFileURL(bundle));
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
    ];
    for (const [label, manifest, requested] of invalid) {
      const dir = bind(label, manifest), before = tree(dir);
      const context = () => ({ targetDir: dir, pjanglerRoot: root, repoRoot: dir, yes: true, quiet: true,
        targetRepo: "fixture", role: "pm", agentId: "fixture-pm", ticketProvider: requested });
      for (const Command of [PromptForAgentConfig, ValidateHermesOptions, RunCopierTemplate]) {
        const result = await new Command(context()).invoke();
        assert.equal(result.success, false, `${label}: ${Command.name}`);
        assert.match(result.message, /provider|binding|canonical|object/i);
        assert.deepEqual(tree(dir), before, `${label}: unchanged bytes and paths`);
      }
      for (const dryRun of [false, true]) {
        const result = await new HireRecipe().init({ ...context(), dryRun }, {});
        assert.equal(result.ok, false, label);
        assert.deepEqual(result.phases.map(phase => phase.id), ["PromptForAgentConfig"]);
        assert.deepEqual(tree(dir), before, `${label}: hire stops before effects`);
      }
    }
    assert.equal(requests, 0);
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
    const result = spawnSync("copier", ["copy", "--skip-tasks", "--defaults", "--trust", "--vcs-ref=HEAD",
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
  console.log("PJAN-17: 12 rejection matrices (direct + recipe, dry/apply), zero requests, unchanged bytes; both providers rendered through committed gitlink");
} finally {
  rmSync(bundle, { force: true });
  rmSync(scratch, { recursive: true, force: true });
}
