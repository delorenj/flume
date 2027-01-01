// `flume launch` tells the scheduler what a run cost (FLUME-138).
//
// Candybar bills a job from `metrics.token_spend` in CANDYBAR_RESULT_FILE. A
// fake Hermes stands in for the runtime: it records its arguments and prints the
// events the real one prints, so what reaches stdout, the exit code and the
// result file are all measured.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, after } from "node:test";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "launch-token-report-"));
after(() => rmSync(work, { recursive: true, force: true }));
const bundle = join(work, "token-report.mjs");
buildSync({ entryPoints: [join(root, "packages/flume-hr/src/workforce/token-report.ts")], outfile: bundle, bundle: true, platform: "node", format: "esm" });
const { resultFileFor } = await import(pathToFileURL(bundle).href);

const runner = join(work, "run.mjs");
writeFileSync(runner, `import { runMeteredChat } from ${JSON.stringify(pathToFileURL(bundle).href)};
const [runtime, file, ...args] = process.argv.slice(2);
process.exitCode = await runMeteredChat(runtime, "penny", args, file, { cwd: ${JSON.stringify(work)}, env: process.env });
`);

let count = 0;
/** One run against a runtime that prints `lines`, runs `extra`, and leaves with `code`. */
function run({ lines = [], code = 0, extra = "", before } = {}) {
  const id = ++count, runtime = join(work, `hermes-${id}`), argv = join(work, `argv-${id}`), file = join(work, `result-${id}.json`);
  const events = join(work, `events-${id}`);
  writeFileSync(events, lines.map(line => `${typeof line === "string" ? line : JSON.stringify(line)}\n`).join(""));
  writeFileSync(runtime, `#!/bin/sh\nprintf '%s\\n' "$@" > '${argv}'\ncat '${events}'\n${extra.replaceAll("$FILE", `'${file}'`)}\nexit ${code}\n`);
  chmodSync(runtime, 0o755);
  if (before !== undefined) writeFileSync(file, before);
  const done = spawnSync(process.execPath, [runner, runtime, file, "chat", "-Q", "--oneshot", "-q", "hi"], { encoding: "utf8", timeout: 20_000 });
  return { status: done.status, stdout: done.stdout, stderr: done.stderr, argv: readFileSync(argv, "utf8").trim().split("\n"),
    result: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null };
}
const result = (fields) => ({ type: "result", text: "All sent.", exit_code: 0, tokens: { total: 4321 }, ...fields });

test("only a scheduled one-shot chat is metered, and a chosen format is left alone", () => {
  const env = { CANDYBAR_RESULT_FILE: "/r.json" };
  for (const args of [["chat", "-Q", "-q", "hi"], ["chat", "--query=hi"], ["chat", "--query-file", "-"]]) assert.equal(resultFileFor(args, env), "/r.json", args.join(" "));
  for (const args of [["chat"], ["chat", "-Q"], ["sessions", "-q", "x"], ["chat", "-q", "hi", "--format", "stream-json"], ["chat", "-q", "hi", "--format=json"], ["chat", "-q", "hi", "--tui"], []]) assert.equal(resultFileFor(args, env), null, args.join(" "));
  assert.equal(resultFileFor(["chat", "-q", "hi"], {}), null);
  assert.equal(resultFileFor(["chat", "-q", "hi"], { CANDYBAR_RESULT_FILE: " " }), null);
});

test("the answer reads as before and the cost is written without the answer", () => {
  const r = run({ lines: [{ type: "system" }, { type: "text", text: "All " }, { type: "text", text: "sent." }, result()] });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "All sent.\n");
  assert.deepEqual(r.argv, ["--profile", "penny", "chat", "-Q", "--oneshot", "-q", "hi", "--format", "stream-json"]);
  assert.deepEqual(r.result, { status: "success", message: "penny: 4321 tokens", metrics: { token_spend: 4321 } });
});

test("a failed run keeps its exit code, shows its error and still reports what it spent", () => {
  const r = run({ lines: [result({ text: "", error: "budget exceeded", exit_code: 3 })], code: 3 });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /budget exceeded/u);
  assert.deepEqual(r.result, { status: "fail", message: "penny: 4321 tokens", metrics: { token_spend: 4321 } });
});

test("a run cut off before its result shows what it had said and claims no cost", () => {
  const r = run({ lines: ["plain line", { type: "text", text: "Half an ans" }], code: 1 });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "plain line\nHalf an ans\n");
  assert.equal(r.result, null);
  assert.equal(run({ lines: [result({ tokens: { total: 0 } })] }).result, null);
});

test("a result the run wrote itself keeps its words and its own count", () => {
  const own = JSON.stringify({ status: "fail", message: "nothing to send", metrics: { cost_usd: 1 } });
  assert.deepEqual(run({ lines: [result()], extra: `printf '%s' '${own}' > $FILE` }).result, { status: "fail", message: "nothing to send", metrics: { token_spend: 4321, cost_usd: 1 } });
  const counted = JSON.stringify({ status: "success", message: "m", metrics: { token_spend: 7 } });
  assert.deepEqual(run({ lines: [result()], before: counted }).result, JSON.parse(counted));
});
