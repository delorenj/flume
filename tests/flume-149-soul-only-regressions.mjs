import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { buildSync } from 'esbuild';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const cli = join(root, 'packages/flume-hr/dist/index.js');
const work = fs.mkdtempSync(join(process.env.TMPDIR, 'flume149-soul-'));
const put = (p, text) => { fs.mkdirSync(dirname(p), {recursive:true}); fs.writeFileSync(p, text); };
const snapshot = p => {
  const s = fs.lstatSync(p);
  if (s.isSymbolicLink()) return {link:fs.readlinkSync(p)};
  if (s.isDirectory()) return Object.fromEntries(fs.readdirSync(p).sort().map(n=>[n,snapshot(join(p,n))]));
  return {bytes:fs.readFileSync(p).toString('base64'),mode:s.mode};
};
function fixture(name, named = false) {
  const dir=join(work,name), repo=join(dir,'repo'), home=join(dir,'home'), role=join(repo,'agents/hermes/pm');
  fs.mkdirSync(role,{recursive:true});
  put(join(repo,'.project.json'),JSON.stringify({project_id:'demo',repo_path:repo,agents:{'demo-pm':{role:'pm',role_dir:'agents/hermes/pm',provisioning_state:'provisioned'}}}));
  put(join(role,'role.yaml'),YAML.stringify({repo:'demo',role:'pm',agent_id:'demo-pm',profile:'demo-pm',display_name:'Demo',purpose:'Preserve purpose',soul_tone:'direct',template_rev:'keep-me',...(named?{identity:{name:'grolf',recall_banks:['agent-demo-pm']}}:{})}));
  const old='<!-- Composed by flume from roles/pm.md. -->\n## Identity\n## Tone\n## Role-specific behavior\nOld prose\n';
  put(join(role,'SOUL.md'),old); put(join(role,'runtime/SOUL.md'),old);
  fs.chmodSync(join(role,'SOUL.md'),0o640); fs.chmodSync(join(role,'runtime/SOUL.md'),0o600);
  for(const [p,text] of Object.entries({'.scripts/lifecycle.sh':'obsolete local\n','.scripts/sentinel.prompt.md':'sentinel\n','.scripts/local.sh':'modified\n','hermes':'wrapper\n','.gitignore':'runtime/\n','runtime/profile.yaml':'operator: yes\n','runtime/state.db':'state\n'})) put(join(role,p),text);
  put(join(repo,'agents/hermes/other/role.yaml'),'role: contributor\nagent_id: other\n');
  put(join(repo,'agents/hermes/other/SOUL.md'),'unrelated employee\n');
  put(join(home,'.hermes/agents-registry.yaml'),'registry unchanged\n');
  const profile=join(home,'.hermes/profiles/demo-pm');fs.mkdirSync(profile,{recursive:true});fs.symlinkSync(join(role,'runtime/SOUL.md'),join(profile,'SOUL.md'));
  const env={...process.env,HOME:home,HERMES_FLEET_HOME:join(home,'.hermes'),HERMES_AGENTS_REGISTRY:join(home,'.hermes/agents-registry.yaml'),HERMES_FLEET_REGISTRY_FILE:join(home,'.hermes/agents-registry.yaml'),HERMES_FLEET_ENV:join(dir,'none'),HERMES_TEMPLATE_CONFIG:join(dir,'none'),FLUME_HOST_OVERLAY:'none',PJ_PROJECT_REGISTRY:join(dir,'none'),GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_SYSTEM:'/dev/null'};
  delete env.FLUME_SCAFFOLD_SOUL_ONLY; delete env.FLUME_SCAFFOLD_SCRIPTS_ONLY;
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:repo,env,encoding:'utf8',timeout:30000});
  const command=(...args)=>{const r=run('remediate','hermes.pm-scaffold',repo,'--agent','demo-pm','--soul-only','--json',...args);assert.ok(r.stdout,r.stderr);return {exit:r.status,...JSON.parse(r.stdout)};};
  return {dir,repo,home,role,profile,env,run,command};
}
try {
  for(const named of [false,true]) {
    const f=fixture(`normal-${named}`,named), before=snapshot(f.dir), preview=f.command('--dry-run');
    assert.equal(preview.exit,0,JSON.stringify(preview));assert.equal(preview.results[0].status,'applied');assert.deepEqual(snapshot(f.dir),before);
    const expected=[join(f.role,'SOUL.md'),join(f.role,'runtime/SOUL.md')];assert.deepEqual(preview.changedFiles,expected);
    const apply=f.command();assert.deepEqual(apply.changedFiles,expected);assert.equal(apply.exit,0,JSON.stringify(apply));
    const after=snapshot(f.dir);for(const p of ['SOUL.md','runtime/SOUL.md']) { const parts=p.split('/');let a=after.repo.agents.hermes.pm,b=before.repo.agents.hermes.pm;for(const part of parts){a=a[part];b=b[part];} assert.equal(a.mode,b.mode);a.bytes=b.bytes; }
    assert.deepEqual(after,before);const soul=fs.readFileSync(join(f.profile,'SOUL.md'),'utf8');
    assert.match(soul,/Preserve purpose/);assert.match(soul,/reversible/i);if(named)assert.match(soul,/agent-grolf/);
    assert.equal(fs.readFileSync(join(f.role,'SOUL.md'),'utf8'),soul);
    assert.equal(f.command('--dry-run').results[0].status,'noop');
    const alias=f.run('migrate','hermes.pm-scaffold',f.repo,'--agent','demo-pm','--soul-only','--dry-run','--json');assert.equal(alias.status,0,alias.stderr);assert.equal(JSON.parse(alias.stdout).results[0].status,'noop');
  }
  for(const which of ['tracked','runtime','mixed','unsafe-target','unsafe-parent','hardlink','bad-identity','retired','missing-role']) {
    const f=fixture(which), tracked=join(f.role,'SOUL.md'), runtime=join(f.role,'runtime/SOUL.md');
    if(which==='tracked'||which==='mixed') put(tracked,'Authored tracked persona\n');
    if(which==='runtime') put(runtime,'Authored runtime persona\n');
    if(which==='unsafe-target') {fs.unlinkSync(runtime);fs.symlinkSync(tracked,runtime);}
    if(which==='unsafe-parent') {fs.renameSync(join(f.role,'runtime'),join(f.dir,'outside'));fs.symlinkSync(join(f.dir,'outside'),join(f.role,'runtime'));}
    if(which==='hardlink') {fs.unlinkSync(runtime);fs.linkSync(tracked,runtime);}
    if(which==='bad-identity') put(join(f.role,'role.yaml'),fs.readFileSync(join(f.role,'role.yaml'),'utf8')+'identity:\n  name: demo-pm\n');
    if(which==='retired'||which==='missing-role') {
      const roleName=which==='retired'?'em':'nonexistent-role';
      put(join(f.role,'role.yaml'),fs.readFileSync(join(f.role,'role.yaml'),'utf8').replace('role: pm',`role: ${roleName}`));
      const project=JSON.parse(fs.readFileSync(join(f.repo,'.project.json'),'utf8'));project.agents['demo-pm'].role=roleName;put(join(f.repo,'.project.json'),JSON.stringify(project));
    }
    const before=snapshot(f.dir), result=f.command();assert.notEqual(result.exit,0,which);assert.ok(['blocked','partial'].includes(result.results[0].status),which);assert.deepEqual(result.changedFiles,[],which);assert.deepEqual(snapshot(f.dir),before,which);
  }
  for (const kind of ['undeclared','empty-agents','missing-agents','malformed','unprovisioned','missing-state','invalid-state','duplicate-owner','mixed-selection']) {
    const s=fixture(`selection-${kind}`), path=join(s.repo,'.project.json');
    const project=JSON.parse(fs.readFileSync(path,'utf8'));
    if(kind==='undeclared') project.agents={'other-pm':{role:'pm',role_dir:'agents/hermes/other',provisioning_state:'provisioned'}};
    if(kind==='empty-agents') project.agents={};
    if(kind==='missing-agents') delete project.agents;
    if(kind==='unprovisioned') project.agents['demo-pm'].provisioning_state='unprovisioned';
    if(kind==='missing-state') delete project.agents['demo-pm'].provisioning_state;
    if(kind==='invalid-state') project.agents['demo-pm'].provisioning_state=['provisioned'];
    if(kind==='duplicate-owner') project.agents['other-pm']={role:'pm',role_dir:'agents/hermes/pm',provisioning_state:'provisioned'};
    if(kind==='mixed-selection') {
      const other=join(s.repo,'agents/hermes/other');
      put(join(other,'role.yaml'),'repo: demo\nrole: pm\nagent_id: other-pm\nprofile: other-pm\n');
      put(join(other,'SOUL.md'),fs.readFileSync(join(s.role,'SOUL.md')));
      put(join(other,'runtime/SOUL.md'),fs.readFileSync(join(s.role,'runtime/SOUL.md')));
      project.agents['other-pm']={role:'pm',role_dir:'agents/hermes/other',provisioning_state:'unprovisioned'};
    }
    put(path,kind==='malformed'?'{invalid':JSON.stringify(project));
    const before=snapshot(s.dir);
    for(const dry of [true,false]) {
      const args=['remediate','hermes.pm-scaffold',s.repo,...(kind==='mixed-selection'?[]:['--agent','demo-pm']),'--soul-only','--json',...(dry?['--dry-run']:[])];
      const result=s.run(...args);assert.notEqual(result.status,0,kind);const report=JSON.parse(result.stdout);
      assert.equal(report.results[0].status,'blocked',kind);assert.deepEqual(report.changedFiles,[],kind);assert.deepEqual(snapshot(s.dir),before,kind);
    }
  }
  // FLUME-152: a declaration that does not say whether anyone was hired is settled by the fleet registry.
  for(const state of [undefined,'linked','planned','deferred','skipped']) for(const row of ['provisioned','elsewhere','unfinished','retired','none']) {
    const s=fixture(`registry-${state}-${row}`), path=join(s.repo,'.project.json'), project=JSON.parse(fs.readFileSync(path,'utf8'));
    if(state===undefined) delete project.agents['demo-pm'].provisioning_state; else project.agents['demo-pm'].provisioning_state=state;
    put(path,JSON.stringify(project));
    const entry={role:'pm',role_dir:row==='elsewhere'?join(s.dir,'another/agents/hermes/pm'):s.role,...(row==='unfinished'?{}:{provisioned_at:'2026-08-26T19:47:13Z'}),...(row==='retired'?{bloodbank:{enabled:false}}:{})};
    put(join(s.home,'.hermes/agents-registry.yaml'),YAML.stringify({agents:row==='none'?{}:{'demo-pm':entry}}));
    const label=`${state}/${row}`, before=snapshot(s.dir), result=s.command('--dry-run'), works=row==='provisioned'&&(state===undefined||state==='linked');
    assert.equal(result.results[0].status,works?'applied':'blocked',`${label}: ${JSON.stringify(result)}`);
    assert.deepEqual(snapshot(s.dir),before,label);
    if(!works&&(state===undefined||state==='linked')) assert.match(result.results[0].details.join('\n'),/fleet registry/,label);
    if(works) {assert.equal(s.command().exit,0,label);assert.deepEqual(JSON.parse(fs.readFileSync(path,'utf8')),project,`${label}: the declaration is not rewritten`);}
  }
  const duplicate=fixture('no-manifest-duplicate');fs.unlinkSync(join(duplicate.repo,'.project.json'));
  const duplicateRole=join(duplicate.repo,'agents/hermes/other');
  put(join(duplicateRole,'role.yaml'),fs.readFileSync(join(duplicate.role,'role.yaml')));
  put(join(duplicateRole,'SOUL.md'),fs.readFileSync(join(duplicate.role,'SOUL.md')));
  put(join(duplicateRole,'runtime/SOUL.md'),fs.readFileSync(join(duplicate.role,'runtime/SOUL.md')));
  const duplicateBefore=snapshot(duplicate.dir);
  for(const args of [['--dry-run'],[]]) {
    const result=duplicate.command(...args);
    assert.notEqual(result.exit,0);assert.equal(result.results[0].status,'blocked');
    assert.match(result.results[0].details.join('\n'),/multiple role directories claim this employee/);
    assert.deepEqual(result.changedFiles,[]);assert.deepEqual(snapshot(duplicate.dir),duplicateBefore);
  }
  const legacy=fixture('no-manifest-legacy');fs.unlinkSync(join(legacy.repo,'.project.json'));
  const legacyResult=legacy.command();assert.equal(legacyResult.exit,0,JSON.stringify(legacyResult));
  assert.match(legacyResult.results[0].details.join('\n'),/legacy discovery.*ownership is not verified/);
  assert.equal(legacyResult.changedFiles.length,2);
  const absent=fixture('absent');fs.unlinkSync(join(absent.role,'runtime/SOUL.md'));
  const missing=absent.command();assert.deepEqual(missing.changedFiles,[join(absent.role,'SOUL.md')]);assert.equal(fs.existsSync(join(absent.role,'runtime/SOUL.md')),false);assert.match(missing.results[0].details.join('\n'),/absent/);
  // FLUME-147: a PM's SOUL names the domains that serve its project, generated from the project registry.
  {
    const d=fixture('domains'),state=join(d.dir,'registry.json'),port=join(d.dir,'registry.port');
    const publish=(project,domains={})=>fs.writeFileSync(state,JSON.stringify({projects:{demo:project},domains:{
      music:{name:'Music',domain:{specialist:'skrillex',about:'Home music lab and the tools for it: a private list nobody else needs. More.'}},
      art:{name:'Art',domain:{specialist:'bluey',about:`Art: ${Array.from({length:30},(_,i)=>`thing ${i}`).join(', ')}. More.`}},
      phone:{name:'Phone',domain:{specialist:null,about:'Nobody runs this yet.'}},...domains}}));
    publish({repo_path:d.repo,domains:['music','art','phone','ghost']});
    // spawnSync blocks this process, so the registry answers from its own.
    const server=spawn(process.execPath,['-e',`const fs=require("fs");const s=require("http").createServer((q,r)=>{r.setHeader("content-type","application/json");r.end(fs.readFileSync(${JSON.stringify(state)}))});s.listen(0,"127.0.0.1",()=>{fs.writeFileSync(${JSON.stringify(port)}+".tmp",String(s.address().port));fs.renameSync(${JSON.stringify(port)}+".tmp",${JSON.stringify(port)})})`],{stdio:'ignore'});
    try{
      for(let i=0;i<200&&!fs.existsSync(port);i++)await new Promise(done=>setTimeout(done,50));
      const up=`http://127.0.0.1:${fs.readFileSync(port,'utf8')}`,soul=()=>fs.readFileSync(join(d.role,'runtime/SOUL.md'),'utf8');
      const on=(registry,...args)=>{d.env.PJ_PROJECT_REGISTRY=registry;return d.command(...args).results[0].status;};
      const marker='<!-- flume:domain-specialists:start -->',section=()=>soul().slice(soul().indexOf(marker),soul().indexOf('<!-- flume:domain-specialists:end -->'));
      assert.equal(on('http://127.0.0.1:1'),'applied','an unreachable registry never blocks a compose');assert.ok(!soul().includes(marker));
      assert.equal(on(up),'applied');
      assert.ok(section().includes('\n- **Music**: `skrillex`. Home music lab and the tools for it.\n- **Art**: `bluey`. Art: thing 0, '),section());
      assert.ok(section().split('\n').every(line=>line.length<200),'one short line per domain');
      assert.doesNotMatch(section(),/private list|Phone|ghost/u,'the long description stays in the registry; a domain nobody runs is left out');
      assert.match(section(),/bloodbank\.agent\.invocation\.start/u);
      assert.equal(fs.readFileSync(join(d.role,'SOUL.md'),'utf8'),soul());assert.equal(on(up,'--dry-run'),'noop');
      const settled=soul();
      assert.equal(on('http://127.0.0.1:1','--dry-run'),'noop','an outage is not drift');
      publish({repo_path:'/repos/elsewhere',domains:[]});assert.equal(on(up,'--dry-run'),'noop','an unregistered checkout is unknown, not "no domains"');
      assert.equal(soul(),settled);
      publish({repo_path:d.repo,domains:['music']});assert.equal(on(up),'applied');assert.ok(!section().includes('bluey'));
      publish({repo_path:d.repo});assert.equal(on(up),'applied');assert.ok(!soul().includes('domain-specialists'),'a project no domain serves gets no section');
      assert.doesNotMatch(soul(),/\n{3,}/u);
    }finally{server.kill();}
  }
  const f=fixture('flags'), before=snapshot(f.dir);
  for(const args of [ ['remediate','--all','--soul-only','--json'], ['remediate','hermes.runtime-singleton',f.repo,'--soul-only','--json'], ['remediate','hermes.pm-scaffold',f.repo,'--soul-only','--scripts-only','--json'], ['remediate','hermes.pm-scaffold',f.repo,'--agent','nobody','--soul-only','--json'] ]) assert.notEqual(f.run(...args).status,0,JSON.stringify(args));
  assert.deepEqual(snapshot(f.dir),before);
  const entry=join(work,'entry.ts'), bundle=join(root,'node_modules/.cache/flume149-policy-test.mjs');
  put(entry,`export { projectProportionateVerification } from ${JSON.stringify(join(root,'packages/flume-hr/src/parity/rules.ts'))};\n`);
  fs.mkdirSync(dirname(bundle),{recursive:true});
  buildSync({entryPoints:[entry],bundle:true,platform:'node',format:'esm',packages:'external',outfile:bundle,logLevel:'silent',nodePaths:[join(root,'node_modules'),join(root,'packages/flume-hr/node_modules')]});
  const {projectProportionateVerification}=await import(pathToFileURL(bundle).href);
  const policy='proportionate-verification', title='**Proportionate verification, honest handback**';
  const malformedCanonical='## Role-specific behavior\n## Provider gate\n**Prime directives (non-negotiable):**\n- **Evidence over status** a\n- '+title+' one\n- '+title+' two\n';
  assert.throws(()=>projectProportionateVerification('<!-- Composed by flume from roles/pm.md. -->\n'+malformedCanonical,malformedCanonical),/ambiguous/);
  for(const named of [false,true]) {
    const p=fixture(`policy-${named}`,named), full=p.command();assert.equal(full.exit,0,JSON.stringify(full));
    const paths=[join(p.role,'SOUL.md'),join(p.role,'runtime/SOUL.md')];
    const canonical=fs.readFileSync(paths[0],'utf8');
    const directive=canonical.split('\n').filter(line=>line.startsWith(`- ${title}`));assert.equal(directive.length,1);
    const custom=canonical.replace(directive[0]+'\n','').replace('## Handback: clean verified work or a durable checkpoint','## Handback: clean verified work or a durable checkpoint\nCustom reviewed-delivery material must remain unchanged.');
    for(const path of paths)put(path,custom);
    const before=snapshot(p.dir), preview=p.command('--policy',policy,'--dry-run');
    assert.equal(preview.exit,0,JSON.stringify(preview));assert.deepEqual(preview.changedFiles,paths);assert.deepEqual(snapshot(p.dir),before);
    const predicted=projectProportionateVerification(custom,canonical);
    const applied=p.command('--policy',policy);assert.equal(applied.exit,0,JSON.stringify(applied));assert.deepEqual(applied.changedFiles,paths);
    for(const path of paths){const text=fs.readFileSync(path,'utf8');assert.equal(text,predicted);assert.equal(text.replace(directive[0]+'\n',''),custom);assert.match(text,/Custom reviewed-delivery material must remain unchanged/);if(named)assert.match(text,/agent-grolf/);}
    const after=snapshot(p.dir);for(const key of ['SOUL.md','runtime']) { if(key==='SOUL.md')after.repo.agents.hermes.pm[key].bytes=before.repo.agents.hermes.pm[key].bytes; else after.repo.agents.hermes.pm.runtime['SOUL.md'].bytes=before.repo.agents.hermes.pm.runtime['SOUL.md'].bytes; } assert.deepEqual(after,before);
    assert.equal(p.command('--policy',policy,'--dry-run').results[0].status,'noop');
    for(const path of paths)put(path,predicted.replace(directive[0],`- ${title} — old policy.`));
    const old=fs.readFileSync(paths[0],'utf8');assert.equal(p.command('--policy',policy).exit,0);
    assert.equal(fs.readFileSync(paths[0],'utf8').replace(directive[0],`- ${title} — old policy.`),old);
    assert.equal(p.command('--policy',policy).results[0].status,'noop');
  }
  for(const kind of ['duplicate-anchor','missing-anchor','duplicate-directive','wrong-section','no-marker','multiline','non-pm']) {
    const p=fixture(`policy-refusal-${kind}`);assert.equal(p.command().exit,0);const tracked=join(p.role,'SOUL.md'),runtime=join(p.role,'runtime/SOUL.md');
    let text=fs.readFileSync(runtime,'utf8');
    if(kind==='duplicate-anchor') text=text.replace('- **Evidence over status**','- **Evidence over status** duplicate\n- **Evidence over status**');
    if(kind==='missing-anchor') text=text.replace('**Evidence over status**','**Evidence unavailable**');
    if(kind==='duplicate-directive') text=text.replace(`- ${title}`,`- ${title} duplicate\n- ${title}`);
    if(kind==='wrong-section') text=text.replace('## Role-specific behavior','## Different behavior');
    if(kind==='no-marker') text=text.replace('<!-- Composed by flume from roles/pm.md.','<!-- No composer ownership.');
    if(kind==='multiline') text=text.replace(`- ${title}`,`  unrelated continuation\n- ${title}`).replace(/(- \*\*Proportionate verification, honest handback\*\*[^\n]*\n)/,'$1  continuation\n');
    put(runtime,text);
    if(kind==='non-pm'){put(join(p.role,'role.yaml'),fs.readFileSync(join(p.role,'role.yaml'),'utf8').replace('role: pm','role: director'));const manifest=JSON.parse(fs.readFileSync(join(p.repo,'.project.json'),'utf8'));manifest.agents['demo-pm'].role='director';put(join(p.repo,'.project.json'),JSON.stringify(manifest));}
    const before=snapshot(p.dir);for(const args of [['--dry-run'],[]]){const result=p.command('--policy',policy,...args);assert.notEqual(result.exit,0,kind);assert.ok(['blocked','partial'].includes(result.results[0].status),kind);assert.deepEqual(result.changedFiles,[],kind);assert.deepEqual(snapshot(p.dir),before,kind);}
  }
  const policyFlags=fixture('policy-flags'), policyFlagsBefore=snapshot(policyFlags.dir);
  for(const args of [ ['remediate','hermes.pm-scaffold',policyFlags.repo,'--policy',policy,'--json'], ['remediate','hermes.pm-scaffold',policyFlags.repo,'--soul-only','--policy','unknown','--json'], ['remediate','--all','--soul-only','--policy',policy,'--json'], ['remediate','hermes.runtime-singleton',policyFlags.repo,'--soul-only','--policy',policy,'--json'], ['remediate','hermes.pm-scaffold',policyFlags.repo,'--soul-only','--scripts-only','--policy',policy,'--json'] ]) assert.notEqual(policyFlags.run(...args).status,0,JSON.stringify(args));
  assert.deepEqual(snapshot(policyFlags.dir),policyFlagsBefore);
  console.log('FLUME-149 SOUL-only CLI preservation, scope, refusals and convergence passed');
} finally { fs.rmSync(work,{recursive:true,force:true}); }
