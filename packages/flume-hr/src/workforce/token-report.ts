// What a scheduled employee run cost, told to the scheduler that started it.
//
// Candybar hands every job a CANDYBAR_RESULT_FILE and bills `metrics.token_spend`
// from it. An employee's `hermes chat` never wrote one, so those runs counted as
// free (FLUME-138). When the variable is set, the launcher asks Hermes for its
// JSON event stream, passes the answer on exactly as before, and writes the
// token total from the run's closing `result` event.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Row = Record<string, unknown>;
const row = (value: unknown): Row | undefined => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
const parse = (text: string): Row | undefined => { try { return row(JSON.parse(text)); } catch { return undefined; } };

/** The result file to fill, or null: only a one-shot chat whose caller did not choose an output format itself. */
export function resultFileFor(args: string[], env: NodeJS.ProcessEnv): string | null {
  const file = env.CANDYBAR_RESULT_FILE?.trim();
  if (!file || args[0] !== "chat" || !args.some(arg => /^(-q|--query)/u.test(arg)) || args.some(arg => /^--(form|tui)/u.test(arg))) return null;
  return file;
}

/** Add the token total; a result the run wrote itself keeps its status, message and metrics. */
export function writeTokenSpend(file: string, employee: string, exitCode: number, tokens: number): void {
  const own = existsSync(file) ? parse(readFileSync(file, "utf8")) : undefined;
  if (existsSync(file) && !own) return; // unreadable: the scheduler reports that, not us
  const result = own ?? { status: exitCode === 0 ? "success" : "fail", message: `${employee}: ${tokens} tokens` };
  writeFileSync(file, JSON.stringify({ ...result, metrics: { token_spend: tokens, ...row(result.metrics) } }));
}

/** Run one chat with its events read here: the same answer on stdout, the same exit code, and the cost in `file`. */
export function runMeteredChat(runtime: string, employee: string, args: string[], file: string, options: { cwd: string; env: NodeJS.ProcessEnv }): Promise<number> {
  return new Promise((resolveExit, reject) => {
    const child = spawn(runtime, ["--profile", employee, ...args, "--format", "stream-json"], { ...options, stdio: ["inherit", "pipe", "inherit"] });
    let result: Row | undefined, streamed = "";
    child.once("error", reject);
    createInterface({ input: child.stdout!, crlfDelay: Infinity }).on("line", line => {
      const event = parse(line);
      if (!event || typeof event.type !== "string") process.stdout.write(`${line}\n`);
      else if (event.type === "text") streamed += String(event.text ?? "");
      else if (event.type === "result") result = event;
    });
    child.once("close", (code, signal) => {
      const exitCode = code ?? (signal ? 1 : 0);
      // A run cut off before its result still shows what it had said.
      const answer = result ? String(result.text ?? "") : streamed;
      if (answer) process.stdout.write(answer.endsWith("\n") ? answer : `${answer}\n`);
      if (result?.error) process.stderr.write(`${String(result.error)}\n`);
      const total = row(result?.tokens)?.total;
      // No total is "unknown", and stays unreported: zero would claim the run was free.
      if (typeof total === "number" && Number.isInteger(total) && total > 0) {
        try { writeTokenSpend(file, employee, exitCode, total); }
        catch (error) { process.stderr.write(`flume: cannot write the token total: ${(error as Error).message}\n`); }
      }
      resolveExit(exitCode);
    });
  });
}
