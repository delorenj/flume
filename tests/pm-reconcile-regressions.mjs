// Real built Flume -> canonical Python -> committed Pilot Board, loopback only.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';
const exec = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
const template = process.env.FLUME_RECONCILE_TEMPLATE || join(root, 'templates/hermes-agent/template');
const maybePilot = process.env.PM_RECONCILE_PILOT_ROOT || join(process.env.HOME, 'code/33GOD/pilot');
assert.ok(existsSync(join(maybePilot, 'src/providers/index.js')), 'Pilot source checkout required; no fake capability fallback');
// The runner hands every suite TMPDIR=/tmp; this one works in the checkout's own cache instead.
const scratch = process.env.TMPDIR && !process.env.TMPDIR.startsWith('/tmp') ? process.env.TMPDIR : join(root, 'node_modules/.cache');
mkdirSync(scratch, { recursive: true });
const base = mkdtempSync(join(scratch, 'flume111-resume-'));
const pilot = join(base, 'committed-pilot'); mkdirSync(pilot);
// Test only committed source, never the owner's dirty provider checkout.
const archive = await exec('git', ['-C', maybePilot, 'archive', 'HEAD'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
await new Promise((resolveArchive, reject) => {
  const child = spawn('tar', ['-x', '-C', pilot]);
  child.on('error', reject); child.on('close', code => code === 0 ? resolveArchive() : reject(Error(`tar exit ${code}`)));
  child.stdin.end(archive.stdout);
});
const repo = join(base, "Demo'$(touch PWNED)`touch BACKTICK` space");
const role = join(repo, 'agents/hermes/pm'), fleet = join(base, 'fleet'), bin = join(base, 'bin');
for (const dir of [join(role, '.scripts'), join(fleet, 'profiles/demo-pm'), bin]) mkdirSync(dir, { recursive: true });
for (const file of ['pm-reconcile.py', 'pm-reconcile-pilot.mjs', 'pm-reconcile.prompt.md', 'launch-pass.py']) cpSync(join(template, '.scripts', file), join(role, '.scripts', file));
const cli = join(root, 'packages/flume-hr/dist/index.js');
const quote = s => "'" + s.replaceAll("'", "'\"'\"'") + "'";
writeFileSync(join(bin, 'flume'), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(cli)} "$@"\n`); chmodSync(join(bin, 'flume'), 0o755);
const registryFile = join(fleet, 'agents-registry.yaml');
const agents = {
  'demo-pm': { role: 'pm', project_path: repo, role_dir: role, profile_name: 'demo-pm', plane: { project_id: 'board', scope_default: true, scope_label: ['repo:demo'] }, bloodbank: { enabled: true, gateway_scope: 'fleet', target_agent_id: 'demo-pm' } },
  'else-pm': { role: 'pm', project_path: join(base, 'else'), profile_name: 'else-pm', plane: { project_id: 'board', scope_label: ['repo:else'] }, bloodbank: { gateway_scope: 'fleet', target_agent_id: 'else-pm' } },
};
const saveRegistry = () => writeFileSync(registryFile, YAML.stringify({ agents })); saveRegistry();
const policyFile = join(role, 'role.yaml');
const policy = { role: 'pm', plane: { identifier: '33GOD' }, reconcile: { enabled: true, scopes: {} } };
const savePolicy = () => writeFileSync(policyFile, YAML.stringify(policy)); savePolicy();
const env = { PATH: `${bin}:${process.env.PATH}`, HOME: base, TMPDIR: base, PYTHONDONTWRITEBYTECODE: '1',
  HERMES_FLEET_HOME: fleet, HERMES_AGENTS_REGISTRY: registryFile, PM_RECONCILE_PILOT_ROOT: pilot,
  PILOT_CONFIG_DIR: join(base, 'pilot-config'), PLANE_API_KEY: 'loopback-only', PILOT_READ_ONLY: '1',
  // Requests are counted on the wire below, so Pilot's own read caches stay off.
  PLANE_META_CACHE_TTL_S: '0', PLANE_RECENT_CACHE_TTL_S: '0', PLANE_RELATIONS_CACHE_TTL_S: '0' };
let requests = [], mode = 'ok';
const states = ['Backlog', 'Todo', 'In Progress', 'Done', 'Cancelled'].map((name, i) => ({ id: `s${i}`, name }));
const labelNames = ['repo:demo', 'repo:else', 'lifecycle:human', 'lifecycle:blocked', 'lifecycle:needs-input', 'agent:failed', 'agent:working', 'lifecycle:triaged'];
const labels = labelNames.map((name, i) => ({ id: `l${i}`, name }));
const item = (n, labelIds = ['l0'], state = 's0') => ({ id: `i${n}`, sequence_id: n, project: 'board', name: `Ticket ${n}`, state, labels: labelIds, priority: 'high', sort_order: n, updated_at: '2026-11-29T00:00:00Z', description_html: '<p>Authorized request must be checked by owner.</p>' });
let issues = [item(1, ['l0', 'l3'], 's2'), item(2, ['l0', 'l4'], 's2'), item(3), item(4, ['l0', 'l2']), item(5, ['l1']), item(6, ['l0', 'l6']), ...Array.from({ length: 8 }, (_, i) => item(i + 7))];
let comments = [{ id: 'c1', actor_id: 'native-owner', comment_html: '<p>answer</p>' }];
let sinkHits = [], outsideHits = [], chainHits = [], redirectCode = 302;
const sink = createServer((req, res) => {
  sinkHits.push({ url: req.url, credential: req.headers['x-api-key'] !== undefined });
  res.setHeader('content-type', 'application/json'); res.end('[]');
});
await new Promise(r => sink.listen(0, '127.0.0.1', r));
const sinkEndpoint = `http://127.0.0.1:${sink.address().port}/OUTSIDE-BOARD`;
const server = createServer((req, res) => {
  requests.push({ method: req.method, url: req.url });
  assert.equal(req.method, 'GET', 'NO mutation transport');
  if (req.url === '/OUTSIDE-BOARD') {
    outsideHits.push({ credential: req.headers['x-api-key'] !== undefined });
    return res.end('[]');
  }
  if (req.url.endsWith('/redirect-next/')) {
    chainHits.push({ credential: req.headers['x-api-key'] !== undefined });
    res.writeHead(302, { location: sinkEndpoint }); return res.end();
  }
  if (req.url.endsWith('/issues/') && mode.startsWith('redirect-')) {
    const location = mode === 'redirect-cross' ? sinkEndpoint : mode === 'redirect-outside' ? '/OUTSIDE-BOARD' : '/api/v1/workspaces/test/projects/board/redirect-next/';
    res.writeHead(redirectCode, { location }); return res.end();
  }
  if (mode === '429') { res.writeHead(429); return res.end('{}'); }
  if (mode === 'invalid') return res.end('not json');
  if (mode === 'timeout') return;
  const url = new URL(req.url, 'http://localhost');
  let data;
  if (url.pathname.endsWith('/states/')) data = states;
  else if (url.pathname.endsWith('/labels/')) data = labels;
  else if (url.pathname.endsWith('/issues/')) data = mode === 'paging' ? { results: issues, next: url.href } : mode === 'budget' ? { results: [], next: `http://${req.headers.host}${url.pathname}?page=${Number(url.searchParams.get('page') || 0) + 1}` } : mode === 'rows' ? Array.from({ length: 5001 }, (_, i) => item(i + 1)) : issues;
  else if (url.pathname.endsWith('/comments/')) {
    data = comments;
    if (mode === 'race') issues.find(i => i.id === 'i3').labels.push('l2');
  }
  else if (url.pathname.endsWith('/relations/')) data = { blocked_by: [{ project_id: 'board', issue_id: 'dep' }] };
  else data = issues.find(i => url.pathname.endsWith(`/issues/${i.id}/`));
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data ?? {}));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const endpoint = `http://127.0.0.1:${server.address().port}`; env.PLANE_BASE = endpoint;
writeFileSync(join(repo, '.project.json'), JSON.stringify({ ticket_provider: { type: 'plane', workspace: 'test', board_id: 'board', identifier: '33GOD' } }));
const run = async (args, expected = 0) => {
  try { const r = await exec(process.execPath, [cli, 'reconcile', ...args, '--json'], { cwd: repo, env, timeout: 35000 }); assert.equal(expected, 0); return JSON.parse(r.stdout); }
  catch (error) { if (error.code !== expected) throw error; return JSON.parse(error.stdout); }
};
const py = async (args, expected = 0) => {
  try { const r = await exec('python3', [join(role, '.scripts/pm-reconcile.py'), ...args, '--repo', repo, '--employee', 'demo-pm'], { cwd: repo, env, timeout: 30000 }); assert.equal(expected, 0); return r.stdout; }
  catch (error) { if (error.code !== expected) throw error; return error.stdout; }
};
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log(`PASS ${name}`); };
try {
  await check('digit-leading board, exact owning scope, no shared unlabeled intake', async () => {
    assert.deepEqual((await run(['authority', repo])).scopes, ['repo:demo']);
    assert.equal((await run(['route', repo, '--labels', '["repo:demo"]'])).ok, true);
    assert.equal((await run(['route', repo, '--labels', '["repo:else"]'], 1)).ok, false);
    assert.equal((await run(['route', repo, '--labels', '["Repo:demo"]'], 1)).ok, false);
    assert.equal((await run(['route', repo, '--labels', '[]'], 1)).ok, false);
    assert.equal((await run(['route', repo, '--labels', '["repo:demo","repo:else"]'], 1)).ok, false);
  });
  await check('per-scope disabled preserved and all inactive forms refuse without reads', async () => {
    const before = requests.length;
    policy.reconcile.scopes['repo:demo'] = false; savePolicy();
    assert.equal((await run(['authority', repo], 1)).ok, false);
    delete policy.reconcile.scopes['repo:demo']; savePolicy();
    const original = structuredClone(agents['demo-pm']);
    for (const form of [{ status: ' RETIRED ' }, { employment: 'suspended' }, { employment: 'offboarded' }, { retired: true }, { retired_at: 123 }, { bloodbank: { enabled: null } }]) {
      agents['demo-pm'] = { ...original, ...form }; saveRegistry();
      assert.equal((await run(['authority', repo], 1)).ok, false);
    }
    agents['demo-pm'] = original; saveRegistry();
    policy.reconcile.enabled = false; savePolicy();
    assert.equal((await run(['observe', repo], 1)).ok, false);
    policy.reconcile.enabled = true; savePolicy();
    assert.equal(requests.length, before);
  });
  await check('real Pilot observation preserves holds and routes independent Backlog', async () => {
    const result = (await run(['observe', repo])).observation;
    assert.equal(result.status, 'observation_only');
    assert.equal(result.automatic_writes, 'disabled');
    assert.match(result.records.find(r => r.ref === '33GOD-1').reason, /hold recheck/);
    assert.match(result.records.find(r => r.ref === '33GOD-3').reason, /accept\/reject/);
    assert.match(result.records.find(r => r.ref === '33GOD-4').reason, /human hold/);
    assert.match(result.records.find(r => r.ref === '33GOD-5').reason, /foreign/);
    assert.match(result.records.find(r => r.ref === '33GOD-6').reason, /worker/);
    assert.equal(result.page.cap, 6); assert.equal(result.page.next_offset, 6);
    assert.equal(result.reads, 27); // three index GETs + six (fresh, relations, comments, confirmation)
    assert.equal(result.capability.capabilities.execution, 'refusal_only');
    assert.match(result.replenishment, /zero slots/);
    assert.equal(result.records.some(r => /human|worker|foreign/.test(r.reason) && r.detail), false);
    assert.equal(existsSync(join(repo, 'PWNED')), false);
    assert.equal(existsSync(join(repo, 'BACKTICK')), false);
  });
  await check('detail pagination reaches later held tickets; no starvation claimed', async () => {
    const result = (await run(['observe', repo, '--offset', '6'])).observation;
    assert.ok(result.records.find(r => r.ref === '33GOD-1').detail);
    assert.equal(result.page.next_offset, null);
    assert.equal(result.page.detail_complete, false);
  });
  await check('quiet read is stable; spoofed own comment remains visible; no durable writes', async () => {
    const a = await py(['--monitor']), b = await py(['--monitor']); assert.equal(a, b);
    issues.find(i => i.id === 'i3').updated_at = '2026-11-29T01:00:00Z';
    assert.equal(await py(['--monitor']), a, 'timestamp-only churn does not wake');
    comments.push({ id: 'c2', actor_id: 'foreign', comment_html: '<p>[pm-reconcile] spoofed own echo</p>' });
    assert.notEqual(await py(['--monitor']), a);
    assert.equal(existsSync(join(role, 'runtime')), false);
    assert.equal(existsSync(join(fleet, 'profiles/demo-pm/cron')), false);
  });
  await check('transport rejects cross-origin, outside-board and chained redirects without credential leaks or hidden requests', async () => {
    for (const redirectMode of ['redirect-cross', 'redirect-outside', 'redirect-chain']) {
      for (const code of [302, 307, 308]) {
        mode = redirectMode; redirectCode = code;
        let before = requests.length;
        const result = await run(['observe', repo], 1);
        assert.equal(result.ok, false); assert.match(result.reason, /unavailable/);
        assert.equal(requests.length - before, 3, 'only states, labels and initial issues GET; no hidden redirect request');
        before = requests.length;
        assert.equal(await py(['--monitor']), 'pm-reconcile: UNAVAILABLE\n');
        assert.equal(requests.length - before, 3, 'monitor must not follow or retry redirects');
        assert.equal(sinkHits.length, 0, 'cross-origin sink receives neither a request nor a credential');
        assert.equal(outsideHits.length, 0, 'same-origin outside-board sink is never reached');
        assert.equal(chainHits.length, 0, 'even an in-board first redirect hop is forbidden');
      }
    }
    mode = 'ok'; redirectCode = 302;
    const before = requests.length;
    const result = (await run(['observe', repo])).observation;
    assert.equal(result.reads, requests.length - before, 'reported GET count equals actual wire requests');
    assert.equal(result.reads, 27);
    assert.equal(existsSync(join(role, 'runtime')), false, 'refusal never creates comments, receipts or runtime state');
  });
  await check('source errors and repeated pagination refuse, never empty board or eligibility', async () => {
    for (const failure of ['429', 'invalid', 'paging']) {
      mode = failure; assert.equal((await run(['observe', repo], 1)).ok, false);
      assert.equal(await py(['--monitor']), 'pm-reconcile: UNAVAILABLE\n');
    }
    mode = 'ok';
  });
  await check('provider read, row and human-race bounds fail closed', async () => {
    let before = requests.length; mode = 'budget';
    assert.equal((await run(['observe', repo], 1)).ok, false);
    assert.equal(requests.length - before, 32, 'budget enforced across real Pilot pagination');
    mode = 'rows'; assert.equal((await run(['observe', repo], 1)).ok, false);
    mode = 'race'; assert.equal((await run(['observe', repo], 1)).ok, false);
    issues.find(i => i.id === 'i3').labels = ['l0']; mode = 'timeout';
    const start = Date.now(); assert.equal((await run(['observe', repo], 1)).ok, false);
    assert.ok(Date.now() - start < 10000, 'request timeout bounded'); mode = 'ok';
  });
  await check('multiple scopes preserve a disabled neighbor and actual selected owner', async () => {
    const original = structuredClone(agents['demo-pm']);
    agents['demo-pm'].plane.scope_label.push('repo:second');
    labels.push({ id: 'second', name: 'repo:second' });
    issues.push(item(90, ['second']));
    policy.reconcile.scopes['repo:second'] = false; savePolicy(); saveRegistry();
    assert.deepEqual((await run(['authority', repo])).scopes, ['repo:demo']);
    const result = (await run(['observe', repo])).observation;
    assert.match(result.records.find(r => r.ref === '33GOD-90').reason, /foreign/);
    // A non-repo routing label can select another registered claimant too.
    agents['else-pm'].plane.scope_label.push('route:other'); agents['demo-pm'].plane.scope_default = false;
    agents['else-pm'].plane.scope_default = true; labels.push({ id: 'other', name: 'route:other' });
    issues.push(item(91, ['l0', 'other'])); saveRegistry();
    assert.equal((await run(['route', repo, '--labels', '["repo:demo","route:other"]'], 1)).ok, false);
    assert.match((await run(['observe', repo])).observation.records.find(r => r.ref === '33GOD-91').reason, /selected owner/);
    agents['demo-pm'] = original; agents['else-pm'].plane.scope_label.pop(); delete agents['else-pm'].plane.scope_default;
    labels.splice(-2); issues.splice(-2); delete policy.reconcile.scopes['repo:second']; savePolicy(); saveRegistry();
  });
  await check('develop launch polish read through current canonical mode reader', async () => {
    for (const value of ['develop', 'launch', 'polish', 'live']) {
      writeFileSync(join(repo, '.launch.yaml'), `mode: ${value}\n`);
      assert.equal((await run(['observe', repo])).observation.mode.mode, value);
    }
    writeFileSync(join(repo, '.launch.yaml'), 'mode: nonsense\n');
    assert.equal((await run(['observe', repo], 1)).ok, false);
    rmSync(join(repo, '.launch.yaml'));
  });
  await check('real PX-34 capabilities and valid proposal refuse with zero transport', async () => {
    const before = requests.length;
    const caps = JSON.parse(await py(['--protected', 'capabilities']));
    assert.equal(caps.capabilities.schema, 'pilot/protected-pm-capabilities@1');
    assert.equal(caps.capabilities.execution, 'refusal_only');
    assert.equal(caps.capabilities.deployment, 'unknown');
    assert.ok(Object.values(caps.capabilities.guarantees).every(v => v === 'unknown'));
    const proposal = { operation_id: 'flume111-native-contract', target: { ticket_id: 'i3' }, payload: { state: 's1', labels: { add: ['l7'], remove: [] }, comment: 'proposed owning PM disposition' }, guards: { expected_revision: 'not-provider-attestation', human_hold_absent: true, lease_fence: { authority: 'demo-pm', scope: 'board:repo:demo', epoch: '1' } } };
    const file = join(base, 'proposal.json'); writeFileSync(file, JSON.stringify(proposal));
    const receipt = JSON.parse(await py(['--protected', file])).receipt;
    assert.equal(receipt.code, 'protected_pm_unavailable');
    assert.equal(receipt.attempted, false); assert.deepEqual(receipt.attempts, []);
    assert.equal(receipt.effects, 'none'); assert.equal(receipt.effects_scope, 'this_invocation_only');
    assert.equal(receipt.prior_outcome, 'unknown'); assert.equal(receipt.retry, 'do_not_send');
    assert.deepEqual(receipt.required_capabilities, ['atomic_expected_revision', 'atomic_human_hold_absence', 'atomic_state_labels_comment', 'bound_operation_identity', 'lost_response_reconciliation', 'commit_time_lease_fencing']);
    assert.deepEqual(receipt.missing_capabilities.map(v => v.name), receipt.required_capabilities);
    assert.equal(requests.length, before);
    assert.match(await py(['--apply', file], 2), /REFUSED/);
    assert.equal(requests.length, before);
  });
  await check('real Board seam spy traps fallback, malformed requests and replay', async () => {
    const { openBoard } = await import(pathToFileURL(join(pilot, 'src/providers/index.js')));
    const { consume } = await import(pathToFileURL(join(template, '.scripts/pm-reconcile-pilot.mjs')));
    let calls = 0;
    class Spy { constructor() {} request() { calls++; throw Error('forbidden'); } }
    const board = openBoard({ base: endpoint, workspace: 'test', board: 'board' }, Spy);
    for (const name of ['move', 'edit', 'comment', 'ensureLabel']) board[name] = () => { calls++; throw Error('fallback'); };
    const bad = await consume(board, {});
    assert.equal(bad.receipt.code, 'protected_pm_invalid_request');
    const request = { operation_id: 'same', target: { ticket_id: 'i3' }, payload: { comment: 'proposed' }, guards: { expected_revision: 'opaque', human_hold_absent: true } };
    const [a, b] = await Promise.all([consume(board, request), consume(board, request)]);
    assert.deepEqual(a, b); assert.equal(calls, 0);
    assert.equal(a.receipt.operation.binding, 'client_only_not_provider_enforced');
    const future = await consume({ protectedPM: { capabilities: () => ({ execution: 'supported' }), mutate: () => { calls++; throw Error('future writer must stay disabled'); } } }, request);
    assert.equal(future.receipt.attempted, false); assert.equal(calls, 0);
  });
  await check('no runtime installer or protected writer command is exposed', async () => {
    try { await exec(process.execPath, [cli, 'reconcile', 'install', repo, '--apply'], { env }); assert.fail('must refuse'); }
    catch (error) { assert.notEqual(error.code, 0); }
    assert.ok(requests.every(r => r.method === 'GET'));
  });
} finally { await Promise.all([new Promise(r => server.close(r)), new Promise(r => sink.close(r))]); rmSync(base, { recursive: true, force: true }); }
console.log(`${checks} FLUME-111 current-main integration checks passed; offline refusal/observation only`);
