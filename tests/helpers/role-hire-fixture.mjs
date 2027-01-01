// A scratch fleet a real hire can run in: real built CLI, real Copier with the pinned template and every one of its
// tasks, real Skillex and config renderer. Only the external Hermes profile-create call is simulated, and every
// network, credential and service tool is a stub that records the call. Used by the role-hire and retired-desk suites.
import assert from 'node:assert/strict';
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,readlinkSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {createSet,addSetSkills,createPack,addPackSkills} from '@delorenj/skillex';

export const root=resolve(import.meta.dirname,'../..');
export const cli=join(root,'packages/flume-hr/dist/index.js');
export const skillexCli=join(root,'node_modules/@delorenj/skillex/dist/cli.js');
export const template=join(root,'templates/hermes-agent');
export const renderer=join(template,'scripts/hermes-profile-config.py');
export const work=mkdtempSync(join(tmpdir(),'flume32-hire-'));
const tool=name=>{
  const result=spawnSync('which',[name],{encoding:'utf8'});
  assert.equal(result.status,0,`${name} is required for the real hire proof: ${result.stderr}`);
  return realpathSync(result.stdout.trim());
};
const copier=tool('copier');
export const python='/usr/bin/python3';
export const names=dir=>readdirSync(dir).filter(n=>!n.startsWith('.')).sort();
const models=[
  'automaticai/personal/sol-6.1','automaticai/personal/sol','automaticai/personal/astra',
  'automaticai/personal/claude-opus-5.5',
  'automaticai/personal/claude-sonnet-5.5',
  'automaticai/personal/glm-5.3','automaticai/personal/glm-5.3-flash',
];
export function tree(path) {
  let stat;
  try {stat=lstatSync(path);} catch(error) {if(error.code==='ENOENT') return null;throw error;}
  if(stat.isSymbolicLink()) return {link:readlinkSync(path),ino:stat.ino};
  if(stat.isDirectory()) return Object.fromEntries(readdirSync(path).sort().map(n=>[n,tree(join(path,n))]));
  return {bytes:readFileSync(path).toString('base64')};
}

