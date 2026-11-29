// Replaced by the supported esbuild entrypoint; direct source/custom builds stay explicitly unknown.
declare const __FLUME_BUILD__: { version: string; source_sha256: string; built_at: string };
export const LOADED_BUILD = Object.freeze(typeof __FLUME_BUILD__ === "undefined"
  ? { version: "unknown", source_sha256: null, built_at: null }
  : __FLUME_BUILD__);
