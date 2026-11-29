import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import {
  chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync,
  readlinkSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Prefer an explicit supported Skillex CLI. Otherwise discover the installed
// dependency, but refuse its older command surface instead of silently skipping.
const require = createRequire(import.meta.url);
const installedCli = join(dirname(require.resolve('@delorenj/skillex/package.json')), 'dist', 'cli.js');
const cli = resolve(process.env.SKILLEX_CLI || installedCli);
assert.ok(process.env.TMPDIR, 'Use the provided scratch TMPDIR');
const probe = spawnSync(process.execPath, [cli, 'skill', 'commands', '--help'], { encoding: 'utf8' });
assert.ifError(probe.error);
assert.equal(probe.status, 0, `Skillex generator unavailable: ${probe.stderr}`);
assert.match(probe.stdout, /Regenerate a hub's marked command block/, `Unsupported Skillex generator: ${cli}`);
const root = fileURLToPath(new URL('../', import.meta.url));
const hub = join(root, 'skills', 'agent-fleet-operations');
const start = '<!-- skillex:commands:start -->';
const end = '<!-- skillex:commands:end -->';
const original = `---\nname: toy\ndescription: Fixture CLI hub\n---\nBefore — unchanged.\r\n${start}\nold\n${end}\nAfter — unchanged.\r\n`;
const spec = 'name "toy"\nabout "Fixture CLI"\nflag "--debug" help="Debug"\ncmd "run" {\n help "Run"\n flag "--force" help="Force"\n}\n';
const receipts = [];
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const codes = (r) => r.data.findings.map((f) => f.code);

function run(verb, path, flags = []) {
  const args = [cli, 'skill', verb, '--path', path, ...flags, '--json'];
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 30_000 });
  assert.ifError(r.error);
  const data = JSON.parse(r.stdout);
  receipts.push({ argv: [process.execPath, ...args], exit: r.status, stdout: data, stderr: r.stderr });
  assert.equal(r.status, data.exit);
  return { status: r.status, data };
}

function snapshot(path) {
  const state = {};
  function visit(p, relative) {
    const s = lstatSync(p);
    const entry = { mode: s.mode, mtime: s.mtimeMs, ctime: s.ctimeMs };
    state[relative] = entry;
    if (s.isSymbolicLink()) entry.link = readlinkSync(p);
    else if (s.isDirectory()) for (const child of readdirSync(p).sort()) visit(join(p, child), `${relative}/${child}`);
    else {
      try { entry.sha256 = sha(readFileSync(p)); }
      catch (e) { if (e.code !== 'EACCES') throw e; entry.unreadable = true; }
    }
  }
  visit(path, '.');
  return state;
}

