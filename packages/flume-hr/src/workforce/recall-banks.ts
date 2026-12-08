import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

/**
 * Recall banks are validated against the LIVE Hindsight bank list, case-preservingly.
 *
 * Hindsight bank ids are case-sensitive (`33GOD`, `HeyMa`, `DeLoDocs`). A lowercased guess is a different,
 * nonexistent bank: the plugin treats a 404 bank as "nothing retained yet" and moves on silently, so a typo
 * renders cleanly and the agent just never remembers anything from it (FLUME-61: nine such entries across six
 * named agents). This check makes that loud at hire, onboard, audit and launch.
 *
 * Secrets: the bank list is read through the `hindsight` CLI, which holds its own credential reference;
 * nothing here reads a key. Tests and offline hosts inject the list with FLUME_HINDSIGHT_BANK_LIST_FILE
 * (one bank id per line) or switch the lookup off with FLUME_HINDSIGHT_BANK_CHECK=off.
 */
export interface RecallBankCheck {
  /** False when the live list could not be read; nothing was verified and no warning is implied. */
  checked: boolean;
  /** Why the list was unavailable, when `checked` is false. */
  unavailable?: string;
  /** One loud line per declared bank the live list does not contain. */
  warnings: string[];
}

export function liveBankList(env: NodeJS.ProcessEnv = process.env): { banks?: Set<string>; unavailable?: string } {
  if (env.FLUME_HINDSIGHT_BANK_CHECK === "off") return { unavailable: "disabled by FLUME_HINDSIGHT_BANK_CHECK=off" };
  const file = env.FLUME_HINDSIGHT_BANK_LIST_FILE;
  if (file) {
    try { return { banks: new Set(readFileSync(file, "utf8").split(/\r?\n/u).map(line => line.trim()).filter(Boolean)) }; }
    catch (error) { return { unavailable: `cannot read FLUME_HINDSIGHT_BANK_LIST_FILE: ${(error as Error).message}` }; }
  }
  const run = spawnSync("hindsight", ["bank", "list", "-o", "json"], { encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024, env });
  if (run.error || run.status !== 0) return { unavailable: run.error?.message || run.stderr.trim().split("\n")[0] || `hindsight bank list exited ${run.status}` };
  try {
    const rows = JSON.parse(run.stdout) as Array<{ bank_id?: unknown }>;
    return { banks: new Set(rows.map(row => row.bank_id).filter((id): id is string => typeof id === "string")) };
  } catch { return { unavailable: "hindsight bank list returned unreadable JSON" }; }
}

/**
 * @param employee  the specialist's identity (its personal bank is created on first retain, so it is never flagged)
 * @param banks     every bank the projection will recall from: declared recall banks and workspace project banks
 */
export function checkRecallBanks(employee: string, banks: string[], env: NodeJS.ProcessEnv = process.env): RecallBankCheck {
  const { banks: live, unavailable } = liveBankList(env);
  if (!live) return { checked: false, unavailable, warnings: [] };
  const lowered = new Map<string, string[]>();
  for (const bank of live) lowered.set(bank.toLowerCase(), [...(lowered.get(bank.toLowerCase()) ?? []), bank]);
  const warnings: string[] = [];
  for (const bank of new Set(banks)) {
    if (bank === `agent-${employee}` || live.has(bank)) continue;
    const near = lowered.get(bank.toLowerCase());
    warnings.push(near?.length
      ? `recall bank "${bank}" does not exist in Hindsight (bank ids are case-sensitive); did you mean ${near.map(b => `"${b}"`).join(" or ")}?`
      : `recall bank "${bank}" does not exist in Hindsight; recall from it returns nothing until something is retained there (create it, fix the name, or drop it)`);
  }
  return { checked: true, warnings };
}

const printed = new Set<string>();
/** Loud, once per process per message: hire and audit both project, and a launch audits first. */
export function announceBankWarnings(employee: string, warnings: string[], write: (line: string) => void = line => process.stderr.write(line)): void {
  for (const warning of warnings) {
    const line = `flume: WARNING ${employee}: ${warning}\n`;
    if (printed.has(line)) continue;
    printed.add(line);
    write(line);
  }
}
