// A retired desk leaves nothing for the audits to flag, and no remediation brings it back (FLUME-96).
//
// A real hire (the built CLI, the pinned template, real Skillex) in a scratch fleet, then the two changes that used to
// need hand edits afterwards: retiring a desk, and converting an em desk to pm. Every claim is the WHOLE `flume audit`
// before against the whole audit after, so a rule nobody thought of counts too.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs,{existsSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';
import YAML from 'yaml';
import {fixture,work} from './helpers/role-hire-fixture.mjs';
import {isRetiredRow} from '../packages/flume-hr/src/workforce/retired.ts';
import {withRoleGate,writeRoleGate} from '../packages/flume-hr/src/workforce/role-gate.ts';

let count=0;
const check=async(name,fn)=>{count+=1;await fn();console.log(`PASS ${name}`);};
const ok=result=>{assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);return result;};
const git=(f,...args)=>ok(spawnSync('git',['-C',f.repo,...args],{env:f.env,encoding:'utf8'})).stdout;
const audit=f=>{
  const result=f.run('audit','--json');
  return Object.fromEntries(JSON.parse(result.stdout).rules.map(rule=>[rule.id,rule]));
};
const LEVEL={pass:0,skip:0,warn:1,fail:2};
// No rule reads worse than it did, and none of them says anything new.
const noWorse=(before,after,label)=>{
  for(const [id,rule] of Object.entries(after)) {
    assert.ok(before[id],`${label}: ${id} was not audited before`);
    assert.ok(LEVEL[rule.status]<=LEVEL[before[id].status],`${label}: ${id} went ${before[id].status} -> ${rule.status}: ${JSON.stringify(rule.details)}`);
    if(LEVEL[rule.status]) assert.deepEqual(rule.details.filter(line=>!before[id].details.includes(line)),[],`${label}: ${id} says something new`);
  }
};
const row=(f,id='demo-pm')=>YAML.parse(readFileSync(f.registry,'utf8')).agents[id];
const editRegistry=(f,fn)=>{const doc=YAML.parseDocument(readFileSync(f.registry,'utf8'));fn(doc);writeFileSync(f.registry,String(doc));};
const roleYaml=f=>join(f.roleDir,'role.yaml');
const role=f=>YAML.parse(readFileSync(roleYaml(f),'utf8'));
// What a repair would have to touch to bring an employee back.
const state=f=>({registry:readFileSync(f.registry,'utf8'),role:readFileSync(roleYaml(f),'utf8'),profiles:readdirSync(join(f.hermes,'profiles')).sort(),desk:existsSync(f.roleDir)?readdirSync(f.roleDir).sort():null,status:git(f,'status','--porcelain')});

async function hired(label,ignore='.*\n!.gitignore\n!.project.json\n') {
  const f=await fixture(label,{set:'dev-set'},'pm');
  Object.assign(f.env,{GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.com',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.com',
    // Without this the org rules read the machine's own project registry service.
    PJ_PROJECT_REGISTRY:join(f.dir,'projects.yaml')});
  writeFileSync(f.env.PJ_PROJECT_REGISTRY,`schema_version: 1\nprojects:\n  demo:\n    repo_path: ${f.repo}\n`);
  if(ignore!==null) writeFileSync(join(f.repo,'.gitignore'),ignore);
  ok(f.run('hire','pm','--yes','--skip-telegram','--skip-plane','--local'));
  git(f,'add','-A');git(f,'commit','-qm','desk');
  return f;
}

