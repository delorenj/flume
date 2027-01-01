// Launch mode is a capability of every PM, switched per repo by a committed
// `.launch.yaml`; it is not a role branch. The composed PM soul carries one
// `## Launch mode` section (inert without the declaration) and one `## Polish
// mode` section, and no other role gains either.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import YAML from "yaml";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// External packages in the bundle resolve from the emitted module's location,
// so the bundle lives under the workspace, never TMPDIR.
const cache = join(root, "node_modules", ".cache");
mkdirSync(cache, { recursive: true });
const scratch = mkdtempSync(join(cache, "flume-pm-launch-mode-"));
try {
  const entry = join(scratch, "entry.ts");
  writeFileSync(entry, `export { composeSoul } from ${JSON.stringify(join(root, "packages/flume-hr/src/parity/rules.ts"))};\n`);
  const out = join(scratch, "composer.mjs");
  buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", packages: "external", outfile: out, logLevel: "silent" });
  const { composeSoul } = await import(pathToFileURL(out).href);
  const identity = (repo, role) => ({
    agentId: `${repo}-${role}`, role, repo, displayName: `${repo}-${role}`,
    profileName: `${repo}-${role}`, purpose: "", botHandle: "", soulTone: "direct", projectBank: repo,
  });

  /** A `## <name>` section of a composed soul, up to the next `## ` heading. */
  const named = (name) => (text) => {
    const match = new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## )`, "mu").exec(text);
    return match ? match[1] : null;
  };
  const section = named("Launch mode");
  const polishSection = named("Polish mode");

  const assertLaunchMode = (text, repo) => {
    assert.match(text, /\*\*Launch mode is declared, never guessed\*\*/, "prime directive rendered");
    const body = section(text);
    assert.ok(body, "pm soul has a ## Launch mode section");
    // Wrapping is not content: every phrase below is matched against the whitespace-collapsed section.
    const flat = body.replace(/\s+/gu, " ");
    // Inert by default: the declaration file switches it, and absence means develop.
    assert.match(flat, /Plane-only board workflow.*Provider gate/);
    assert.match(flat, /committed `\.launch\.yaml` says `mode: launch`/);
    assert.match(flat, /With no file, `mode: develop` \(the\s+default; the legacy alias `mode: steady` reads as develop\) or `mode: live` \(in production:\s+people can buy it and use it\) this section is inert/);
    // The rules absorbed from the retired Launch Director charters: the PM is the whole launch desk.
    assert.match(flat, /\*\*One finish line:\*\* the declaration's `finish_line`, `contract` and `epic`/);
    assert.match(flat, /Hold the cut line:\*\* rank open work launch-critical, after-launch or cut/);
    assert.doesNotMatch(flat, /Launch Director desk|leave\s+verdicts to it/, "no clause defers to a Launch Director desk");
    assert.match(flat, /Review verdicts are yours/);
    assert.match(flat, /keep receipts current for the current candidate\s+with an agent observer, refresh them on deploy events, never reuse an expired receipt/);
    assert.match(flat, /UNKNOWN is\s+not PASS/);
    assert.match(flat, /record go on Jarad's behalf when every gate passes on agent evidence and no\s+owner-filed High or Urgent bug is open\. No-go comes only from Jarad/);
    // The copy gate: both policy names, every numbered check, missing evidence is HOLD.
    assert.match(flat, /`docs\/marketing\/launch-copy-gate\.md` \(or the older\s+`docs\/marketing\/launch-director-copy-gate\.md`; prefer the new name\)/);
    assert.match(flat, /perform every numbered\s+check in it against the exact final artifact and targeting before approving or publishing any\s+ad, post, video, page, store graphic or targeting list/);
    assert.match(flat, /`asset-ledger\.md`[\s\S]*`claims\.md`[\s\S]*is HOLD/);
    // Monorepo and readout.
    assert.match(flat, /files child work from the child's directory and joins\s+it to the epic \(`px epic add <epic> <ref>`\); it never edits child code/);
    assert.match(flat, /Monday's edition rolls\s+up the week/);
    assert.match(flat, /\*\*Todo holds only launch-critical work\*\*,\s+owner-filed bugs on top/);
    assert.match(flat, /Only\s+owner-filed High or Urgent bugs block the finish line/);
    assert.match(flat, /\*\*His play is the gate; silence is approval\.\*\* Never ask Jarad to verify or\s+sign off/);
    assert.match(flat, /reviewed ticket shipped in a published\s+build is accepted: close it, citing that build/);
    assert.match(flat, /mobile-deploy-hub/);
    assert.match(flat, /\*\*Dashboard:\*\* keep Jarad's launch dashboard current[\s\S]*never verify-the-build[\s\S]*every gap is work/);
    assert.match(flat, /money, legal, passkey,\s+product decisions\), each with a recommendation and a default/);
    assert.match(flat, /at most one short comment a day on the epic, only on change/);
    assert.match(flat, /file one ticket proposing `mode: live` when the\s+product is in production and sellable, or `mode: develop` when it is not\. Never edit the declaration yourself/);
    // One clock (Candybar) and one board writer (the driver's --apply).
    assert.ok(flat.includes(`Candybar fires the launch pass (\`${repo}-pm-launch-pass\`)`), "candybar manifest named per repo");
    assert.match(flat, /`\.scripts\/launch-pass\.py --brief`/);
    assert.match(flat, /`runtime\/launch-roadmap\.md`, under 40 lines/);
    assert.match(flat, /`--apply <plan\.json>`, the pass's only board\s+writer/);
    assert.doesNotMatch(body, /\{\{|\}\}/, "no unrendered placeholder");
    const lines = body.trim().split("\n").length;
    // 44 until two rules joined: agent tax is launch-critical (5aadf0d) and who wrote a comment
    // (adcbf10). Raise it only with a rule that earns its lines in every PM's prompt.
    assert.ok(lines <= 57, `launch mode section stays short (${lines} lines)`);
  };

  const assertPolishMode = (text, repo) => {
    const body = polishSection(text);
    assert.ok(body, "pm soul has a ## Polish mode section");
    const flat = body.replace(/\s+/gu, " ");
    // On only while the declaration says polish; anything, however small, is ticketable.
    assert.match(flat, /Plane-only board workflow.*Provider gate/);
    assert.match(flat, /on only\s+while the repo's committed `\.launch\.yaml` says `mode: polish`/);
    assert.match(flat, /around-the-clock exploratory QA/);
    assert.match(flat, /no rules about what is\s+ticketable/);
    // One pass is one QA cycle; the declaration's qa commands run first.
    assert.match(flat, /\*\*One pass is one QA cycle\.\*\* Run the declaration's `polish\.qa` commands when\s+present/);
    // The title convention, with the spec's own examples; never colon labels.
    assert.match(flat, /\[area:kind\] <what>/);
    assert.match(flat, /\[ux:improvement\] The location of the X element sometimes blocks Y/);
    assert.match(flat, /\[physics:tweak\] It is possible to apply an unrealistically high force to the\s+cue ball sending the balls at much too high a speed/);
    assert.match(flat, /Never colon labels; the\s+driver adds the bare `polish` label to every create/);
    // Board shape: Backlog by default, Todo topped up, more Krebs lanes.
    assert.match(flat, /\*\*Backlog by default\.\*\* Each pass tops Todo up to `todo_depth` \(default 2 ×\s+wip\)/);
    assert.match(flat, /`polish\.wip`, default 4/);
    assert.match(flat, /\*\*Review verdicts are yours\*\*, exactly as in launch mode/);
    // The metrics ledger and the no-owner-chores rule.
    assert.match(flat, /`runtime\/polish-metrics\.json` \(cycles,\s+improvements proposed, improvements implemented\)/);
    assert.match(flat, /\*\*No owner chores:\*\* an improvement is a ticket/);
    assert.match(flat, /propose `mode: develop` with one ticket\. Never edit the declaration yourself/);
    assert.ok(flat.includes(`\`${repo}-pm-launch-pass\`, every 15 minutes by default`), "same candybar pass, polish cadence");
    assert.match(flat, /`--apply <plan\.json>` is still the only board writer/);
    assert.doesNotMatch(body, /\{\{|\}\}/, "no unrendered placeholder");
    const lines = body.trim().split("\n").length;
    assert.ok(lines <= 34, `polish mode section stays short (${lines} lines)`);
  };

  const pm = composeSoul(root, identity("earshot", "pm")).text;
  assert.ok(pm.indexOf("## Provider gate") < pm.indexOf("Krebs lifecycle v2"));
  assert.match(pm, /Only `plane` activates the\nPlane-only Krebs lifecycle/);
  assert.match(pm, /For `trello`, use only the\nexisting supported Trello reads/);
  assert.match(pm, /owner-only `lifecycle:human`/);
  assertLaunchMode(pm, "earshot");
  assertPolishMode(pm, "earshot");
  // It lands inside the role body, before the shared conventions section.
  assert.ok(pm.indexOf("## Launch mode") < pm.indexOf("## Polish mode"));
  assert.ok(pm.indexOf("## Polish mode") < pm.indexOf("## DeloNet conventions you respect"));
  // Repo-agnostic: another repo's PM gets the same section with its own manifest name.
  assertLaunchMode(composeSoul(root, identity("another-product", "pm")).text, "another-product");
  assertPolishMode(composeSoul(root, identity("another-product", "pm")).text, "another-product");

  // Only the PM charter carries it; a mode is not smeared across every role.
  for (const role of ["dev", "review", "reporter", "director"]) {
    const text = composeSoul(root, identity("earshot", role)).text;
    assert.equal(section(text), null, `${role} soul has no Launch mode section`);
    assert.equal(polishSection(text), null, `${role} soul has no Polish mode section`);
    assert.doesNotMatch(text, /\.launch\.yaml|launch-pass\.py|Launch mode is declared/, `${role} soul does not mention launch mode`);
  }

  // Retired roles keep their file but never compose: a deployed desk's SOUL is never replaced by the notice.
  for (const role of ["launch-director", "paired-launch-director", "em"]) {
    assert.throws(() => composeSoul(root, identity("earshot", role)), (error) => error.name === "RetiredRoleError" && /retired/.test(error.message), `${role} refuses to compose`);
    assert.doesNotMatch(readFileSync(join(root, "roles", `${role}.md`), "utf8"), /prime_directives|board_scope|## Your six responsibilities/, `${role}.md is a notice, not a charter`);
  }

  // The structured half: behavior.launch_mode names the declaration and driver.
  const front = YAML.parse(readFileSync(join(root, "roles/pm.md"), "utf8").split(/^---$/mu)[1]);
  assert.deepEqual(front.behavior.launch_mode, { declaration: ".launch.yaml", driver: ".scripts/launch-pass.py" });

  // Negative mutation: a charter that lets the PM flip its own declaration fails.
  const fixtureRoles = join(scratch, "roles");
  mkdirSync(fixtureRoles);
  for (const name of ["_base.md", "_tones.yaml", "pm.md"]) copyFileSync(join(root, "roles", name), join(fixtureRoles, name));
  const fixtureRole = join(fixtureRoles, "pm.md");
  const original = readFileSync(fixtureRole, "utf8");
  const unsafe = original.replace(/file one ticket proposing `mode: live` when the\n  product is in production and sellable, or `mode: develop` when it is not\. Never edit the declaration yourself\./u,
    "set `mode: develop` in `.launch.yaml` yourself.");
  assert.notEqual(unsafe, original, "negative fixture must alter the role source");
  writeFileSync(fixtureRole, unsafe);
  assert.throws(() => assertLaunchMode(composeSoul(scratch, identity("earshot", "pm")).text, "earshot"), /mode: develop` in `\.launch\.yaml` yourself|mode: live/);

  console.log("pm-launch-mode: pm sections (launch + polish), prime directive, behavior key, per-repo manifest, non-pm exclusion and negative mutation passed");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