export async function fixture(label,skills,role='dev') {
  const who=`demo-${role}`;
  const dir=join(work,label),home=join(dir,'home'),hermes=join(home,'.hermes'),skillex=join(dir,'skillex');
  const repo=join(dir,'demo'),bin=join(dir,'bin'),runtime=join(dir,'runtime-fixture'),roles=join(dir,'declarations');
  const registry=join(hermes,'agents-registry.yaml'),org=join(hermes,'org.yaml'),calls=join(dir,'calls.jsonl'),blocked=join(dir,'blocked.log');
  const config=join(home,'.config/hermes-agent-template/config.toml');
  for(const path of [hermes,repo,bin,runtime,join(roles,'roles'),join(home,'.agents'),join(home,'.config/hermes-agent-template')]) mkdirSync(path,{recursive:true});
  const reg={registryRoot:skillex,home,stateHome:join(home,'.local/state')};
  for(const name of ['build','review','deploy','lint','global']) {
    mkdirSync(join(skillex,'all-skills',name),{recursive:true});
    writeFileSync(join(skillex,'all-skills',name,'SKILL.md'),`---\nname: ${name}\ndescription: fixture ${name}\n---\n`);
  }
  for(const [name,members] of [['dev-set',['build','review']],['ops-set',['deploy','lint']],['global-set',['global']]]) {
    assert.ok((await createSet(name,reg)).ok);assert.ok((await addSetSkills(name,members,reg)).ok);
  }
  for(const [name,members] of [['dev',['build','review']],['ops',['deploy','lint']]]) {
    assert.ok((await createPack(name,'1.0.0',reg)).ok);assert.ok((await addPackSkills(`${name}@1.0.0`,members,reg)).ok);
  }
  writeFileSync(join(home,'.agents/skills.json'),JSON.stringify({set:'global-set'}));
  mkdirSync(join(repo,'.agents'),{recursive:true});
  // Step 10 starts with a different selection. The declaration must replace it.
  writeFileSync(join(repo,'.agents/skills.json'),JSON.stringify({set:'ops-set',inherit_global:true}));
  writeFileSync(join(repo,'.project.json'),JSON.stringify({name:'demo',project_dir:repo,ticket_provider:{type:'plane',state:'deferred'},agents:{},fixture:'preserve'}));
  const model='automaticai/personal/glm-5.3-flash';
  writeFileSync(join(hermes,'config.yaml'),YAML.stringify({
    model:{provider:'automaticai',default:model},
    providers:{automaticai:{api:'https://api.automaticai.io/v1',key_env:'AUTOMATICAI_GATEWAY_KEY',models,extra_body:{reasoning_effort:'high'}}},
    delegation:{provider:'automaticai',model},auxiliary:{free_only:true,discovery:false},moa:{presets:{default:{enabled:false}}},
    memory:{provider:'hindsight'},hooks:Object.fromEntries(['on_session_start','on_session_end','pre_tool_call','post_tool_call'].map(e=>[e,[{command:`${join(home,'.agents/hooks/bb-hook')} --cli hermes --native ${e}`}]])),
    skills:{external_dirs:[join(home,'.agents/skills')]},platform_toolsets:{bloodbank:['delegation','terminal','file','skills','web']},
    // Each employee's own Plane key must reach its terminal (FLUME-93; hermes.fleet-config rule).
    terminal:{env_passthrough:['PLANE_API_KEY']},
    // A role's SOUL can be longer than Hermes's 20,000-character floor (FLUME-36).
    context_file_max_chars:100000,
    // The rest of the hermes.fleet-config invariants (tests/helpers/fleet-base-config.mjs); this fixture exercises none of them.
    tts:{provider:'vox',vox:{voice:'carlin'}},wake_word:{enabled:false,start_new_session:false},agent:{disabled_toolsets:[]},
    vault:{onepassword:{enabled:false},bitwarden:{enabled:false}},
    timeouts:{tools:{concurrent_batch:1800,sequential_call:1800}},
    // A deliberately unusable reference: neither the test nor any child resolves it.
    secrets:{onepassword:{enabled:true,env:{AUTOMATICAI_GATEWAY_KEY:'op://fixture/gateway/credential'}}},
  }));
  writeFileSync(join(hermes,'.env'),'');writeFileSync(join(hermes,'auth.json'),'{}\n');
  writeFileSync(registry,'# registry top comment\nschema_version: 1\nagents:\n  boss: {role: director, department: engineering} # boss comment\n  unrelated: {role: reporter, department: editorial, notes: preserve} # unrelated comment\n');
  writeFileSync(org,'# org top comment\ncompany: {name: Fixture}\ndepartments:\n  - id: engineering # department comment\n    manager: boss\n    members: [] # members comment\n  - id: editorial\n    members: [unrelated] # editorial comment\n');
  writeFileSync(join(roles,`roles/${role}.md`),'---\n'+YAML.stringify({role,skills,department:'engineering',reports_to:'boss'})+'---\nFixture role\n');
  const log=`import {appendFileSync} from 'node:fs';appendFileSync(${JSON.stringify(calls)},JSON.stringify({command:process.argv[1].split('/').pop(),args:process.argv.slice(2)})+'\\n');\n`;
  const executable=(name,code)=>writeFileSync(join(bin,name),`#!${process.execPath}\n${log}${code}\n`,{mode:0o755});
  // This wrapper forwards every argument to the real installed Copier and preserves its exit status.
  executable('copier',`import {spawnSync} from 'node:child_process';const r=spawnSync(${JSON.stringify(copier)},process.argv.slice(2),{stdio:'inherit',env:process.env});process.exit(r.status??1);`);
  executable('skillex',`await import(${JSON.stringify(skillexCli)});`);
  executable('flume',`await import(${JSON.stringify(cli)});`);
  // Only the external Hermes profile-create interface is simulated. No renderer/task/audit is replaced.
  executable('hermes',`import {mkdirSync,writeFileSync} from 'node:fs';import {join} from 'node:path';const a=process.argv.slice(2);if(JSON.stringify(a)!==JSON.stringify(['profile','create','${who}','--no-alias','--no-skills']))process.exit(93);const p=join(process.env.HOME,'.hermes/profiles',a[2]);mkdirSync(p,{recursive:true});writeFileSync(join(p,'config.yaml'),'{}\\n');writeFileSync(join(p,'.env'),'');`);
  executable('op',`if(process.argv[2]!=='read'||process.argv[3]!=='op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/hermes-${who}')process.exit(97);process.stdout.write('fixture-member-value-long-enough-for-readback');`);
  const gateway=join(bin,'gateway-tokens.py');
  writeFileSync(gateway,`#!/usr/bin/python3\nimport os,sys\nassert sys.argv[1:4]==['mint','hermes-${who}','--preset']\nassert sys.argv[4:8]==['owner-no-anthropic','--group','aai-personal','--days']\nif os.environ.get('FIXTURE_MINT_FAIL') == '1': sys.exit(1)\nprint('hermes-${who}: existing token; op://DeLoSecrets/yeurk5dpqkaarspvsn3cjtmkki/hermes-${who}')\n`);
  symlinkSync(python,join(bin,'python3'));
  for(const name of ['curl','wget','systemctl','gh','pj','mise','bloodbank','nats','ssh']) {
    executable(name,`import {appendFileSync} from 'node:fs';appendFileSync(${JSON.stringify(blocked)},${JSON.stringify(name)}+'\\n');process.exit(97);`);
  }
  writeFileSync(config,`# fixture config\n[fleet]\nhermes_bin = ${JSON.stringify(join(bin,'hermes'))}\nhermes_repo = ${JSON.stringify(runtime)}\nflume_bin = ${JSON.stringify(join(bin,'flume'))}\npjangler_bin = ${JSON.stringify(join(bin,'flume'))}\nfleet_env = ${JSON.stringify(join(hermes,'fleet.env'))}\nregistry_file = ${JSON.stringify(registry)}\n[hindsight]\nagent_bank_template = ""\n`);
  // Allowlist, never {...process.env}: no operator credentials, services, hooks, runtime or config.
  const env={
    HOME:home,PATH:`${bin}:/usr/bin:/bin`,TMPDIR:dir,LANG:'C.UTF-8',NO_COLOR:'1',COLUMNS:'100',
    XDG_CONFIG_HOME:join(home,'.config'),XDG_STATE_HOME:join(home,'.local/state'),XDG_DATA_HOME:join(home,'.local/share'),XDG_CACHE_HOME:join(home,'.cache'),
    HERMES_FLEET_HOME:hermes,HERMES_AGENTS_REGISTRY:registry,HERMES_FLEET_REGISTRY_FILE:registry,HERMES_ORG_PATH:org,
    HERMES_TEMPLATE_CONFIG:config,HERMES_FLEET_ENV:join(hermes,'fleet.env'),HERMES_BIN:join(bin,'hermes'),HERMES_AGENT_REPO:runtime,
    FLUME_BIN:join(bin,'flume'),PJANGLER_BIN:join(bin,'unavailable-pj'),PJ_SKILLS_REGISTRY_ROOT:skillex,SKILLEX_BIN:join(bin,'skillex'),
    PROFILE_RENDERER:renderer,FLUME_ROLES_ROOT:roles,FLUME_GATEWAY_CATALOG:join(dir,'routes.json'),FLUME_GATEWAY_TOKENS_BIN:gateway,
    GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_SYSTEM:'/dev/null',GIT_CEILING_DIRECTORIES:work,GIT_ALLOW_PROTOCOL:'file',PYTHONDONTWRITEBYTECODE:'1',
  };
  writeFileSync(env.FLUME_GATEWAY_CATALOG,'[]\n');
  const init=spawnSync('git',['init','--quiet','--initial-branch=main','--template=',repo],{encoding:'utf8',env});
  assert.equal(init.status,0,init.stderr);
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:repo,env,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
  const show=()=>{
    const result=spawnSync(process.execPath,[skillexCli,'profile','show',who,'--hermes-root',hermes,'--registry-root',skillex,'--json'],{env,encoding:'utf8',timeout:30000});
    assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
    return JSON.parse(result.stdout).data;
  };
  const records=()=>existsSync(calls)?readFileSync(calls,'utf8').trim().split('\n').map(s=>JSON.parse(s)):[];
  const desk=join(hermes,'profiles',who),roleDir=join(repo,'agents/hermes',role);
  return {dir,home,hermes,skillex,repo,registry,org,config,env,desk,roleDir,run,show,records,blocked};
}
