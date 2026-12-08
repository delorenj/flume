// Inert structural observer fixture: source is parsed, never imported.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function installObserverFixture(dir, fleet) {
  const source = join(dir, 'bloodbank-platform');
  mkdirSync(join(source, 'bloodbank_hermes_gateway'), { recursive: true });
  writeFileSync(join(source, 'plugin.yaml'), 'name: bloodbank-platform\nkind: platform\n');
  writeFileSync(join(source, '__init__.py'), 'from bloodbank_hermes_gateway import register\n');
  writeFileSync(join(source, 'bloodbank_hermes_gateway/__init__.py'), 'from .adapter import register\n');
  writeFileSync(join(source, 'bloodbank_hermes_gateway/adapter.py'), 'from .plugin import register_hooks\ndef register(ctx):\n    register_hooks(ctx)\n');
  writeFileSync(join(source, 'bloodbank_hermes_gateway/plugin.py'), 'def pre_llm_call(**payload):\n    return payload\ndef post_llm_call(**payload):\n    return payload\ndef on_session_end(**payload):\n    return payload\ndef register_hooks(ctx):\n    ctx.register_hook("pre_llm_call", pre_llm_call)\n    ctx.register_hook("post_llm_call", post_llm_call)\n    ctx.register_hook("on_session_end", on_session_end)\n');
  mkdirSync(join(fleet, 'plugins'), { recursive: true });
  symlinkSync(source, join(fleet, 'plugins/bloodbank-platform'));
}