try {
  await check('the role.yaml gate writer changes the gate and no other byte',()=>{
    assert.equal(withRoleGate('role: pm\nbloodbank:\n  enabled: true # on\n  gateway_scope: fleet\n',false),'role: pm\nbloodbank:\n  enabled: false # on\n  gateway_scope: fleet\n');
    assert.equal(withRoleGate('bloodbank:\n  # why\n  gateway_scope: fleet\nrole: pm\n',false),'bloodbank:\n  # why\n  enabled: false\n  gateway_scope: fleet\nrole: pm\n');
    assert.equal(withRoleGate('bloodbank: {gateway_scope: fleet}\n',false),'bloodbank: {enabled: false, gateway_scope: fleet}\n');
    assert.equal(withRoleGate('bloodbank: {}\n',false),'bloodbank: {enabled: false}\n');
    assert.equal(withRoleGate('role: pm # last line',false),'role: pm # last line\nbloodbank:\n  enabled: false\n');
    assert.deepEqual(YAML.parse(withRoleGate('role: pm\nbloodbank:\npurpose: x\n',false)),{role:'pm',bloodbank:{enabled:false},purpose:'x'});
    for(const same of ['bloodbank: {enabled: false}\n','bloodbank:\n  enabled: false # off\n']) assert.equal(withRoleGate(same,false),same);
    // An absent gate means on, so turning it on writes nothing.
    assert.equal(withRoleGate('role: pm\n',true),'role: pm\n');
    for(const bad of ['bloodbank:\n  enabled: "false"\n','bloodbank: on\n','bloodbank:\n  enabled:\n']) assert.throws(()=>withRoleGate(bad,false),/strict YAML boolean/);
  });

  await check('an edit that lands while the gate is being written is kept, not overwritten',()=>{
    const path=join(work,'race-role.yaml'),chmod=fs.chmodSync;
    writeFileSync(path,'role: pm\nbloodbank:\n  enabled: true\n');
    let edits=0;
    // The last step before the file is replaced: what another session saves here must survive.
    fs.chmodSync=(...args)=>{chmod(...args);if(edits++===0) fs.appendFileSync(path,'purpose: saved meanwhile\n');};
    syncBuiltinESMExports();
    try {writeRoleGate(path,false);} finally {fs.chmodSync=chmod;syncBuiltinESMExports();}
    assert.equal(readFileSync(path,'utf8'),'role: pm\nbloodbank:\n  enabled: false\npurpose: saved meanwhile\n');
    assert.deepEqual(readdirSync(work).filter(name=>/\.gate-/.test(name)),[]);
  });

  await check('only a row nobody works under is retired',()=>{
    const off={bloodbank:{enabled:false}};
    for(const [label,row] of Object.entries({
      plain:off,parked:{...off,telegram:{provisioning_status:'offline'},slack:{provisioning_status:'deferred'}},
      'identity retired':{...off,company_identity:{status:'retired'}},'advisory, left':{...off,board_scope:'advisory'},
      'specialist, left':{...off,employment:'portable-specialist',company_identity:{status:'retired'}},
    })) assert.equal(isRetiredRow(row),true,label);
    for(const [label,row] of Object.entries({
      'on the bus':{bloodbank:{enabled:true}},'no gate':{},quarantined:{...off,plane:{project_id:'x'}},
      'advisory with a live bot':{...off,board_scope:'advisory',telegram:{provisioning_status:'verified'}},
      'identity in force':{...off,company_identity:{status:'active'}},suspended:{...off,company_identity:{status:'suspended'}},
      'specialist at work':{...off,employment:'portable-specialist',company_identity:{status:'active'}},
      'specialist never enrolled':{...off,employment:'portable-specialist'},
    })) assert.equal(isRetiredRow(row),false,label);
  });

  const f=await hired('pm');
  await check('a hire in a repository that ignores dot-directories leaves the desk scripts trackable',()=>{
    const ignore=readFileSync(join(f.repo,'.gitignore'),'utf8');
    assert.ok(ignore.startsWith('.*\n!.gitignore\n!.project.json\n'),'the repository\'s own rules are kept first');
    assert.match(ignore,/^!\/agents\/hermes\/pm\/\.scripts\/$/m);
    assert.match(ignore,/^!\/agents\/hermes\/pm\/\.runtime-scaffold\/$/m);
    const tracked=git(f,'ls-files');
    for(const path of ['.scripts/80-registry.sh','.scripts/lib/role-yaml.py','.runtime-scaffold/README.md']) assert.ok(tracked.includes(`agents/hermes/pm/${path}`),path);
  });

  const before=audit(f);
  for(const id of ['hermes.pm-scaffold','hermes.registry-parity','hermes.runtime-singleton','org.identity-conflict','org.profile-path']) assert.equal(before[id]?.status,'pass',`${id}: ${JSON.stringify(before[id])}`);

  await check('retire leaves the whole audit as it was and commits only the role.yaml it changed',()=>{
    writeFileSync(join(f.repo,'someone-else.txt'),'staged by another session\n');git(f,'add','someone-else.txt');
    ok(f.run('retire','demo-pm','--apply'));
    assert.equal(role(f).bloodbank.enabled,false);assert.equal(row(f).bloodbank.enabled,false);assert.equal(row(f).plane,undefined);
    assert.equal(git(f,'show','--name-only','--format=','HEAD').trim(),'agents/hermes/pm/role.yaml');
    assert.equal(git(f,'status','--porcelain').trim(),'A  someone-else.txt','another session\'s staged file stays staged');
    git(f,'rm','-qf','someone-else.txt');
    const after=audit(f);
    noWorse(before,after,'retired');
    assert.equal(after['hermes.pm-scaffold'].status,'skip');assert.match(after['hermes.pm-scaffold'].summary,/demo-pm/);
  });

  await check('archiving the desk and deleting its scripts adds no finding either',()=>{
    editRegistry(f,doc=>doc.setIn(['agents','demo-pm','gateway_consumer'],'hermes-demo-pm'));
    ok(f.run('retire','demo-pm','--apply','--archive-desk'));
    assert.equal(existsSync(f.desk),false);
    noWorse(before,audit(f),'archived');
    assert.equal(row(f).gateway_consumer,'hermes-demo-pm','the record still names the gateway key offboard has to revoke');
    rmSync(join(f.roleDir,'.scripts'),{recursive:true});
    noWorse(before,audit(f),'scripts deleted');
    git(f,'add','-A');git(f,'commit','-qm','scripts gone');
  });

  await check('a desk in service with the same routing keeps its findings, and retire names the step that is left',()=>{
    const registry=readFileSync(f.registry,'utf8');
    editRegistry(f,doc=>doc.setIn(['agents','demo-pm','company_identity'],{status:'active'}));
    const scaffold=audit(f)['hermes.pm-scaffold'];
    assert.equal(scaffold.status,'fail');assert.ok(scaffold.details.some(line=>/\.scripts/.test(line)),JSON.stringify(scaffold.details));
    assert.match(ok(f.run('retire','demo-pm','--apply')).stdout,/flume identity retire demo-pm --apply/);
    writeFileSync(f.registry,registry);
  });

  await check('no remediation brings a retired desk back',()=>{
    const settled=state(f);
    for(const id of ['hermes.pm-scaffold','hermes.registry-parity','hermes.runtime-singleton','hermes.memory-writable','hermes.profile-wiring','systemd.sentinel','org.profile-path','org.runtime-path']) {
      const result=f.run('remediate',id,'--json');
      assert.deepEqual(state(f),settled,`${id}: ${result.stdout}\n${result.stderr}`);
    }
  });

  await check('a per-agent gateway unit that outlived the employee is still a conflict',()=>{
    const text=readFileSync(roleYaml(f),'utf8');
    const unit=join(f.home,'.config/systemd/user/hermes-demo-pm-gateway.service');
    writeFileSync(roleYaml(f),text.replace(/^(deployment:\n(?:.*\n)*?  systemd: ).*$/m,'$1enabled'));
    assert.notEqual(readFileSync(roleYaml(f),'utf8'),text);
    assert.ok(!audit(f)['systemd.sentinel'].details.some(line=>/demo-pm/.test(line)),'a retired desk is not asked for a service state');
    mkdirSync(join(unit,'..'),{recursive:true});writeFileSync(unit,'[Service]\n');
    const sentinel=audit(f)['systemd.sentinel'];
    assert.equal(sentinel.status,'warn');assert.match(sentinel.details.join('\n'),/hermes-demo-pm-gateway\.service outlived its retired employee/);
    rmSync(unit);writeFileSync(roleYaml(f),text);
  });

  await check('a role.yaml that still says on is named as a decision, never switched on and never called fixable',()=>{
    writeFileSync(roleYaml(f),withRoleGate(readFileSync(roleYaml(f),'utf8'),true));
    const parity=audit(f)['hermes.registry-parity'];
    assert.equal(parity.status,'fail');assert.equal(parity.fixable,false);
    assert.ok(parity.details.some(line=>/demo-pm/.test(line)&&/retired/.test(line)),JSON.stringify(parity.details));
    f.run('remediate','hermes.registry-parity','--json');
    assert.equal(row(f).bloodbank.enabled,false);assert.equal(row(f).plane,undefined);
    // Retiring again settles it: the row is already off, so only the gate moves.
    ok(f.run('retire','demo-pm','--apply'));
    assert.equal(role(f).bloodbank.enabled,false);
    noWorse(before,audit(f),'retired again');
  });

  await check('a retired employee claims no repository; the same row in service does',()=>{
    editRegistry(f,doc=>{const twin=doc.toJS().agents['demo-pm'];doc.setIn(['agents','former-pm'],{...twin,profile_name:'former-pm',bloodbank:{...twin.bloodbank,target_agent_id:'former-pm'},gateway_consumer:undefined});doc.setIn(['agents','demo-pm','bloodbank','enabled'],true);});
    const conflicts=audit(f)['org.identity-conflict'];
    assert.equal(conflicts.status,'pass',`one in service, one retired: ${JSON.stringify(conflicts.details)}`);
    editRegistry(f,doc=>doc.setIn(['agents','former-pm','bloodbank','enabled'],true));
    assert.equal(audit(f)['org.identity-conflict'].status,'fail','two in service');
  });

  // FLUME-78. The PM owns the repository and its board; who else works there is not a second owner, until two of them
  // hold one post.
  await check('an advisory hire and a boardless director share the PM\'s repository; a second owner or a second of either does not',()=>{
    const plane={workspace:'ws',project_id:'board-1',identifier:'DEMO'};
    const conflicts=()=>{const rule=audit(f)['org.identity-conflict'];return rule.details.filter(line=>/is claimed by/.test(line));};
    const put=(id,role,change={})=>editRegistry(f,doc=>{
      const pm=doc.toJS().agents['demo-pm'];
      const next={...pm,role,profile_name:id,bloodbank:{...pm.bloodbank,enabled:true,target_agent_id:id},plane,...change};
      for(const key of Object.keys(next)) if(next[key]===undefined) delete next[key];
      doc.setIn(['agents',id],next);
    });
    editRegistry(f,doc=>{doc.deleteIn(['agents','former-pm']);doc.setIn(['agents','demo-pm','plane'],plane);});
    const advisory={board_scope:'advisory',plane:{workspace:'ws',identifier:'DEMO'}};
    put('demo-art-director','art-director',advisory);
    put('demo-director','director',{plane:undefined});
    assert.deepEqual(conflicts(),[]);

    // Advisory in name only: the row still carries the board, so the board has two owners.
    put('demo-art-director','art-director',{...advisory,plane});
    assert.ok(conflicts().some(line=>/plane\.identifier DEMO is claimed by demo-art-director, demo-pm$/.test(line)),JSON.stringify(conflicts()));
    // Not advisory, and no board project on the row: still read as an owner.
    put('demo-art-director','art-director',{plane:advisory.plane});
    assert.ok(conflicts().some(line=>/\.repo demo is claimed by demo-art-director, demo-pm$/.test(line)),JSON.stringify(conflicts()));

    // Two of one role are a duplicate, whatever they say about the board, and only those two are named.
    put('demo-art-director','art-director',advisory);
    put('demo-art-director-2','art-director',advisory);
    assert.ok(conflicts().some(line=>/\.repo demo is claimed by demo-art-director, demo-art-director-2$/.test(line)),JSON.stringify(conflicts()));
    // What is one employee's alone stays so: a profile and a Bloodbank target are never shared.
    put('demo-art-director-2','reviewer',{...advisory,profile_name:'demo-pm',bloodbank:{enabled:true,gateway_scope:'fleet',target_agent_id:'demo-pm'}});
    const names=conflicts();
    assert.equal(names.length,2,JSON.stringify(names));
    assert.ok(names.some(line=>/profile_name demo-pm is claimed by demo-art-director-2, demo-pm$/.test(line)),JSON.stringify(names));
    assert.ok(names.some(line=>/target_agent_id demo-pm is claimed by demo-art-director-2, demo-pm$/.test(line)),JSON.stringify(names));
  });

  await check('converting an em desk to pm with the documented steps needs no hand edit of the registry',async()=>{
    const g=await hired('conversion',null);
    const clean=audit(g);
    const project=join(g.repo,'.project.json');
    const title=(from,to)=>{
      writeFileSync(roleYaml(g),readFileSync(roleYaml(g),'utf8').replace(new RegExp(`^role: "${from}"`,'m'),`role: "${to}"`));
      const doc=JSON.parse(readFileSync(project,'utf8'));
      for(const agent of Object.values(doc.agents)) if(agent.role===from) agent.role=to;
      writeFileSync(project,JSON.stringify(doc,null,2)+'\n');
    };
    // The em desk as the fleet still had them: every record says em, and only the row knows the Plane project.
    title('pm','em');
    editRegistry(g,doc=>{doc.setIn(['agents','demo-pm','role'],'em');doc.setIn(['agents','demo-pm','plane','project_id'],'11111111-2222-4333-8444-555555555555');doc.setIn(['agents','demo-pm','plane','scope_label'],'repo:demo');doc.setIn(['agents','demo-pm','notes'],'kept by hand');});
    assert.equal(role(g).role,'em');
    title('em','pm');
    ok(g.run('remediate','hermes.pm-scaffold','--json'));
    const onboard=()=>ok(g.run('onboard','pm','--target-repo','demo','--yes','--skip-telegram','--skip-plane','--local'));
    onboard();
    const converted=row(g);
    assert.equal(converted.role,'pm');assert.equal(converted.plane.project_id,'11111111-2222-4333-8444-555555555555');
    assert.equal(converted.plane.scope_label,'repo:demo');assert.equal(converted.notes,'kept by hand');
    noWorse(clean,audit(g),'converted');
    const settled=readFileSync(g.registry,'utf8');
    onboard();
    assert.equal(readFileSync(g.registry,'utf8'),settled,'a second onboard changes nothing');
  });

  await check('a rule that hides everything under .scripts, at any depth, is undone at hire',async()=>{
    const g=await hired('nested','agents/hermes/pm/.scripts/**\n');
    const onDisk=readdirSync(join(g.roleDir,'.scripts'),{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile()&&/\.(sh|py)$/.test(entry.name)&&entry.parentPath.slice(g.roleDir.length).split('/').length>2);
    assert.ok(onDisk.length>5,'the scaffold has nested scripts');
    const tracked=git(g,'ls-files');
    for(const entry of onDisk) {const path=join(entry.parentPath,entry.name).slice(g.repo.length+1);assert.ok(tracked.includes(path),path);}
    assert.equal(audit(g)['hermes.pm-scaffold'].status,'pass');
  });

  await check('an ignore rule no exception can reach is reported for a person, and the file is left as it was',()=>{
    const nested=join(f.repo,'agents/hermes/pm/.scripts');
    editRegistry(f,doc=>doc.deleteIn(['agents','former-pm']));
    // Back on disk but not in the index: git only ignores what it does not track yet.
    git(f,'checkout','-q','HEAD~1','--','agents/hermes/pm/.scripts');git(f,'reset','-q');
    mkdirSync(nested,{recursive:true});writeFileSync(join(nested,'.gitignore'),'*.sh\n');
    const ignore=readFileSync(join(f.repo,'.gitignore'),'utf8');
    const scaffold=audit(f)['hermes.pm-scaffold'];
    assert.ok(scaffold.details.some(line=>/git ignores/.test(line)),JSON.stringify(scaffold));
    const result=f.run('remediate','hermes.pm-scaffold','--json');
    assert.match(result.stdout,/change that rule by hand/);
    assert.equal(readFileSync(join(f.repo,'.gitignore'),'utf8'),ignore);
  });
  console.log(`\n${count} checks passed`);
} finally {rmSync(work,{recursive:true,force:true});}