function fixture(t) {
  const dir = mkdtempSync(join(process.env.TMPDIR, 'flume-126-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'skills', 'toy');
  mkdirSync(path, { recursive: true });
  const skill = join(path, 'SKILL.md');
  const usage = join(path, 'usage.kdl');
  writeFileSync(skill, original);
  writeFileSync(usage, spec);
  return { dir, path, skill, usage };
}

function outside(bytes) {
  const a = Buffer.from(start), b = Buffer.from(end);
  assert.equal(bytes.indexOf(a), bytes.lastIndexOf(a));
  assert.equal(bytes.indexOf(b), bytes.lastIndexOf(b));
  assert.ok(bytes.indexOf(a) >= 0 && bytes.indexOf(a) < bytes.indexOf(b));
  return [bytes.subarray(0, bytes.indexOf(a) + a.length), bytes.subarray(bytes.indexOf(b))];
}

function unchanged(f, path, code, status = 3, flags = []) {
  const before = snapshot(f.dir);
  const r = run('commands', path, flags);
  assert.equal(r.status, status, JSON.stringify(r.data));
  assert.ok(codes(r).includes(code), JSON.stringify(r.data));
  assert.deepEqual(snapshot(f.dir), before, `Refusal/skip wrote fixture: ${code}`);
  return r;
}

test('real hub: native parity, valid parsing, generated block readback and disclosed lint baseline', (t) => {
  const before = snapshot(hub);
  const f = fixture(t);
  const capture = join(f.dir, 'native.kdl');
  const fd = openSync(capture, 'w');
  let live;
  try {
    live = spawnSync(process.execPath, [join(root, 'packages/flume-hr/dist/index.js'), '--usage-spec'],
      { stdio: ['ignore', fd, 'pipe'] });
  } finally { closeSync(fd); }
  assert.equal(live.status, 0, live.stderr?.toString());
  assert.deepEqual(readFileSync(join(hub, 'usage.kdl')), readFileSync(capture));
  outside(readFileSync(join(hub, 'SKILL.md')));
  const dry = run('commands', hub, ['--dry-run']);
  assert.equal(dry.status, 0);
  assert.equal(dry.data.data.changed, false);
  const lint = run('lint', hub);
  assert.equal(lint.status, 3);
  assert.deepEqual(codes(lint).sort(), ['E_HUB_COUNT', 'E_HUB_FRONTMATTER', 'W_HUB_PROVENANCE', 'W_HUB_SIZE'].sort());
  assert.deepEqual(snapshot(hub), before);
});

test('real CLI: dry run is read-only, generation preserves outside bytes, repeat is byte-identical', (t) => {
  const f = fixture(t);
  const before = snapshot(f.dir);
  const dry = run('commands', f.path, ['--dry-run']);
  assert.equal(dry.status, 0);
  assert.equal(dry.data.data.changed, true);
  assert.deepEqual(snapshot(f.dir), before);
  const outsideBefore = outside(readFileSync(f.skill));
  const first = run('commands', f.path);
  assert.equal(first.status, 0);
  assert.equal(first.data.data.changed, true);
  const generated = readFileSync(f.skill);
  assert.deepEqual(outside(generated), outsideBefore);
  assert.match(generated.toString(), /`toy run`.*`--force`/);
  assert.match(generated.toString(), /`toy`.*`--debug`/);
  const after = snapshot(f.dir);
  const second = run('commands', f.path);
  assert.equal(second.status, 0);
  assert.equal(second.data.data.changed, false);
  assert.deepEqual(readFileSync(f.skill), generated);
  assert.deepEqual(snapshot(f.dir), after);
  assert.equal(run('lint', f.path).status, 0);
});

test('command and flag drift exits 6; regen clears drift; independent errors retain exit 3', (t) => {
  const f = fixture(t);
  assert.equal(run('commands', f.path).status, 0);
  writeFileSync(f.usage, spec.replace('cmd "run"', 'cmd "launch"').replace('"--force"', '"--hard"'));
  let lint = run('lint', f.path);
  assert.equal(lint.status, 6);
  assert.deepEqual(codes(lint), ['W_HUB_COMMANDS_DRIFT']);
  assert.equal(run('commands', f.path).status, 0);
  assert.match(readFileSync(f.skill, 'utf8'), /`toy launch`.*`--hard`/);
  lint = run('lint', f.path);
  assert.equal(lint.status, 0);
  assert.deepEqual(codes(lint), []);
  writeFileSync(f.usage, spec);
  writeFileSync(f.skill, `${readFileSync(f.skill, 'utf8')}\n[absent](references/absent.md)\n`);
  lint = run('lint', f.path);
  assert.equal(lint.status, 3);
  assert.deepEqual(codes(lint).sort(), ['E_HUB_REFERENCE_MISSING', 'W_HUB_COMMANDS_DRIFT']);
  assert.equal(run('commands', f.path).status, 0);
  lint = run('lint', f.path);
  assert.equal(lint.status, 3);
  assert.deepEqual(codes(lint), ['E_HUB_REFERENCE_MISSING']);
});

test('missing spec skips; invalid and genuinely unreadable specs refuse without mutation', (t) => {
  const f = fixture(t);
  rmSync(f.usage);
  for (const flags of [[], ['--dry-run']]) {
    const missing = unchanged(f, f.path, 'I_HUB_COMMANDS_SPEC_MISSING', 0, flags);
    assert.equal(missing.data.data.skipped, true);
  }
  writeFileSync(f.usage, 'name "toy"\ncmd "broken" {\n');
  for (const flags of [[], ['--dry-run']]) unchanged(f, f.path, 'E_HUB_COMMANDS_SPEC_INVALID', 3, flags);
  writeFileSync(f.usage, spec);
  chmodSync(f.usage, 0);
  try {
    assert.throws(() => readFileSync(f.usage), { code: 'EACCES' });
    for (const flags of [[], ['--dry-run']]) unchanged(f, f.path, 'E_HUB_COMMANDS_SPEC_INVALID', 3, flags);
  } finally { chmodSync(f.usage, 0o600); }
});

for (const [name, text] of [
  ['missing both', original.replace(start, '').replace(end, '')],
  ['missing start', original.replace(start, '')],
  ['missing end', original.replace(end, '')],
  ['duplicate start', `${original}${start}\n`],
  ['duplicate end', `${original}${end}\n`],
  ['reversed', original.replace(start, 'PLACEHOLDER').replace(end, start).replace('PLACEHOLDER', end)],
]) test(`markers: ${name} refuse without mutation`, (t) => {
  const f = fixture(t);
  writeFileSync(f.skill, text);
  for (const flags of [[], ['--dry-run']]) unchanged(f, f.path, 'E_HUB_COMMANDS_MARKERS', 3, flags);
});

for (const dangling of [false, true]) {
  for (const kind of ['hub', 'ancestor', 'SKILL.md', 'usage.kdl']) {
    test(`symlink: ${kind}, dangling=${dangling}, refuses without target effects`, (t) => {
      const f = fixture(t);
      let path = f.path;
      if (kind === 'hub' || kind === 'ancestor') {
        const alias = join(f.dir, 'alias');
        symlinkSync(dangling ? join(f.dir, 'absent') : kind === 'hub' ? f.path : join(f.dir, 'skills'), alias, 'dir');
        path = kind === 'hub' ? alias : join(alias, 'toy');
      } else {
        const target = join(f.dir, `external-${kind}`);
        if (!dangling) writeFileSync(target, readFileSync(join(f.path, kind)));
        rmSync(join(f.path, kind));
        symlinkSync(target, join(f.path, kind));
      }
      const code = kind === 'usage.kdl' ? 'E_HUB_COMMANDS_SPEC_INVALID'
        : kind === 'SKILL.md' ? 'E_HUB_COMMANDS_MARKERS' : 'E_HUB_COMMANDS_IO';
      for (const flags of [[], ['--dry-run']]) unchanged(f, path, code, 3, flags);
    });
  }
}

process.on('exit', () => {
  if (process.env.FLUME_126_RECEIPTS) writeFileSync(process.env.FLUME_126_RECEIPTS, `${JSON.stringify(receipts, null, 2)}\n`);
});
