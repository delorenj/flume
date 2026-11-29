import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, openSync, closeSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

const root = new URL('../packages/flume-hr/dist/index.js', import.meta.url).pathname;
const usage = process.env.USAGE_BIN || 'usage';

function captureNative(path) {
  // The CLI exits immediately after writing. A regular fd avoids pipe truncation.
  const fd = openSync(path, 'w');
  try { execFileSync(process.execPath, [root, '--usage-spec'], { stdio: ['ignore', fd, 'pipe'] }); }
  finally { closeSync(fd); }
  return readFileSync(path);
}

test('committed workforce usage spec stays byte-identical to fresh native emission', () => {
  const hub = new URL('../skills/agent-fleet-operations/', import.meta.url);
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'flume-parity-'));
  try {
    const native = captureNative(join(dir, 'usage.kdl'));
    assert.deepEqual(readFileSync(new URL('usage.kdl', hub)), native,
      'Rebuild, redirect flume --usage-spec into the hub usage.kdl, then regenerate with Skillex.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const text = readFileSync(new URL('SKILL.md', hub), 'utf8');
  const start = '<!-- skillex:commands:start -->';
  const end = '<!-- skillex:commands:end -->';
  assert.equal(text.split(start).length, 2);
  assert.equal(text.split(end).length, 2);
  assert.ok(text.indexOf(start) < text.indexOf(end));
  assert.ok(text.slice(text.indexOf(start) + start.length, text.indexOf(end)).trim());
});

test('flume emits real-parser-compatible usage KDL from its Commander tree', () => {
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'flume-usage-'));
  try {
    const path = join(dir, 'flume.usage.kdl');
    const spec = captureNative(path).toString('utf8');
    execFileSync(usage, ['lint', '-q', path]);
    const json = JSON.parse(execFileSync(usage, ['generate', 'json', '-f', path], { encoding: 'utf8' }));
    assert.match(spec, /^name flume$/m);
    assert.match(spec, /^cmd hire /m);
    assert.match(spec, /^cmd roster /m);
    assert.ok(json);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
