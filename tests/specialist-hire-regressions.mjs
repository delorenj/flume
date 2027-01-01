// Built CLI + canonical renderer + real Skillex; inference is an explicit fixture.
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync,lstatSync,readlinkSync,symlinkSync,rmSync,unlinkSync,existsSync} from 'node:fs';
// Links are removed with unlinkSync: Node 24.6's rmSync refuses a link to a directory and skips a dangling one.
import {join,resolve,dirname} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {generateKeyPairSync,createHash} from 'node:crypto';
import YAML from 'yaml';
import {createSet,addSetSkills,withLock} from '@delorenj/skillex';
import { tmpdir } from 'node:os';
import {installObserverFixture} from './specialist-observer-fixture.mjs';
const root=resolve(import.meta.dirname,'..'),cli=join(root,'packages/flume-hr/dist/index.js'),skillexCli=join(root,'node_modules/@delorenj/skillex/dist/cli.js'),work=mkdtempSync(join(tmpdir(),'flume29-'));
const signing=generateKeyPairSync('ed25519');
let count=0;const pass=name=>{count++;console.log(`PASS ${name}`);};
function tree(path){let s;try{s=lstatSync(path);}catch{return null;}if(s.isSymbolicLink())return {link:readlinkSync(path)};if(s.isDirectory())return Object.fromEntries(readdirSync(path).sort().filter(n=>!n.endsWith('.lock')).map(n=>[n,tree(join(path,n))]));return {bytes:readFileSync(path).toString('base64'),mtime:s.mtimeMs};}
async function fixture(label,homeCatalog=false){
  const dir=join(work,label),home=join(dir,'home'),fleet=join(home,'.hermes'),catalog=homeCatalog?join(home,'code/skillex'):join(dir,'skillex'),bin=join(dir,'bin');
  for(const p of [home,fleet,bin,join(home,'.agents'),join(dir,'unrelated')])mkdirSync(p,{recursive:true});
  for(const name of ['alpha','beta','global']){mkdirSync(join(catalog,'all-skills',name),{recursive:true});writeFileSync(join(catalog,'all-skills',name,'SKILL.md'),`---\nname: ${name}\ndescription: fixture ${name}\n---\n`);}
  for(const [name,skills] of [['first',['alpha']],['second',['beta']],['global',['global']]]){const options={registryRoot:catalog,home,stateHome:join(home,'.local/state')};assert.ok((await createSet(name,options)).ok);assert.ok((await addSetSkills(name,skills,options)).ok);}
  writeFileSync(join(home,'.agents/skills.json'),JSON.stringify({set:'global'}));
  installObserverFixture(dir,fleet);
  writeFileSync(join(fleet,'config.yaml'),YAML.stringify({model:{provider:'automaticai',default:'automaticai/personal/sol'},plugins:{enabled:['bloodbank-platform']},skills:{external_dirs:['/foreign']},memory:{provider:'hindsight'},operator:{base:'preserve'},dashboard:{enabled:true,basic_auth:{enabled:true,secret:'fixture-dashboard-value'},theme:'preserve'}}));
  const registry=join(fleet,'agents-registry.yaml');writeFileSync(registry,'# org comment\nschema_version: 1\nagents:\n  existing: # employee comment\n    display_name: Preserved # leaf comment\n');
  const definition=join(dir,'agent.yaml'),desk=join(home,'.agents/workforce/specialist'),profile=join(fleet,'profiles/specialist');
  const contract={schema_version:1,id:'specialist',display_name:'The Specialist',role:'infra',charter:{purpose:'Original charter',directives:['Keep conventions']},skills:{set:'first'},memory:{write_bank:'agent-specialist',recall_banks:['infra']}};
  writeFileSync(definition,YAML.stringify(contract));
  writeFileSync(join(bin,'op'),'#!/usr/bin/env node\nif(process.env.FIXTURE_ACCESS!=="yes" && process.env.OP_MEMBER_READ!=="yes")process.exit(1);const map={"op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/hermes-specialist":"fixture-member-value-long-enough-for-readback","op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/hermes-second":"fixture-member-value-long-enough-for-readback","op://DeLoSecrets/specialist-access/credential":"fixture-access-secret","op://DeLoSecrets/flume-launcher/signing-key":process.env.FIXTURE_SIGNING_PEM};const argv=process.argv.slice(2);if(argv[0]!=="read"||!(argv[1] in map)||process.env.FIXTURE_MEMBER_MISSING==="yes"&&argv[1].endsWith("hermes-specialist"))process.exit(2);process.stdout.write(map[argv[1]]);\n',{mode:0o755});
  const gateway=join(bin,'gateway-tokens.py');
  writeFileSync(gateway,'#!/usr/bin/env python3\nimport sys\nfrom pathlib import Path\nassert sys.argv[1]=="mint" and sys.argv[3:6]==["--preset","owner-no-anthropic","--group"]\nname=sys.argv[2]\nassert name.startswith("hermes-")\nprint(f"{name}: existing token; op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/{name}")\n');
  writeFileSync(join(bin,'hermes'),'#!/usr/bin/env node\nconst fs=require("fs"),path=require("path");const p=process.env.HERMES_HOME;fs.writeFileSync(process.env.LAUNCH_RECEIPT,JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2),profile:p,soul:fs.readFileSync(path.join(p,"SOUL.md"),"utf8"),skills:fs.readdirSync(path.join(p,"skills")).filter(n=>!n.startsWith(".")).sort(),ownToken:process.env.AUTOMATICAI_GATEWAY_KEY==="fixture-member-value-long-enough-for-readback",bank:JSON.parse(fs.readFileSync(path.join(p,"hindsight/config.json"),"utf8")).bank_id,access:{id:process.env.CF_ACCESS_CLIENT_ID||null,secret:process.env.CF_ACCESS_CLIENT_SECRET||null,assertion:Boolean(process.env.FLUME_RUN_ASSERTION),url:process.env.FLUME_ACCESS_URL||null,opKeys:Object.keys(process.env).filter(k=>k.startsWith("OP_"))},foreignKey:process.env.OPENAI_API_KEY||null}));process.exit(Number(process.env.FIXTURE_EXIT||0));\n',{mode:0o755});
  const env={...process.env,HOME:home,HERMES_FLEET_HOME:fleet,HERMES_AGENTS_REGISTRY:registry,HERMES_FLEET_REGISTRY_FILE:registry,HERMES_TEMPLATE_CONFIG:join(dir,'no-config'),HERMES_FLEET_ENV:join(dir,'no-env'),HERMES_FLEET_BIN:join(bin,'hermes'),PJ_SKILLS_REGISTRY_ROOT:homeCatalog?undefined:catalog,XDG_STATE_HOME:join(home,'.local/state'),PATH:`${bin}:${process.env.PATH}`,PYTHONDONTWRITEBYTECODE:'1',LAUNCH_RECEIPT:join(dir,'launch.json'),FLUME_ACCESS_CONFIG:join(dir,'access.yaml'),FIXTURE_SIGNING_PEM:signing.privateKey.export({type:'pkcs8',format:'pem'}),OP_SERVICE_ACCOUNT_TOKEN:'vault-token-fixture',FLUME_GATEWAY_TOKENS_BIN:gateway,FLUME_HINDSIGHT_BANK_CHECK:'off'};
  const run=(args,extra={},cwd=join(dir,'unrelated'))=>spawnSync(process.execPath,[cli,...args],{env:{...env,...extra,...(['hire','onboard'].includes(args[0])&&!args.includes('--dry-run')?{OP_MEMBER_READ:'yes'}:{})},cwd,encoding:'utf8',timeout:90000});const json=r=>{assert.equal(r.status,0,r.stdout+r.stderr);return JSON.parse(r.stdout);};
  const inspect=()=>spawnSync(process.execPath,[skillexCli,'profile','show','specialist','--hermes-root',fleet,'--registry-root',catalog,'--json'],{env,cwd:join(dir,'unrelated'),encoding:'utf8',timeout:40000});
  return {dir,home,fleet,catalog,bin,registry,definition,desk,profile,contract,env,run,json,inspect,save:()=>writeFileSync(definition,YAML.stringify(contract))};
}
try{
  const banks=await fixture('exact-case-bank-preview');
  banks.contract.memory.recall_banks=['33GOD','AutomaticAI','infra'];banks.save();
  const pristine={home:tree(banks.home),catalog:tree(banks.catalog),definition:tree(banks.definition)};
  const preview=banks.json(banks.run(['hire','--definition',banks.definition,'--dry-run','--json']));
  assert.equal(preview.dryRun,true);assert.deepEqual(preview.projection.recall_banks,['agent-specialist','33GOD','AutomaticAI','infra']);
  assert.deepEqual({home:tree(banks.home),catalog:tree(banks.catalog),definition:tree(banks.definition)},pristine);
  assert.equal(existsSync(banks.desk),false);assert.equal(existsSync(banks.profile),false);
  pass('synthetic hire preview retains exact-case Hindsight bank IDs and leaves fleet, desk, profile and catalog untouched');
  for(const [label,bank,needle] of [['punctuation','Bad.Bank',/identity\.recall_banks entry .*bank id/u],['path','../escape',/identity\.recall_banks entry .*bank id/u],['length','x'.repeat(65),/at most 64 chars/u]]){
    const invalid=await fixture(`bank-${label}`);invalid.contract.memory.recall_banks=[bank];invalid.save();
    const before={home:tree(invalid.home),catalog:tree(invalid.catalog),definition:tree(invalid.definition)};
    const refused=invalid.run(['hire','--definition',invalid.definition,'--dry-run','--json']);
    assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,needle);
    assert.deepEqual({home:tree(invalid.home),catalog:tree(invalid.catalog),definition:tree(invalid.definition)},before);
    assert.equal(existsSync(invalid.desk),false);assert.equal(existsSync(invalid.profile),false);
  }
  pass('synthetic hire previews refuse malformed bank IDs with accurate errors and no fleet, desk or catalog mutation');
  const f=await fixture('converge');f.contract.memory.recall_banks=['infra','33GOD','AutomaticAI'];f.save();const fleetBase=readFileSync(join(f.fleet,'config.yaml'));const previewTree=tree(f.home);assert.ok(f.json(f.run(['hire','--definition',f.definition,'--dry-run','--json'])).ok);assert.deepEqual(tree(f.home),previewTree);
  const result=f.json(f.run(['hire','--definition',f.definition,'--json']));assert.ok(result.changed);assert.deepEqual(result.skills,['alpha']);
  const config=YAML.parse(readFileSync(join(f.profile,'config.yaml'),'utf8'));assert.deepEqual(config.dashboard,{enabled:false,basic_auth:{enabled:false,secret:''},theme:'preserve'});assert.deepEqual(readFileSync(join(f.fleet,'config.yaml')),fleetBase);
  for(const file of ['config.yaml','config.delta.yaml','specialist-projection.json','profile.yaml','SOUL.md','hindsight/config.json'])assert.equal(readFileSync(join(f.profile,file),'utf8').includes('fixture-dashboard-value'),false);
  pass('public dry-run and hire clear inherited dashboard auth without copying its secret or changing fleet base');
  const row=YAML.parse(readFileSync(f.registry,'utf8')).agents.specialist;assert.equal(row.employment,'portable-specialist');assert.equal(row.repo,undefined);assert.equal(row.project_path,undefined);assert.deepEqual(row.bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'});
  assert.equal(readlinkSync(join(f.profile,'plugins/bloodbank-platform')),resolve(f.dir,'bloodbank-platform'));
  assert.deepEqual(f.json(f.run(['audit','--employee','specialist','--json'])).observer_readiness,{installed:true,profile_linked:true,hook_loading:'unverified',live_reply:'unverified'});
  assert.equal(readFileSync(join(f.desk,'agent.yaml'),'utf8'),readFileSync(f.definition,'utf8'));assert.ok(lstatSync(f.profile).isDirectory());assert.equal(existsSync(join(f.profile,'.agents')),false);assert.deepEqual(YAML.parse(readFileSync(join(f.profile,'config.yaml'),'utf8')).skills.external_dirs,[]);assert.equal(readlinkSync(join(f.profile,'skills/alpha')),join(f.catalog,'all-skills/alpha'));assert.deepEqual(result.recall_banks,['agent-specialist','infra','33GOD','AutomaticAI']);
  assert.deepEqual(YAML.parse(readFileSync(join(f.profile,'profile.yaml'),'utf8')).hindsight.recall_banks,result.recall_banks);
  assert.match(readFileSync(join(f.profile,'SOUL.md'),'utf8'),/Recall scope \(only these banks\): agent-specialist, infra, 33GOD, AutomaticAI\./u);
  // The pinned template (hermes-agent 1c20c5f) inherits shared global skill
  // selection in specialist profiles: Hermes itself never reads the key
  // (external_dirs: [] plus project_discovery: false keep discovery strict),
  // and strict Skillex ownership still holds -- see the standalone inspection
  // below proving only alpha is managed despite the global activation.
  assert.equal(config.skills.inherit_global,true);assert.deepEqual(JSON.parse(readFileSync(join(f.profile,'hindsight/config.json'),'utf8')).recall_types,['world','experience','observation']);const standalone=f.json(f.inspect());assert.deepEqual(standalone.data.changes,[]);assert.deepEqual(standalone.data.managed.map(s=>s.name).sort(),['alpha','global']);pass('standalone Skillex inspection honors persisted loadout plus the inherited shared global selection');
  pass('repository-free hire creates canonical desk links, strict real profile and explicit record');assert.ok(f.json(f.run(['audit','--employee','specialist','--json'])).ok);pass('scoped audit verifies declared identity, exact loadout and memory');
  const projects=join(f.dir,'projects.yaml');writeFileSync(projects,'schema_version: 1\nprojects: {}\n');
  const roster=f.json(f.run(['roster','--agent','specialist','--agent-registry',f.registry,'--project-registry',projects,'--json']));const employee=roster.data.rows[0];assert.equal(employee.employment.value,'portable-specialist');assert.equal(employee.project_id.value,null);assert.equal(employee.correlation.value,'portable-specialist');assert.equal(employee.repo.value,null);assert.equal(employee.role_dir.value,null);assert.equal(employee.desk_path.value,f.desk);assert.deepEqual(employee.expected_units.value,[]);assert.equal(employee.findings.includes('project-record-missing'),false);assert.equal(employee.findings.includes('board-binding-missing'),false);pass('actual roster reports portable provenance without fabricated project, board, role directory or units');
  const before={home:tree(f.home),catalog:tree(f.catalog)};assert.notEqual(f.run(['hire','--definition',f.definition]).status,0);assert.deepEqual({home:tree(f.home),catalog:tree(f.catalog)},before);pass('occupied identity refuses without replacing state');
  const reg=YAML.parseDocument(readFileSync(f.registry,'utf8'));reg.setIn(['agents','specialist','hindsight','operator_note'],'keep');writeFileSync(f.registry,String(reg));
  writeFileSync(join(f.profile,'handwritten.md'),'keep');writeFileSync(join(f.desk,'notes.md'),'keep');const delta=YAML.parse(readFileSync(join(f.profile,'config.delta.yaml'),'utf8'));delta.operator={profile:'keep'};writeFileSync(join(f.profile,'config.delta.yaml'),YAML.stringify(delta));
  f.contract.charter.purpose='Updated charter';f.contract.skills={set:'second'};f.contract.memory.recall_banks=['docker'];f.save();const updated=f.json(f.run(['onboard','--definition',f.definition,'--json']));assert.ok(updated.changed);assert.match(readFileSync(join(f.profile,'SOUL.md'),'utf8'),/Updated charter/);assert.deepEqual(updated.skills,['beta']);assert.deepEqual(updated.recall_banks,['agent-specialist','docker']);assert.deepEqual(YAML.parse(readFileSync(join(f.profile,'config.yaml'),'utf8')).operator,{base:'preserve',profile:'keep'});assert.equal(readFileSync(join(f.profile,'handwritten.md'),'utf8'),'keep');assert.equal(readFileSync(join(f.desk,'notes.md'),'utf8'),'keep');for(const comment of ['# org comment','# employee comment','# leaf comment'])assert.ok(readFileSync(f.registry,'utf8').includes(comment));
  const snapshot=tree(f.home),again=f.json(f.run(['onboard','--employee','specialist','--json']));assert.equal(again.changed,false);assert.deepEqual(tree(f.home),snapshot);pass('refresh updates once; preserves settings, comments and handwriting; no-op preserves bytes/mtimes and receipts');
  const refreshedStandalone=f.json(f.inspect());assert.deepEqual(refreshedStandalone.data.changes,[]);assert.deepEqual(refreshedStandalone.data.managed.map(s=>s.name).sort(),['beta','global']);
  assert.equal(YAML.parse(readFileSync(f.registry,'utf8')).agents.specialist.hindsight.operator_note,'keep');unlinkSync(join(f.desk,'.agents/skills/beta'));const broken=f.run(['audit','--employee','specialist','--json']);assert.notEqual(broken.status,0);assert.match(broken.stdout,/Desk skill differs/);f.json(f.run(['onboard','--employee','specialist']));pass('scoped audit reports owning-desk drift and onboarding repairs it while preserving registry extensions');
  const unenrolled=f.run(['launch','specialist','--','chat'],{FIXTURE_ACCESS:'yes'});assert.notEqual(unenrolled.status,0);assert.match(unenrolled.stderr,/not enrolled/);assert.equal(existsSync(f.env.LAUNCH_RECEIPT),false);pass('launch refuses an unenrolled employee: access is derived from enrolled configuration');
  f.json(f.run(['identity','enroll','specialist','--apply','--json']));const enrolledDoc=YAML.parseDocument(readFileSync(join(f.desk,'agent.yaml'),'utf8'));enrolledDoc.setIn(['company_identity','bindings'],{cloudflare_access:{principal:'specialist-client.access',instance:'https://team.cloudflareaccess.com',credential_ref:'op://DeLoSecrets/specialist-access/credential'}});writeFileSync(join(f.desk,'agent.yaml'),String(enrolledDoc));f.json(f.run(['onboard','--employee','specialist','--json']));
  writeFileSync(join(f.dir,'access.yaml'),YAML.stringify({version:1,url:'https://access.example.test',cloudflare_access:{issuer:'https://team.cloudflareaccess.com',audience:'aud-fixture'},launcher:{signing_key_ref:'op://DeLoSecrets/flume-launcher/signing-key',public_key:signing.publicKey.export({type:'spki',format:'pem'})},grants:[]}));
  const missing=f.run(['launch','specialist','--','--help'],{FIXTURE_MEMBER_MISSING:'yes'});assert.notEqual(missing.status,0);assert.match(missing.stderr,/Deployment dependency.*member token/);assert.equal(existsSync(f.env.LAUNCH_RECEIPT),false);pass('missing member token is a deployment dependency, never inherited access');
  const launched=f.run(['launch','specialist','--','chat','-q','hello'],{FIXTURE_ACCESS:'yes',OPENAI_API_KEY:'foreign-fixture'});assert.equal(launched.status,0,launched.stdout+launched.stderr);const receipt=JSON.parse(readFileSync(f.env.LAUNCH_RECEIPT,'utf8'));assert.equal(receipt.cwd,join(f.dir,'unrelated'));assert.deepEqual(receipt.args,['--profile','specialist','chat','-q','hello']);assert.deepEqual(receipt.skills,['beta','global']);assert.match(receipt.soul,/Updated charter/);assert.ok(receipt.ownToken);assert.equal(receipt.bank,'agent-specialist');assert.equal(receipt.foreignKey,null);assert.deepEqual(receipt.access,{id:'specialist-client.access',secret:'fixture-access-secret',assertion:true,url:'https://access.example.test',opKeys:[]});assert.equal(f.run(['launch','specialist','--','chat'],{FIXTURE_ACCESS:'yes',FIXTURE_EXIT:'7'}).status,7);assert.notEqual(f.run(['launch','specialist','--','--profile=other'],{FIXTURE_ACCESS:'yes'}).status,0);pass('fixture launch preserves CWD, pins charter/loadout/token, propagates exit and refuses profile override');
  for(const [label,edit,needle] of [['identity',c=>c.memory.write_bank='agent-other',/write_bank/],['catalog',c=>c.skills={set:'absent'},/resolution failed/],['path',c=>c.desk={path:'/tmp/escape'},/desk must be/],['selection',c=>c.skills={set:'first',pack:'missing@1.0.0'},/resolution failed|exclusive/]]){const x=await fixture(label);edit(x.contract);x.save();const untouched=tree(x.home),refused=x.run(['hire','--definition',x.definition]);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,needle);assert.deepEqual(tree(x.home),untouched);pass(`${label}: invalid definition refuses before effects`);}
  for(const label of ['profile','desk','ancestor','registry','skill']){const x=await fixture(`unsafe-${label}`),target=join(x.dir,'foreign');mkdirSync(target);if(label==='profile'){mkdirSync(dirname(x.profile),{recursive:true});symlinkSync(target,x.profile);}if(label==='desk'){mkdirSync(dirname(x.desk),{recursive:true});symlinkSync(target,x.desk);}if(label==='ancestor')symlinkSync(target,join(x.home,'.agents/workforce'));if(label==='registry'){unlinkSync(x.registry);symlinkSync(join(x.dir,'absent'),x.registry);}if(label==='skill'){x.json(x.run(['hire','--definition',x.definition]));unlinkSync(join(x.desk,'.agents/skills/alpha'));writeFileSync(join(x.desk,'.agents/skills/alpha'),'handwritten');}const untouched=tree(x.home),refused=x.run([label==='skill'?'onboard':'hire','--definition',x.definition]);assert.notEqual(refused.status,0);assert.deepEqual(tree(x.home),untouched);pass(`${label}: unsafe path/ownership refuses before replacing state`);}
  const drift=await fixture('profile-drift');drift.json(drift.run(['hire','--definition',drift.definition,'--json']));
  const route=await fixture('provider-policy-drift');route.json(route.run(['hire','--definition',route.definition,'--json']));
  const receiptPath=join(route.profile,'specialist-projection.json'),legacyReceipt=JSON.parse(readFileSync(receiptPath,'utf8'));
  for(const key of ['api','base_url'])legacyReceipt.config[`providers.automaticai.${key}`]='https://api.automaticai.io/v1';
  writeFileSync(receiptPath,JSON.stringify(legacyReceipt));
  const routeBefore=tree(route.home),routeAudit=route.run(['audit','--employee','specialist','--json']);assert.notEqual(routeAudit.status,0);assert.match(routeAudit.stdout,/specialist-projection.json/);assert.doesNotMatch(routeAudit.stdout,/ownership conflict/);assert.deepEqual(tree(route.home),routeBefore);
  const routePreview=route.json(route.run(['onboard','--employee','specialist','--dry-run','--json']));assert.ok(routePreview.projection.changed.includes('specialist-projection.json'));assert.deepEqual(tree(route.home),routeBefore);
  assert.equal(route.json(route.run(['onboard','--employee','specialist','--json'])).changed,true);assert.ok(route.json(route.run(['audit','--employee','specialist','--json'])).ok);
  const routeComplete=tree(route.home);assert.equal(route.json(route.run(['onboard','--employee','specialist','--json'])).changed,false);assert.deepEqual(tree(route.home),routeComplete);
  for(const key of ['api','base_url']){
    const deltaPath=join(route.profile,'config.delta.yaml'),goodDelta=readFileSync(deltaPath,'utf8'),delta=YAML.parse(goodDelta);delta.providers.automaticai[key]='https://foreign.test/v1';writeFileSync(deltaPath,YAML.stringify(delta));const before=tree(route.home);
    for(const args of [['audit','--employee','specialist','--json'],['onboard','--employee','specialist','--dry-run','--json'],['onboard','--employee','specialist','--json']]){const refused=route.run(args);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,new RegExp(`ownership conflict: config providers.automaticai.${key}`));assert.deepEqual(tree(route.home),before);}writeFileSync(deltaPath,goodDelta);
  }
  pass('public audit reports owned route receipt drift; dry-run is read-only; onboard repairs once; foreign routes still refuse without effects');
  unlinkSync(join(drift.profile,'skills/alpha'));assert.equal(drift.inspect().status,6);
  const repaired=drift.json(drift.run(['onboard','--employee','specialist','--json']));assert.ok(repaired.changed);assert.equal(readlinkSync(join(drift.profile,'skills/alpha')),join(drift.catalog,'all-skills/alpha'));assert.equal(drift.inspect().status,0);
  const repairedSnapshot=tree(drift.home);assert.equal(drift.json(drift.run(['onboard','--employee','specialist','--json'])).changed,false);assert.deepEqual(tree(drift.home),repairedSnapshot);pass('missing managed profile skill is repairable drift and a second refresh is unchanged');
  const observerCases=await fixture('observer-drift');observerCases.json(observerCases.run(['hire','--definition',observerCases.definition]));
  const observerLink=join(observerCases.profile,'plugins/bloodbank-platform'),observerSource=join(observerCases.fleet,'plugins/bloodbank-platform');
  unlinkSync(observerLink);let beforeObserver=tree(observerCases.home);
  let missingObserver=observerCases.run(['audit','--employee','specialist','--json']);assert.notEqual(missingObserver.status,0);assert.match(missingObserver.stdout,/final-answer observer missing/);assert.equal(JSON.parse(missingObserver.stdout).observer_readiness.live_reply,'unverified');
  assert.deepEqual(observerCases.json(observerCases.run(['onboard','--employee','specialist','--dry-run','--json'])).observer.changed,['plugins/bloodbank-platform']);assert.deepEqual(tree(observerCases.home),beforeObserver);
  assert.equal(observerCases.json(observerCases.run(['onboard','--employee','specialist','--json'])).changed,true);assert.ok(observerCases.json(observerCases.run(['audit','--employee','specialist','--json'])).ok);
  beforeObserver=tree(observerCases.home);assert.equal(observerCases.json(observerCases.run(['onboard','--employee','specialist','--json'])).changed,false);assert.deepEqual(tree(observerCases.home),beforeObserver);
  for(const variant of ['wrong','dangling','foreign']){
    unlinkSync(observerLink);if(variant==='foreign')mkdirSync(observerLink);else symlinkSync(join(observerCases.dir,variant),observerLink);
    const untouched=tree(observerCases.home);for(const args of [['onboard','--employee','specialist','--dry-run'],['onboard','--employee','specialist']]){const refused=observerCases.run(args);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,/observer ownership conflict/);assert.deepEqual(tree(observerCases.home),untouched);}if(variant==='foreign')rmSync(observerLink,{recursive:true,force:true});else unlinkSync(observerLink);symlinkSync(join(observerCases.dir,'bloodbank-platform'),observerLink);
  }
  unlinkSync(observerSource);beforeObserver=tree(observerCases.home);const unready=observerCases.run(['onboard','--employee','specialist']);assert.notEqual(unready.status,0);assert.match(unready.stdout+unready.stderr,/observer source unavailable/);assert.deepEqual(tree(observerCases.home),beforeObserver);
  symlinkSync(join(observerCases.dir,'bloodbank-platform'),observerSource);observerCases.json(observerCases.run(['onboard','--employee','specialist']));
  unlinkSync(observerLink);const interruptedObserver=observerCases.run(['onboard','--employee','specialist'],{FLUME_TEST_SPECIALIST_OBSERVER_INTERRUPT:'after-link'});assert.notEqual(interruptedObserver.status,0);assert.match(interruptedObserver.stdout+interruptedObserver.stderr,/Partial specialist projection/);assert.equal(JSON.parse(readFileSync(join(observerCases.desk,'.flume-specialist.json'),'utf8')).status,'pending');assert.equal(readlinkSync(observerLink),join(observerCases.dir,'bloodbank-platform'));
  const interruptedBefore=tree(observerCases.home);observerCases.json(observerCases.run(['onboard','--employee','specialist','--dry-run']));assert.deepEqual(tree(observerCases.home),interruptedBefore);observerCases.json(observerCases.run(['onboard','--employee','specialist']));assert.equal(JSON.parse(readFileSync(join(observerCases.desk,'.flume-specialist.json'),'utf8')).status,'complete');assert.equal(observerCases.json(observerCases.run(['onboard','--employee','specialist'])).changed,false);
  const readonlyLock=await fixture('observer-lock-preview');mkdirSync(join(readonlyLock.fleet,'profiles'));
  const absentLock=join(readonlyLock.fleet,'profiles/.specialist.config.lock');assert.equal(existsSync(absentLock),false);
  readonlyLock.json(readonlyLock.run(['hire','--definition',readonlyLock.definition,'--dry-run','--json']));assert.equal(existsSync(absentLock),false);
  readonlyLock.json(readonlyLock.run(['hire','--definition',readonlyLock.definition]));unlinkSync(absentLock);
  const noLockBefore=tree(readonlyLock.home),noLock=readonlyLock.json(readonlyLock.run(['onboard','--employee','specialist','--dry-run','--json']));
  assert.equal(noLock.projection.profile_lock,'absent_unlocked_preview');assert.equal(existsSync(absentLock),false);assert.deepEqual(tree(readonlyLock.home),noLockBefore);
  const missingLink=join(readonlyLock.profile,'plugins/bloodbank-platform');unlinkSync(missingLink);
  const beforeMissing=tree(readonlyLock.home),lockPreview=readonlyLock.json(readonlyLock.run(['onboard','--employee','specialist','--dry-run','--json']));
  assert.equal(lockPreview.projection.profile_lock,'absent_unlocked_preview');assert.deepEqual(lockPreview.observer.changed,['plugins/bloodbank-platform']);assert.equal(existsSync(absentLock),false);assert.deepEqual(tree(readonlyLock.home),beforeMissing);
  const lockAudit=readonlyLock.run(['audit','--employee','specialist','--json']);assert.notEqual(lockAudit.status,0);assert.match(lockAudit.stdout,/Profile config lock absent/);assert.equal(JSON.parse(lockAudit.stdout).observer_readiness.installed,null);assert.equal(existsSync(absentLock),false);
  assert.equal(readonlyLock.json(readonlyLock.run(['onboard','--employee','specialist','--json'])).changed,true);assert.ok(lstatSync(absentLock).isFile());assert.equal(readlinkSync(missingLink),join(readonlyLock.dir,'bloodbank-platform'));assert.equal(readonlyLock.json(readonlyLock.run(['onboard','--employee','specialist','--json'])).changed,false);
  for(const variant of ['symlink','dangling','directory','fifo']){
    rmSync(absentLock,{force:true});if(variant==='directory')mkdirSync(absentLock);else if(variant==='fifo')assert.equal(spawnSync('mkfifo',[absentLock]).status,0);else symlinkSync(join(readonlyLock.dir,variant==='symlink'?'agent.yaml':'missing-lock-target'),absentLock);
    const s=lstatSync(absentLock),before=tree(readonlyLock.home);
    for(const args of [['onboard','--employee','specialist','--dry-run','--json'],['onboard','--employee','specialist','--json']]){const r=readonlyLock.run(args);assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,/profile config lock/);assert.deepEqual(tree(readonlyLock.home),before);assert.equal(lstatSync(absentLock).ino,s.ino);}
    if(variant==='directory')rmSync(absentLock,{recursive:true});else unlinkSync(absentLock);
  }
  pass('missing profile lock previews without writes, audit remains provisional, canonical apply repairs and refuses foreign locks');
  for(const which of ['base','delta']){
    const x=await fixture(`observer-proposed-${which}`);x.json(x.run(['hire','--definition',x.definition]));
    const path=which==='base'?join(x.fleet,'config.yaml'):join(x.profile,'config.delta.yaml');
    const prior=readFileSync(path,'utf8'),data=YAML.parse(prior);data.plugins={...data.plugins,disabled:['bloodbank-platform']};writeFileSync(path,YAML.stringify(data));
    const before=tree(x.home),marker=readFileSync(join(x.desk,'.flume-specialist.json'),'utf8');
    for(const args of [['onboard','--employee','specialist','--dry-run','--json'],['onboard','--employee','specialist','--json']]){
      const r=x.run(args);assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,/observer not enabled/);assert.deepEqual(tree(x.home),before);assert.equal(readFileSync(join(x.desk,'.flume-specialist.json'),'utf8'),marker);
    }
    const audit=x.run(['audit','--employee','specialist','--json']);assert.notEqual(audit.status,0);assert.match(audit.stdout,/observer not enabled/);
    writeFileSync(path,prior);
    // Reproduce the already-published stale disabled config from the rejected candidate.
    const cfg=join(x.profile,'config.yaml'),stale=YAML.parse(readFileSync(cfg,'utf8'));stale.plugins.disabled=['bloodbank-platform'];writeFileSync(cfg,YAML.stringify(stale));
    const receipt=join(x.profile,'specialist-projection.json'),record=JSON.parse(readFileSync(receipt,'utf8'));record.files['config.yaml']=createHash('sha256').update(readFileSync(cfg)).digest('hex');writeFileSync(receipt,JSON.stringify(record,null,2)+'\n');
    const pending=JSON.parse(marker);pending.status='pending';writeFileSync(join(x.desk,'.flume-specialist.json'),JSON.stringify(pending,null,2)+'\n');
    const recovery=tree(x.home);x.json(x.run(['onboard','--employee','specialist','--dry-run','--json']));assert.deepEqual(tree(x.home),recovery);
    x.json(x.run(['onboard','--employee','specialist','--json']));assert.equal(JSON.parse(readFileSync(join(x.desk,'.flume-specialist.json'),'utf8')).status,'complete');
    assert.ok(x.json(x.run(['audit','--employee','specialist','--json'])).ok);assert.equal(x.json(x.run(['onboard','--employee','specialist','--json'])).changed,false);
  }
  pass('base-only and delta-only disabled proposed renders refuse without writes; stale disabled pending publication recovers');
  const disabledCase=await fixture('observer-disabled');const disabledBase=join(disabledCase.fleet,'config.yaml'),disabledConfig=YAML.parse(readFileSync(disabledBase,'utf8'));disabledConfig.plugins.enabled=['other'];writeFileSync(disabledBase,YAML.stringify(disabledConfig));const disabledBefore=tree(disabledCase.home);
  const disabled=disabledCase.run(['hire','--definition',disabledCase.definition,'--dry-run']);assert.notEqual(disabled.status,0);assert.match(disabled.stdout+disabled.stderr,/observer not enabled/);assert.deepEqual(tree(disabledCase.home),disabledBefore);
  // Hermes gives plugins.disabled precedence over enabled: neither a fresh hire
  // nor an installed profile audit may describe this as a working observer.
  const disabledOverride=await fixture('observer-disabled-override');disabledOverride.json(disabledOverride.run(['hire','--definition',disabledOverride.definition]));
  const disabledBasePath=join(disabledOverride.fleet,'config.yaml'),disabledBaseConfig=YAML.parse(readFileSync(disabledBasePath,'utf8'));disabledBaseConfig.plugins.disabled=['bloodbank-platform'];writeFileSync(disabledBasePath,YAML.stringify(disabledBaseConfig));
  const disabledProfilePath=join(disabledOverride.profile,'config.yaml'),disabledProfileConfig=YAML.parse(readFileSync(disabledProfilePath,'utf8'));disabledProfileConfig.plugins.disabled=['bloodbank-platform'];writeFileSync(disabledProfilePath,YAML.stringify(disabledProfileConfig));
  const disabledSnapshot=tree(disabledOverride.home);for(const args of [['audit','--employee','specialist','--json'],['onboard','--employee','specialist','--dry-run','--json'],['onboard','--employee','specialist','--json']]){const refused=disabledOverride.run(args);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,/observer not enabled/);if(args[0]==='audit'){const status=JSON.parse(refused.stdout).observer_readiness;assert.deepEqual(status,{installed:null,profile_linked:null,hook_loading:'unverified',live_reply:'unverified'});}assert.deepEqual(tree(disabledOverride.home),disabledSnapshot);}
  const freshDisabled=await fixture('observer-fresh-disabled');const freshConfig=join(freshDisabled.fleet,'config.yaml'),freshBase=YAML.parse(readFileSync(freshConfig,'utf8'));freshBase.plugins.disabled=['bloodbank-platform'];writeFileSync(freshConfig,YAML.stringify(freshBase));const freshBefore=tree(freshDisabled.home);assert.match(freshDisabled.run(['hire','--definition',freshDisabled.definition]).stdout,/observer not enabled/);assert.deepEqual(tree(freshDisabled.home),freshBefore);
  for(const [label,relative,mutate,needle] of [
    ['missing-init','__init__.py',path=>unlinkSync(path),/entrypoint unavailable/],
    ['missing-adapter','bloodbank_hermes_gateway/adapter.py',path=>unlinkSync(path),/entrypoint unavailable/],
    ['missing-hook','bloodbank_hermes_gateway/plugin.py',path=>unlinkSync(path),/entrypoint unavailable/],
    ['wrong-manifest','plugin.yaml',path=>writeFileSync(path,'name: foreign\nkind: platform\n'),/manifest invalid/],
    ['missing-register','__init__.py',path=>writeFileSync(path,'pass\n'),/entrypoint invalid/],
    ['missing-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,'def register_hooks(ctx):\n    pass\n'),/entrypoint invalid/],
    ['disconnected-shim','__init__.py',path=>writeFileSync(path,'from missing_nonexistent_module import register\n'),/entrypoint invalid/],
    ['disconnected-package','bloodbank_hermes_gateway/__init__.py',path=>writeFileSync(path,'from .wrong import register\n'),/entrypoint invalid/],
    ['disconnected-adapter-import','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .other import register_hooks\ndef register(ctx):\n    register_hooks(ctx)\n'),/entrypoint invalid/],
    ['noop-adapter','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .plugin import register_hooks\ndef register(ctx):\n    pass\n'),/entrypoint invalid/],
    ['unreachable-adapter','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .plugin import register_hooks\ndef register(ctx):\n    return\n    register_hooks(ctx)\n'),/entrypoint invalid/],
    ['unreachable-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,'def pre_llm_call(**p): pass\ndef post_llm_call(**p): pass\ndef on_session_end(**p): pass\ndef register_hooks(ctx): pass\ndef never(ctx):\n    ctx.register_hook("pre_llm_call", pre_llm_call)\n    ctx.register_hook("post_llm_call", post_llm_call)\n    ctx.register_hook("on_session_end", on_session_end)\n'),/entrypoint invalid/],
    ['undefined-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,'def register_hooks(ctx):\n    ctx.register_hook("pre_llm_call", pre_llm_call)\n    ctx.register_hook("post_llm_call", post_llm_call)\n    ctx.register_hook("on_session_end", on_session_end)\n'),/entrypoint invalid/],
    ['generator-adapter','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .plugin import register_hooks\ndef register(ctx):\n    register_hooks(ctx)\n    yield None\n'),/entrypoint invalid/],
    ['yieldfrom-adapter','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .plugin import register_hooks\ndef register(ctx):\n    register_hooks(ctx)\n    yield from ()\n'),/entrypoint invalid/],
    ['async-adapter','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .plugin import register_hooks\nasync def register(ctx):\n    register_hooks(ctx)\n'),/entrypoint invalid/],
    ['async-generator-adapter','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'from .plugin import register_hooks\nasync def register(ctx):\n    register_hooks(ctx)\n    yield None\n'),/entrypoint invalid/],
    ['generator-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,readFileSync(path,'utf8')+'    yield None\n'),/entrypoint invalid/],
    ['yieldfrom-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,readFileSync(path,'utf8')+'    yield from ()\n'),/entrypoint invalid/],
    ['async-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,readFileSync(path,'utf8').replace('def register_hooks(ctx):','async def register_hooks(ctx):')),/entrypoint invalid/],
    ['async-generator-hooks','bloodbank_hermes_gateway/plugin.py',path=>writeFileSync(path,readFileSync(path,'utf8').replace('def register_hooks(ctx):','async def register_hooks(ctx):')+'    yield None\n'),/entrypoint invalid/],
    ['malformed-syntax','bloodbank_hermes_gateway/adapter.py',path=>writeFileSync(path,'def register(:\n'),/entrypoint invalid/],
  ]){
    const x=await fixture(`observer-${label}`),source=join(x.dir,'bloodbank-platform',relative);x.json(x.run(['hire','--definition',x.definition]));mutate(source);
    const before=tree(x.home),audit=x.run(['audit','--employee','specialist','--json']);assert.notEqual(audit.status,0);assert.match(audit.stdout,needle);assert.deepEqual(JSON.parse(audit.stdout).observer_readiness,{installed:null,profile_linked:null,hook_loading:'unverified',live_reply:'unverified'});
    for(const args of [['onboard','--employee','specialist','--dry-run'],['onboard','--employee','specialist']]){const refused=x.run(args);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,needle);assert.deepEqual(tree(x.home),before);}
    if(/(?:generator|yieldfrom|async)/u.test(label)){
      const fresh=await fixture(`fresh-${label}`);mutate(join(fresh.dir,'bloodbank-platform',relative));const freshBefore=tree(fresh.home);
      const refused=fresh.run(['hire','--definition',fresh.definition,'--json']);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,needle);assert.deepEqual(tree(fresh.home),freshBefore);
    }
  }
  const nested=await fixture('observer-nested-generator');
  const nestedAdapter=join(nested.dir,'bloodbank-platform/bloodbank_hermes_gateway/adapter.py'),nestedPlugin=join(nested.dir,'bloodbank-platform/bloodbank_hermes_gateway/plugin.py');
  writeFileSync(nestedAdapter,readFileSync(nestedAdapter,'utf8').replace('    register_hooks(ctx)','    def helper():\n        yield None\n    register_hooks(ctx)'));
  writeFileSync(nestedPlugin,readFileSync(nestedPlugin,'utf8').replace('def register_hooks(ctx):','def register_hooks(ctx):\n    def helper():\n        yield from ()'));
  nested.json(nested.run(['hire','--definition',nested.definition]));assert.ok(nested.json(nested.run(['audit','--employee','specialist','--json'])).ok);
  const sourceNoExec=await fixture('observer-no-exec');
  const shim=join(sourceNoExec.dir,'bloodbank-platform/__init__.py'),sentinel=join(sourceNoExec.dir,'executed');writeFileSync(shim,`from bloodbank_hermes_gateway import register\nopen(${JSON.stringify(sentinel)}, "w").write("executed")\n`);
  sourceNoExec.json(sourceNoExec.run(['hire','--definition',sourceNoExec.definition,'--json']));
  assert.ok(sourceNoExec.json(sourceNoExec.run(['audit','--employee','specialist','--json'])).ok);assert.equal(existsSync(sentinel),false);
  const disconnectedFresh=await fixture('observer-fresh-disconnected');writeFileSync(join(disconnectedFresh.dir,'bloodbank-platform/__init__.py'),'from missing_nonexistent_module import register\n');
  const disconnectedBefore=tree(disconnectedFresh.home),freshRefusal=disconnectedFresh.run(['hire','--definition',disconnectedFresh.definition,'--json']);assert.notEqual(freshRefusal.status,0);assert.match(freshRefusal.stdout+freshRefusal.stderr,/entrypoint invalid/);assert.deepEqual(tree(disconnectedFresh.home),disconnectedBefore);
  pass('disconnected fresh source refuses before publication and structural checks never execute plugin code');
  pass('disabled precedence and incomplete plugin chain refuse hire/refresh and audit without executing source or altering owned state');
  pass('observer install, preview, missing/foreign/dangling link, source and config gates remain non-destructive; live reply stays unverified');
  const catalogOptions={registryRoot:drift.catalog,home:drift.home,stateHome:drift.env.XDG_STATE_HOME};assert.ok((await addSetSkills('first',['beta'],catalogOptions)).ok);assert.equal(drift.inspect().status,6);
  const sameSet=drift.json(drift.run(['onboard','--employee','specialist','--json']));assert.ok(sameSet.changed);assert.deepEqual(sameSet.skills,['alpha','beta']);assert.equal(readlinkSync(join(drift.desk,'.agents/skills/beta')),join(drift.catalog,'all-skills/beta'));assert.deepEqual(drift.json(drift.inspect()).data.managed.map(s=>s.name).sort(),['alpha','beta','global']);
  const sameSetSnapshot=tree(drift.home);assert.equal(drift.json(drift.run(['onboard','--employee','specialist','--json'])).changed,false);assert.deepEqual(tree(drift.home),sameSetSnapshot);pass('same selected catalog set can change membership and converge without a definition edit');
  const handwritten=join(drift.profile,'skills/foreign');mkdirSync(handwritten);writeFileSync(join(handwritten,'SKILL.md'),'handwritten skill');const handwrittenSnapshot=tree(drift.home);assert.equal(drift.json(drift.run(['onboard','--employee','specialist','--json'])).changed,false);assert.deepEqual(tree(drift.home),handwrittenSnapshot);pass('unselected handwritten profile skill is preserved outside the managed selection');
  const bound=await fixture('bound-employee');bound.json(bound.run(['hire','--definition',bound.definition]));
  const second=structuredClone(bound.contract);second.id='second';second.memory.write_bank='agent-second';const secondDefinition=join(bound.dir,'second.yaml');writeFileSync(secondDefinition,YAML.stringify(second));bound.json(bound.run(['hire','--definition',secondDefinition]));
  writeFileSync(join(bound.desk,'agent.yaml'),YAML.stringify(second));const bothBefore=tree(bound.home);const wrongEmployee=bound.run(['onboard','--employee','specialist']);assert.notEqual(wrongEmployee.status,0);assert.match(wrongEmployee.stdout,/Employee definition identity mismatch/);assert.deepEqual(tree(bound.home),bothBefore);assert.notEqual(bound.run(['audit','--employee','specialist']).status,0);assert.deepEqual(tree(bound.home),bothBefore);pass('requested employee stays bound when its definition is edited into another hired identity');
  const reserved=await fixture('reserved-default');reserved.contract.id='default';reserved.contract.memory.write_bank='agent-default';reserved.save();const reservedBefore={home:tree(reserved.home),catalog:tree(reserved.catalog)};const reservedResult=reserved.run(['hire','--definition',reserved.definition]);assert.notEqual(reservedResult.status,0);assert.match(reservedResult.stdout,/Reserved Hermes profile identity/);assert.deepEqual({home:tree(reserved.home),catalog:tree(reserved.catalog)},reservedBefore);pass('reserved default refuses without employee or fleet effects');
  const foreign=await fixture('foreign-catalog',true);const foreignCatalog=join(foreign.dir,'foreign/skillex');for(const path of ['all-skills','sets'])mkdirSync(join(foreignCatalog,path),{recursive:true});foreign.json(foreign.run(['hire','--definition',foreign.definition],{},foreignCatalog));const foreignBefore=tree(foreignCatalog);assert.equal(foreign.json(foreign.run(['onboard','--employee','specialist'],{},foreignCatalog)).changed,false);assert.deepEqual(tree(foreignCatalog),foreignBefore);pass('onboarding pins the prepared catalog from foreign catalog CWD without an environment override');
  const overrides=await fixture('abbreviated-overrides');overrides.json(overrides.run(['hire','--definition',overrides.definition]));for(const arg of ['--prov','--prov=foreign','--profi','--api-k=foreign','--base-u','--provider','--api-key','--base-url','-pother']){const refused=overrides.run(['launch','specialist','--','chat',arg],{FIXTURE_ACCESS:'yes'});assert.notEqual(refused.status,0);assert.match(refused.stderr,/refuses profile or inference overrides/);assert.equal(existsSync(overrides.env.LAUNCH_RECEIPT),false);}pass('abbreviated and full access/profile overrides refuse before launching');
  const credentialFailure=await fixture('gateway-failure');
  const gatewayProgram=readFileSync(join(credentialFailure.bin,'gateway-tokens.py'),'utf8');
  writeFileSync(join(credentialFailure.bin,'gateway-tokens.py'),gatewayProgram.replace("print(f\"{name}: existing token;", "import os\nif os.environ.get('FIXTURE_MINT_FAIL') == '1': sys.exit(1)\nprint(f\"{name}: existing token;"));
  const failedMint=credentialFailure.run(['hire','--definition',credentialFailure.definition],{FIXTURE_MINT_FAIL:'1'});
  assert.notEqual(failedMint.status,0);
  assert.match(failedMint.stdout+failedMint.stderr,/gateway-mint-or-confirm-failed/);
  const pendingCredentialPath=join(credentialFailure.desk,'.flume-specialist.json');
  assert.equal(JSON.parse(readFileSync(pendingCredentialPath,'utf8')).status,'pending');
  const failedRetry=credentialFailure.run(['onboard','--employee','specialist'],{FIXTURE_MINT_FAIL:'1'});
  assert.notEqual(failedRetry.status,0,'gateway failure cannot turn a pending employee complete');
  assert.equal(JSON.parse(readFileSync(pendingCredentialPath,'utf8')).status,'pending');
  const repairedCredential=credentialFailure.json(credentialFailure.run(['onboard','--employee','specialist','--json']));
  assert.equal(repairedCredential.credential.token,'confirmed');
  assert.equal(JSON.parse(readFileSync(pendingCredentialPath,'utf8')).status,'complete');
  const credentialStable=tree(credentialFailure.home);
  credentialFailure.json(credentialFailure.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(tree(credentialFailure.home),credentialStable);
  pass('gateway failure leaves specialist pending; failed onboard cannot publish; successful repeat converges');
  const pending=await fixture('pending-completion');pending.json(pending.run(['hire','--definition',pending.definition]));const pendingPath=join(pending.desk,'.flume-specialist.json'),pendingMarker=JSON.parse(readFileSync(pendingPath,'utf8'));pendingMarker.status='pending';writeFileSync(pendingPath,JSON.stringify(pendingMarker));const pendingBefore=tree(pending.home);for(const args of [['audit','--employee','specialist'],['launch','specialist','--','chat']]){const refused=pending.run(args,{FIXTURE_ACCESS:'yes'});assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,/Incomplete specialist publication/);}assert.deepEqual(tree(pending.home),pendingBefore);assert.equal(pending.json(pending.run(['onboard','--employee','specialist'])).changed,true);const pendingComplete=tree(pending.home);assert.equal(pending.json(pending.run(['onboard','--employee','specialist'])).changed,false);assert.deepEqual(tree(pending.home),pendingComplete);pass('pending publication blocks audit/launch and marker-only completion reports a real change');
  const contractDrift=await fixture('contract-drift');contractDrift.json(contractDrift.run(['hire','--definition',contractDrift.definition]));const contractPath=join(contractDrift.desk,'contract.yaml'),expectedContract=readFileSync(contractPath,'utf8');writeFileSync(contractPath,'drifted contract\n');const refused=contractDrift.run(['audit','--employee','specialist']);assert.notEqual(refused.status,0);assert.match(refused.stdout+refused.stderr,/Desk contract differs/);const healed=contractDrift.run(['launch','specialist','--','chat'],{FIXTURE_ACCESS:'yes'});assert.doesNotMatch(healed.stdout+healed.stderr,/Desk contract differs/);assert.equal(readFileSync(contractPath,'utf8'),expectedContract);writeFileSync(contractPath,'drifted contract\n');assert.equal(contractDrift.json(contractDrift.run(['onboard','--employee','specialist'])).changed,true);assert.equal(readFileSync(contractPath,'utf8'),expectedContract);const repairedContract=tree(contractDrift.home);assert.equal(contractDrift.json(contractDrift.run(['onboard','--employee','specialist'])).changed,false);assert.deepEqual(tree(contractDrift.home),repairedContract);pass('contract drift is audited, healed by launch, repaired and counted while the next refresh preserves bytes/mtimes');
  const bindings=await fixture('portable-bindings');bindings.json(bindings.run(['hire','--definition',bindings.definition]));const extensions=YAML.parseDocument(readFileSync(bindings.registry,'utf8'));for(const group of ['plane','systemd'])extensions.setIn(['agents','specialist',group,'operator_note'],'keep');writeFileSync(bindings.registry,String(extensions));assert.equal(bindings.json(bindings.run(['onboard','--employee','specialist'])).changed,false);const cleanBindings=readFileSync(bindings.registry,'utf8');for(const [path,value] of [[['role_dir'],'/foreign/role'],[['plane','workspace'],'foreign'],[['plane','project_id'],'foreign'],[['plane','identifier'],'FOREIGN'],[['systemd','gateway_unit'],'foreign.service']]){const doc=YAML.parseDocument(cleanBindings);doc.setIn(['agents','specialist',...path],value);writeFileSync(bindings.registry,String(doc));const before=tree(bindings.home);for(const args of [['audit','--employee','specialist'],['onboard','--employee','specialist']]){const refused=bindings.run(args);assert.notEqual(refused.status,0);assert.match(refused.stdout,/Registry ownership conflict/);}assert.deepEqual(tree(bindings.home),before);}writeFileSync(bindings.registry,cleanBindings);pass('contradictory portable bindings refuse audit/refresh while unrelated record extensions survive');
  const memories=await fixture('registry-memory');memories.json(memories.run(['hire','--definition',memories.definition]));const correctMemory=readFileSync(memories.registry,'utf8');for(const [key,value] of [['write_bank','agent-other'],['recall_banks',['agent-specialist','docker']]]){const doc=YAML.parseDocument(correctMemory);doc.setIn(['agents','specialist','hindsight',key],value);writeFileSync(memories.registry,String(doc));const before=tree(memories.home);const audited=memories.run(['audit','--employee','specialist','--json']);assert.notEqual(audited.status,0);assert.match(audited.stdout,new RegExp(`Record differs: hindsight.${key}`));const refused=memories.run(['launch','specialist','--','chat'],{FIXTURE_ACCESS:'yes'});assert.notEqual(refused.status,0);assert.match(refused.stderr,new RegExp(`Record differs: hindsight.${key}`));assert.equal(existsSync(memories.env.LAUNCH_RECEIPT),false);assert.deepEqual(tree(memories.home),before);}pass('registry write-bank and recall-scope mismatches independently fail audit and launch');
  const provenance=await fixture('portable-provenance');provenance.json(provenance.run(['hire','--definition',provenance.definition]));const projectsPath=join(provenance.dir,'projects.yaml');writeFileSync(projectsPath,'schema_version: 1\nprojects: {}\n');const correctProvenance=readFileSync(provenance.registry,'utf8');for(const [key,value] of [['identity','other'],['profile_name','other'],['desk_path',join(provenance.home,'foreign')],['definition_path',join(provenance.desk,'other.yaml')]]){const doc=YAML.parseDocument(correctProvenance);doc.setIn(['agents','specialist',key],value);writeFileSync(provenance.registry,String(doc));const row=provenance.json(provenance.run(['roster','--agent','specialist','--agent-registry',provenance.registry,'--project-registry',projectsPath,'--json'])).data.rows[0];assert.ok(row.findings.includes('specialist-employment-invalid'),key);}pass('public roster reports each identity/profile/desk/definition provenance inconsistency');
  for(const kind of ['directory','fifo']){const nonregular=await fixture(`definition-${kind}`);nonregular.json(nonregular.run(['hire','--definition',nonregular.definition]));const path=join(nonregular.desk,'agent.yaml');unlinkSync(path);if(kind==='directory')mkdirSync(path);else assert.equal(spawnSync('mkfifo',[path]).status,0);const projects=join(nonregular.dir,'projects.yaml');writeFileSync(projects,'schema_version: 1\nprojects: {}\n');const output=spawnSync(process.execPath,[cli,'roster','--agent','specialist','--agent-registry',nonregular.registry,'--project-registry',projects,'--json'],{env:nonregular.env,encoding:'utf8',timeout:3000});const row=nonregular.json(output).data.rows[0];assert.equal(row.definition_path.state,'unresolved');assert.ok(row.findings.includes('specialist-desk-unusable'));}pass('public roster marks directory/FIFO definitions unusable without opening them');
  for(const mode of ['initial','refresh']){const interrupted=await fixture(`interrupted-${mode}`);if(mode==='refresh'){interrupted.json(interrupted.run(['hire','--definition',interrupted.definition]));interrupted.contract.charter.purpose='Interrupted new charter';interrupted.save();}const failed=interrupted.run([mode==='initial'?'hire':'onboard','--definition',interrupted.definition],{FLUME_TEST_SPECIALIST_INTERRUPT_AFTER:'SOUL.md'});assert.notEqual(failed.status,0);assert.match(failed.stdout,/Partial specialist projection/);const before=tree(interrupted.home);const preview=interrupted.json(interrupted.run(['onboard','--employee','specialist','--dry-run']));assert.ok(preview.projection.changed.includes('.specialist-pending.json'));assert.deepEqual(tree(interrupted.home),before);const recovered=interrupted.json(interrupted.run(['onboard','--employee','specialist']));assert.ok(recovered.changed);assert.equal(existsSync(join(interrupted.profile,'.specialist-pending.json')),false);assert.ok(interrupted.json(interrupted.run(['audit','--employee','specialist'])).ok);const complete=tree(interrupted.home);assert.equal(interrupted.json(interrupted.run(['onboard','--employee','specialist'])).changed,false);assert.deepEqual(tree(interrupted.home),complete);}pass('interrupted initial hire and refresh preview without writes, recover and converge');
  const x=await fixture('owned-charter');x.json(x.run(['hire','--definition',x.definition]));writeFileSync(join(x.profile,'SOUL.md'),'handwritten replacement');const untouched=tree(x.home);assert.notEqual(x.run(['onboard','--employee','specialist']).status,0);assert.deepEqual(tree(x.home),untouched);pass('handwritten owned charter refuses rather than adopting');
  const c=await fixture('concurrent');const invoke=()=>new Promise(resolveRun=>{const child=spawn(process.execPath,[cli,'hire','--definition',c.definition,'--json'],{env:{...c.env,OP_MEMBER_READ:'yes'},cwd:c.dir,stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.on('close',code=>resolveRun({code,output}));});const concurrent=await Promise.all([invoke(),invoke()]);assert.deepEqual(concurrent.map(r=>r.code).sort(),[0,1]);assert.ok(c.json(c.run(['audit','--employee','specialist','--json'])).ok);pass('concurrent hires serialize with exactly one winner');
  const noRuntime=f.run(['launch','specialist','--','chat'],{FIXTURE_ACCESS:'yes',HERMES_FLEET_BIN:join(f.bin,'missing')});assert.notEqual(noRuntime.status,0);assert.match(noRuntime.stderr,/Deployment dependency: declared Hermes runtime unavailable/);pass('missing declared runtime refuses; PATH cannot substitute for a pin');
  assert.notEqual(f.run(['onboard','--employee','../other']).status,0);assert.notEqual(f.run(['onboard','--employee','specialist','--definition',f.definition]).status,0);
  const pin=join(f.bin,'pinned-hermes');writeFileSync(pin,readFileSync(join(f.bin,'hermes')),{mode:0o755});writeFileSync(join(f.bin,'hermes'),'#!/usr/bin/env node\nprocess.exit(42);\n',{mode:0o755});assert.equal(f.run(['launch','specialist','--','chat'],{FIXTURE_ACCESS:'yes',HERMES_FLEET_BIN:pin}).status,0);pass('explicit declared runtime wins over a different executable on PATH');
  const fleetEnv=join(f.dir,'fleet.env');writeFileSync(fleetEnv,`HERMES_FLEET_BIN="${pin}"\n`);assert.equal(f.run(['launch','specialist','--cwd',f.dir,'--','chat'],{FIXTURE_ACCESS:'yes',HERMES_FLEET_BIN:undefined,HERMES_FLEET_ENV:fleetEnv}).status,0);assert.equal(JSON.parse(readFileSync(f.env.LAUNCH_RECEIPT,'utf8')).cwd,f.dir);pass('trusted fleet-env runtime pin and explicitly requested working directory reach the child');
  const partial=await fixture('partial');
  await withLock('skillex:activation:v2',async()=>{const failed=partial.run(['hire','--definition',partial.definition,'--json']);assert.notEqual(failed.status,0);assert.match(failed.stdout,/Partial specialist projection/);},{home:partial.home,stateHome:partial.env.XDG_STATE_HOME});
  assert.equal(JSON.parse(readFileSync(join(partial.desk,'.flume-specialist.json'),'utf8')).status,'pending');partial.json(partial.run(['onboard','--employee','specialist','--json']));
  partial.contract.skills={set:'second'};partial.contract.charter.purpose='Recovered charter';partial.save();
  await withLock('skillex:activation:v2',async()=>{const failed=partial.run(['onboard','--definition',partial.definition,'--json']);assert.notEqual(failed.status,0);assert.match(failed.stdout,/Partial specialist projection/);},{home:partial.home,stateHome:partial.env.XDG_STATE_HOME});
  const recovered=partial.json(partial.run(['onboard','--employee','specialist','--json']));assert.deepEqual(recovered.skills,['beta']);assert.ok(partial.json(partial.run(['audit','--employee','specialist','--json'])).ok);assert.equal(partial.json(partial.run(['onboard','--employee','specialist','--json'])).changed,false);pass('real Skillex lock failure reports partial hire/refresh and converges after retry');
  // FLUME-65: Hermes sets a home to 0700 the first time anything loads it. When that lands while Skillex links the
  // new desk's skills, the desk no longer looks like the one the sync started on, and the sync stops part way.
  const disturb=x=>{
    const hook=join(x.dir,'disturb.mjs');
    writeFileSync(hook,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const rename=fs.promises.rename;let links=0;
fs.promises.rename=async(from,to)=>{const done=await rename(from,to);
  if(String(from).endsWith('-new')&&String(to).includes('/profiles/specialist/skills/')&&!links++){
    if(process.env.FIXTURE_DISTURB==='chmod')fs.chmodSync(process.env.FIXTURE_PROFILE,0o750);
    else throw Object.assign(new Error('fixture: stopped after the first link'),{code:'EIO'});}
  return done;};
syncBuiltinESMExports();
`);
    return how=>({NODE_OPTIONS:`--import=${hook}`,FIXTURE_DISTURB:how,FIXTURE_PROFILE:x.profile});
  };
  const moved=await fixture('profile-moved');
  const settled=moved.json(moved.run(['hire','--definition',moved.definition,'--json'],disturb(moved)('chmod')));
  assert.equal(lstatSync(moved.profile).mode&0o777,0o750,'the fixture changed the desk during the sync');
  assert.deepEqual(settled.selection.applied.filter(change=>change.startsWith('create ')).sort(),['create alpha','create global']);
  assert.equal(moved.inspect().status,0);assert.ok(moved.json(moved.run(['audit','--employee','specialist','--json'])).ok);
  pass('a desk that changes under the skill sync is synced again: the hire converges on its own');
  const stopped=await fixture('sync-stopped');
  const half=stopped.run(['hire','--definition',stopped.definition,'--json'],disturb(stopped)('stop'));
  assert.notEqual(half.status,0);assert.match(half.stdout,/E_PROFILE_PARTIAL/);
  const recovery=`recover with: skillex profile sync specialist --project ${join(stopped.profile,'.skillex-selection')} --skillex-only`;
  assert.ok(JSON.parse(half.stdout).error.includes(recovery),half.stdout);
  assert.match(stopped.inspect().stdout,/W_PROFILE_RECOVERY_PENDING/);
  const halfway=tree(stopped.home),planned=stopped.json(stopped.run(['onboard','--employee','specialist','--dry-run','--json']));
  assert.deepEqual(planned.selection.changes,[`recover ${join(stopped.profile,'skills')}`]);assert.deepEqual(tree(stopped.home),halfway);
  stopped.json(stopped.run(['onboard','--employee','specialist','--json']));
  assert.equal(stopped.inspect().status,0);assert.ok(stopped.json(stopped.run(['audit','--employee','specialist','--json'])).ok);
  pass('a hire stopped part way names the exact recovery command, and onboard alone recovers the desk');
  assert.equal(lstatSync(stopped.profile).mode&0o777,0o700,'a new desk starts with the mode Hermes gives a home');
  pass('a new desk is private from the start, so the first Hermes process that loads it changes nothing');
  const fleetDefault=await fixture('fleet-bloodbank-default');
  fleetDefault.json(fleetDefault.run(['hire','--definition',fleetDefault.definition]));
  const freshRow=()=>YAML.parse(readFileSync(fleetDefault.registry,'utf8')).agents.specialist;
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'},'a fresh hire advertises the routable fleet contract');
  // The legacy canonical writer force-disabled every portable specialist
  // (`enabled: false`, no routing identity) and the gateway refused to route to
  // them. Reproduce that legacy row shape, then prove the new contract.
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.setIn(['agents','specialist','bloodbank'],{enabled:false});writeFileSync(fleetDefault.registry,String(doc));}
  const quarantined=fleetDefault.json(fleetDefault.run(['audit','--employee','specialist','--json']));
  assert.ok(quarantined.ok,'an explicit strict false is the operator quarantine and passes audit');
  fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(freshRow().bloodbank,{enabled:false,gateway_scope:'fleet',target_agent_id:'specialist'},'onboarding must never revert an explicit quarantine but still backfills the routing identity');
  // Absent block entirely: audit reports drift (missing route metadata)...
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.deleteIn(['agents','specialist','bloodbank']);writeFileSync(fleetDefault.registry,String(doc));}
  const absentRun=fleetDefault.run(['audit','--employee','specialist','--json']);
  assert.notEqual(absentRun.status,0,'a record without the fleet routing identity is drift');
  const absent=JSON.parse(absentRun.stdout);
  assert.equal(absent.ok,false);
  assert.ok(absent.problems.some(problem=>/bloodbank/.test(problem)),JSON.stringify(absent.problems));
  // ...and an empty mapping (every leaf deleted) is drift too.
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.setIn(['agents','specialist','bloodbank'],doc.createNode({}));writeFileSync(fleetDefault.registry,String(doc));}
  assert.notEqual(fleetDefault.run(['audit','--employee','specialist','--json']).status,0,'a bloodbank mapping with no route metadata is drift');
  fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'},'absent means enabled: onboarding backfills the routable fleet contract');
  assert.ok(fleetDefault.json(fleetDefault.run(['audit','--employee','specialist','--json'])).ok);
  // An existing mapping is edited leaf-by-leaf: its comments and unknown
  // operator fields survive the backfill (no whole-block replacement).
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.deleteIn(['agents','specialist','bloodbank','gateway_scope']);doc.deleteIn(['agents','specialist','bloodbank','target_agent_id']);doc.getIn(['agents','specialist','bloodbank'],true).set('operator_note','keep');doc.getIn(['agents','specialist','bloodbank'],true).commentBefore=' bloodbank comment\n';writeFileSync(fleetDefault.registry,String(doc));}
  fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist',operator_note:'keep'},'an existing mapping keeps unknown operator fields through the backfill');
  const rawBloodbank=readFileSync(fleetDefault.registry,'utf8');
  assert.ok(rawBloodbank.includes('bloodbank comment'),'an existing mapping keeps its comments through the backfill');
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.deleteIn(['agents','specialist','bloodbank','operator_note']);writeFileSync(fleetDefault.registry,String(doc));}
  // Absent enabled key with valid route metadata PASSES audit (fleet default:
  // addressable) and onboarding backfills only the enabled leaf.
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.deleteIn(['agents','specialist','bloodbank','enabled']);writeFileSync(fleetDefault.registry,String(doc));}
  assert.equal(freshRow().bloodbank.enabled,undefined);
  assert.deepEqual(YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8')).getIn(['agents','specialist','bloodbank'],true).items.map(({key})=>String(key)).sort(),['gateway_scope','target_agent_id'],'fixture sanity: scope/target still present');
  assert.ok(fleetDefault.json(fleetDefault.run(['audit','--employee','specialist','--json'])).ok,'absent enabled with valid route metadata is the fleet default and passes audit');
  fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'},'onboarding backfills the absent enabled leaf without touching valid metadata');
  // A malformed (non-mapping) block is drift that onboarding converges whole.
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.setIn(['agents','specialist','bloodbank'],'nope');writeFileSync(fleetDefault.registry,String(doc));}
  assert.notEqual(fleetDefault.run(['audit','--employee','specialist','--json']).status,0,'a malformed bloodbank record is drift');
  fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'},'a malformed record converges to the routable fleet contract');
  assert.ok(fleetDefault.json(fleetDefault.run(['audit','--employee','specialist','--json'])).ok);
  // A PRESENT non-boolean enabled is operator handwriting neither the writer
  // nor the audit coerces: onboard refuses before any write, the row is
  // untouched, and audit flags it.
  for(const invalid of ['false',null,1,['false']]){
    const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.setIn(['agents','specialist','bloodbank','enabled'],invalid);writeFileSync(fleetDefault.registry,String(doc));
    const before=readFileSync(fleetDefault.registry,'utf8');
    const refused=fleetDefault.run(['onboard','--employee','specialist','--json']);
    assert.notEqual(refused.status,0,`onboard must refuse present enabled ${JSON.stringify(invalid)}`);
    assert.match(refused.stdout+refused.stderr,/Bloodbank enabled for specialist must be a boolean/u,`refusal names the strict typing for ${JSON.stringify(invalid)}`);
    assert.equal(readFileSync(fleetDefault.registry,'utf8'),before,'refusal leaves the registry byte-identical');
    assert.notEqual(fleetDefault.run(['audit','--employee','specialist','--json']).status,0,`audit flags present enabled ${JSON.stringify(invalid)}`);
  }
  {const doc=YAML.parseDocument(readFileSync(fleetDefault.registry,'utf8'));doc.setIn(['agents','specialist','bloodbank','enabled'],true);writeFileSync(fleetDefault.registry,String(doc));}
  fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'});
  // Idempotent: a converged row re-onboards with changed=false and no rewrite.
  const idempotent=fleetDefault.json(fleetDefault.run(['onboard','--employee','specialist','--json']));
  assert.equal(idempotent.changed,false,'a converged row re-onboards without changes');
  assert.deepEqual(freshRow().bloodbank,{enabled:true,gateway_scope:'fleet',target_agent_id:'specialist'});
  pass('fleet-default Bloodbank: fresh rows route, explicit false survives, absent/malformed backfill on onboard, strict typing refuses without mutation');

  // Cross-session memory wiring: the Hindsight plugin reads ONLY hindsight/config.json, so every named agent's
  // recall scope, first-turn recall and bank mission must be projected there, and its working roots spelled absolutely.
  {
    const wiring=await fixture('memory-wiring');
    wiring.contract.memory.recall_banks=['33GOD','infra','HeyMa'];
    wiring.contract.workspaces=[{path:'~/work/jobs',bank:'jobhunting',note:'the pipeline lives here'},{path:'/srv/abs-root',bank:'33GOD'},{path:'~/work/plain'}];
    wiring.save();
    const hired=wiring.json(wiring.run(['hire','--definition',wiring.definition,'--json']));
    assert.deepEqual(hired.recall_banks,['agent-specialist','33GOD','infra','HeyMa'],'the registry row keeps only the declared recall banks');
    assert.deepEqual(hired.projection.recall_additional_banks,['33GOD','infra','HeyMa','jobhunting']);
    const memory=JSON.parse(readFileSync(join(wiring.profile,'hindsight/config.json'),'utf8'));
    assert.equal(memory.bank_id,'agent-specialist');
    assert.equal(memory.recall_sync,true,'turn 1 of a new session and every oneshot must recall');
    assert.equal(memory.recall_max_tokens,819,'the plugin spends recall_max_tokens per bank: 4096 shared by the 5 banks, not multiplied by them');
    assert.deepEqual(memory.recall_additional_banks,['33GOD','infra','HeyMa','jobhunting'],'exact case, declared then workspace banks, deduplicated, never the personal bank');
    assert.equal(typeof memory.bank_mission,'string');assert.ok(memory.bank_mission.length>20);
    assert.match(memory.bank_mission,/The Specialist/u);assert.match(memory.bank_mission,/Original charter/u);
    assert.doesNotMatch(memory.bank_mission,/generated|scheduling policy|handback/iu,'only the authored purpose feeds the derived mission');
    const soul=readFileSync(join(wiring.profile,'SOUL.md'),'utf8');
    assert.match(soul,/Where your work lives/u);
    assert.ok(soul.includes(`- ${wiring.desk}: your desk`),'the desk is spelled absolutely');
    assert.ok(soul.includes(`- ${wiring.home}/work/jobs (project bank: jobhunting): the pipeline lives here\n`),'~/ expands on the rendering host');
    assert.ok(soul.includes('- /srv/abs-root (project bank: 33GOD)\n'));
    assert.ok(soul.includes(`- ${wiring.home}/work/plain\n`));
    assert.doesNotMatch(soul,/- ~\//u);
    assert.match(soul,/Recall scope \(only these banks\): agent-specialist, 33GOD, infra, HeyMa, jobhunting\./u);
    assert.ok(wiring.json(wiring.run(['audit','--employee','specialist','--json'])).ok,'a projected desk with workspaces audits in good standing');
    pass('projection writes recall_sync, exact-case recall_additional_banks, a non-empty bank_mission and an absolute where-your-work-lives map');
    // A declared mission wins; changing workspaces re-renders through onboard.
    wiring.contract.memory.bank_mission='Remember the pipeline.';wiring.contract.workspaces=[{path:'~/work/other',bank:'DeLoDocs'}];wiring.save();
    wiring.json(wiring.run(['onboard','--definition',wiring.definition,'--json']));
    const again=JSON.parse(readFileSync(join(wiring.profile,'hindsight/config.json'),'utf8'));
    assert.equal(again.bank_mission,'Remember the pipeline.');assert.deepEqual(again.recall_additional_banks,['33GOD','infra','HeyMa','DeLoDocs']);
    assert.equal(again.recall_sync,true);assert.equal(again.recall_max_tokens,819);
    pass('a declared bank_mission wins and onboard re-projects changed workspaces');
    for(const [label,mutate,needle] of [
      ['relative workspace path',c=>{c.workspaces=[{path:'relative/dir'}];},/workspaces\.0\.path/u],
      ['unsafe workspace bank',c=>{c.workspaces=[{path:'~/ok',bank:'../escape'}];},/workspaces\.0\.bank/u],
      ['unknown workspace key',c=>{c.workspaces=[{path:'~/ok',extra:1}];},/Additional property not allowed: extra/u],
      ['empty mission',c=>{c.memory.bank_mission='';},/Schema validation failed: must NOT have fewer than 1 characters/u]]){
      const bad=await fixture(`workspace-${label.replace(/\W+/gu,'-')}`);mutate(bad.contract);bad.save();
      const refused=bad.run(['hire','--definition',bad.definition,'--dry-run','--json']);
      assert.notEqual(refused.status,0,label);assert.match(refused.stdout+refused.stderr,needle,label);
      assert.equal(existsSync(bad.profile),false);
    }
    pass('malformed workspaces and an empty bank_mission are refused before any mutation');
  }
  // FLUME-146: a specialist's domains bring their home and linked projects, read from the project registry on every render.
  {
    const d=await fixture('domains');
    const state=join(d.dir,'registry.json'),port=join(d.dir,'registry.port'),banks=join(d.dir,'banks.txt');
    const publish=(projects,specialist='specialist')=>writeFileSync(state,JSON.stringify({
      domains:{music:{name:'Music',repo_path:'/repos/MusicHome',domain:{specialist,projects}},other:{repo_path:'/repos/other',domain:{specialist:'someone-else',projects:['player']}}},
      projects:{player:{repo_path:'/repos/Player'},'long-id':{repo_path:'/repos/short'},third:{repo_path:'/repos/third'},lost:{repo_path:null},
        ...Object.fromEntries(Array.from({length:14},(_,i)=>[`extra-${i}`,{repo_path:`/repos/extra-${i}`}]))}}));
    publish(['player','long-id']);
    writeFileSync(banks,['infra','Player','short','third',...Array.from({length:14},(_,i)=>`extra-${i}`)].join('\n'));
    // spawnSync blocks this process, so the registry answers from its own.
    const server=spawn(process.execPath,['-e',`const fs=require("fs");const s=require("http").createServer((q,r)=>{r.setHeader("content-type","application/json");r.end(q.url==="/v1/registry"?fs.readFileSync(${JSON.stringify(state)}):"{}")});s.listen(0,"127.0.0.1",()=>{fs.writeFileSync(${JSON.stringify(port)}+".tmp",String(s.address().port));fs.renameSync(${JSON.stringify(port)}+".tmp",${JSON.stringify(port)})})`],{stdio:'ignore'});
    try{
      for(let i=0;i<200&&!existsSync(port);i++)await new Promise(done=>setTimeout(done,50));
      const up={PJ_PROJECT_REGISTRY:`http://127.0.0.1:${readFileSync(port,'utf8')}`,PJ_REGISTRY_URL:'',FLUME_HINDSIGHT_BANK_CHECK:'on',FLUME_HINDSIGHT_BANK_LIST_FILE:banks};
      const down={...up,PJ_PROJECT_REGISTRY:'http://127.0.0.1:1'};
      const soul=()=>readFileSync(join(d.profile,'SOUL.md'),'utf8'),recall=()=>JSON.parse(readFileSync(join(d.profile,'hindsight/config.json'),'utf8')).recall_additional_banks;
      d.contract.domains=['music'];d.contract.workspaces=[{path:'/repos/Player',bank:'infra',note:'mine, by hand'}];d.save();
      const offline=d.run(['hire','--definition',d.definition,'--dry-run','--json'],down);
      assert.equal(offline.status,0,'a registry outage never blocks a hire');assert.match(offline.stderr,/WARNING specialist: domains music not read, using only what agent\.yaml declares/u);
      assert.equal(JSON.parse(offline.stdout).projection.domains.source,'none');
      const hired=d.json(d.run(['hire','--definition',d.definition,'--json'],up));
      assert.deepEqual(hired.projection.domains.workspaces.map(w=>[w.path,w.bank]),[['/repos/MusicHome',undefined],['/repos/short','short']],'home first, then edges in order; the hand-written root is not repeated');
      assert.deepEqual(recall(),['infra','short'],'a home nobody has a bank for adds none, and the hand-written bank stands');
      assert.ok(soul().includes('- /repos/Player (project bank: infra): mine, by hand\n'));
      assert.ok(soul().includes('- /repos/MusicHome: Home of your music domain; read its AGENTS.md first.\n'));
      assert.ok(soul().includes('- /repos/short (project bank: short): Project in your music domain; its own PM owns the work there.\n'));
      assert.equal(readFileSync(join(d.desk,'agent.yaml'),'utf8'),readFileSync(d.definition,'utf8'),'nothing derived is written into the definition');
      assert.ok(d.json(d.run(['audit','--employee','specialist','--json'],up)).ok);
      const outage=d.run(['audit','--employee','specialist','--json'],down);
      assert.equal(outage.status,0,outage.stdout);assert.match(outage.stderr,/keeping the last derived workspaces/u);
      const settled=tree(d.home);assert.equal(d.json(d.run(['onboard','--employee','specialist','--json'],down)).changed,false);assert.deepEqual(tree(d.home),settled,'an outage changes nothing on the desk');
      pass('domains derive workspaces and recall banks from registry edges; hand-written entries win and an outage keeps the last derivation');
      publish(['player','long-id','third','lost']);
      const linked=d.run(['audit','--employee','specialist','--json'],up);assert.notEqual(linked.status,0);assert.match(linked.stdout,/Profile projection differs: SOUL\.md/u);
      const relinked=d.run(['onboard','--employee','specialist','--json'],up);assert.equal(JSON.parse(relinked.stdout).changed,true);
      assert.match(relinked.stderr,/domain "music" links project "lost", which the registry cannot place on disk; skipped/u);
      assert.deepEqual(recall(),['infra','short','third']);assert.ok(soul().includes('- /repos/third (project bank: third)'));
      pass('a project linked to the domain reaches its specialist on the next onboard, with agent.yaml untouched');
      publish(['player',...Array.from({length:14},(_,i)=>`extra-${i}`)]);
      const full=d.run(['onboard','--employee','specialist','--json'],up),many=JSON.parse(full.stdout).projection.domains.workspaces;
      assert.equal(many.length,11,'12 workspaces with the hand-written one');assert.equal(recall().length,7);assert.equal(many.filter(w=>w.bank).length,6);
      assert.match(full.stderr,/only 12 workspaces fit; left out: \/repos\/extra-10, \/repos\/extra-11, \/repos\/extra-12, \/repos\/extra-13/u);assert.match(full.stderr,/listed without their memory bank: extra-6, /u);
      pass('the derived set stops at 12 workspaces and 7 recall banks, and says what it left out');
      d.contract.domains=['other','ghost'];d.save();
      const wrong=d.run(['onboard','--definition',d.definition,'--json'],up);assert.equal(wrong.status,0,wrong.stderr);
      assert.match(wrong.stderr,/domain "other" names "someone-else" as its specialist, not "specialist"; nothing derived/u);assert.match(wrong.stderr,/domain "ghost" is not in the project registry/u);
      assert.deepEqual(recall(),['infra']);assert.doesNotMatch(soul(),/\/repos\/other/u);
      pass('a domain that names someone else, or does not exist, warns and adds nothing');
      d.contract.domains=['Not A Domain'];d.save();
      const malformed=d.run(['onboard','--definition',d.definition,'--json'],up);assert.notEqual(malformed.status,0);assert.match(malformed.stdout+malformed.stderr,/domains\.0/u);
      pass('a malformed domain id is refused');
    }finally{server.kill();}
  }
  // Recall banks are checked against the live bank list, case-preservingly; a dead bank is loud, never silent.
  {
    const live=await fixture('bank-warnings');
    const list=join(live.dir,'banks.txt');writeFileSync(list,'33GOD\nHeyMa\ninfra\n');
    live.contract.memory.recall_banks=['33god','infra','n8n'];live.contract.workspaces=[{path:'~/w',bank:'heyma'}];live.save();
    const env={FLUME_HINDSIGHT_BANK_CHECK:'on',FLUME_HINDSIGHT_BANK_LIST_FILE:list};
    const preview=live.run(['hire','--definition',live.definition,'--dry-run','--json'],env);
    assert.equal(preview.status,0,'a dead recall bank warns, it does not refuse');
    assert.match(preview.stderr,/WARNING specialist: recall bank "33god" does not exist in Hindsight \(bank ids are case-sensitive\); did you mean "33GOD"\?/u);
    assert.match(preview.stderr,/recall bank "n8n" does not exist in Hindsight; recall from it returns nothing/u);
    assert.match(preview.stderr,/recall bank "heyma" does not exist in Hindsight \(bank ids are case-sensitive\); did you mean "HeyMa"\?/u);
    assert.doesNotMatch(preview.stderr,/recall bank "infra"|agent-specialist/u,'a real bank and the personal bank are never flagged');
    const check=JSON.parse(preview.stdout).projection.bank_check;
    assert.equal(check.checked,true);assert.equal(check.warnings.length,3);
    const clean=await fixture('bank-clean');writeFileSync(join(clean.dir,'banks.txt'),'33GOD\ninfra\n');clean.contract.memory.recall_banks=['33GOD','infra'];clean.save();
    const quiet=clean.run(['hire','--definition',clean.definition,'--dry-run','--json'],{FLUME_HINDSIGHT_BANK_CHECK:'on',FLUME_HINDSIGHT_BANK_LIST_FILE:join(clean.dir,'banks.txt')});
    assert.equal(quiet.status,0);assert.doesNotMatch(quiet.stderr,/WARNING/u);assert.deepEqual(JSON.parse(quiet.stdout).projection.bank_check,{checked:true,warnings:[]});
    const offline=clean.run(['hire','--definition',clean.definition,'--dry-run','--json'],{FLUME_HINDSIGHT_BANK_CHECK:'on',FLUME_HINDSIGHT_BANK_LIST_FILE:join(clean.dir,'missing.txt')});
    assert.equal(offline.status,0);assert.equal(JSON.parse(offline.stdout).projection.bank_check.checked,false,'an unreadable bank list verifies nothing and implies no warning');
    pass('recall and workspace banks are validated case-preservingly against the live bank list: warn loudly, never refuse, never flag the personal bank');
  }
  console.log(`\n${count} specialist check groups passed`);
}finally{rmSync(work,{recursive:true,force:true});}
