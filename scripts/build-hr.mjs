#!/usr/bin/env node
// Embed the complete local bundle snapshot, never a claim about a fresh checkout.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inputs = new Map();
const resolutions = new Map();
const loaders = new Map(Object.entries({
  ".js": "js", ".mjs": "js", ".cjs": "js", ".jsx": "jsx",
  ".ts": "ts", ".mts": "ts", ".cts": "ts", ".tsx": "tsx",
  ".json": "json", ".css": "css",
}));
function localPath(path) {
  const name = relative(root, path);
  if (!name || name.startsWith("../") || isAbsolute(name) || name.split(/[\\/]/).includes("node_modules")) {
    throw new Error(`Bundled input outside the local source boundary: ${path}`);
  }
  return name;
}
function capture(path) {
  localPath(path);
  localPath(realpathSync(path));
  if (!inputs.has(path)) inputs.set(path, readFileSync(path));
  return inputs.get(path);
}
// These also determine the build, even when they are not imported as modules.
for (const path of ["package.json", "packages/flume-hr/package.json", "packages/flume-core/package.json", "tsconfig.json", "scripts/build-hr.mjs"]) capture(join(root, path));
const options = {
  absWorkingDir: root,
  entryPoints: ["packages/flume-hr/src/index.ts", "packages/flume-hr/src/mcp-server.ts"],
  bundle: true, packages: "external", platform: "node", format: "esm", sourcemap: true,
  outdir: "packages/flume-hr/dist", write: false, metafile: true,
  // Do not let either pass reread a newer compiler configuration.
  tsconfigRaw: inputs.get(join(root, "tsconfig.json")).toString("utf8"),
};
const resolutionKey = args => JSON.stringify([args.path, args.importer, args.namespace, args.resolveDir, args.kind, args.with]);
function snapshotPlugin(replay) {
  return { name: replay ? "replay-local-snapshot" : "capture-local-snapshot", setup(builder) {
    builder.onResolve({ filter: /.*/ }, async args => {
      if (args.pluginData === "snapshot-resolve") return;
      const key = resolutionKey(args);
      if (replay) {
        if (!resolutions.has(key)) throw new Error(`Uncaptured bundle resolution: ${args.path}`);
        return resolutions.get(key);
      }
      const result = await builder.resolve(args.path, {
        importer: args.importer, namespace: args.namespace, resolveDir: args.resolveDir,
        kind: args.kind, with: args.with, pluginData: "snapshot-resolve",
      });
      const { path, external, namespace, suffix, sideEffects, errors, warnings } = result;
      const captured = { path, external, namespace, suffix, sideEffects, errors, warnings };
      resolutions.set(key, captured);
      return captured;
    });
    // Intercept every local load, not an extension/directory allowlist that can silently escape.
    builder.onLoad({ filter: /.*/ }, args => {
      if (args.namespace !== "file") throw new Error(`Unsupported bundled namespace: ${args.namespace}`);
      const loader = args.path.endsWith(".module.css") ? "local-css" : loaders.get(extname(args.path));
      if (!loader) throw new Error(`Unsupported local bundled loader: ${args.path}`);
      if (replay && !inputs.has(args.path)) throw new Error(`Uncaptured local bundled input: ${args.path}`);
      const contents = replay ? inputs.get(args.path) : capture(args.path);
      return { contents, loader, resolveDir: dirname(args.path) };
    });
  } };
}
// Discover with the real resolver, capturing the bytes it compiles. No output is published.
const discovered = await build({ ...options, define: { __FLUME_BUILD__: JSON.stringify({ version: "snapshot", source_sha256: "pending", built_at: "pending" }) }, plugins: [snapshotPlugin(false)] });
// Resolver metadata (e.g. local package sideEffects) can change output with identical module bytes.
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const portablePath = path => isAbsolute(path) ? relative(root, path).replaceAll("\\", "/") : path;
const resolverSnapshot = [...resolutions].map(([key, result]) => {
  const [path, importer, namespace, resolveDir, kind, attributes] = JSON.parse(key);
  return canonical({
    request: { path: portablePath(path), importer: portablePath(importer), namespace, resolveDir: portablePath(resolveDir), kind, attributes },
    result: { path: portablePath(result.path), external: result.external, namespace: result.namespace, suffix: result.suffix, sideEffects: result.sideEffects },
  });
}).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0);
const hash = createHash("sha256");
for (const [path, bytes] of [...inputs].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
  hash.update(localPath(path)).update("\0").update(bytes).update("\0");
}
hash.update("resolutions\0").update(JSON.stringify(resolverSnapshot)).update("\0");
const metadata = {
  version: JSON.parse(inputs.get(join(root, "packages/flume-hr/package.json")).toString("utf8")).version,
  source_sha256: hash.digest("hex"),
  built_at: new Date().toISOString(),
};
// Replay both resolutions and contents without disk fallback. A new edge/load fails closed.
const compiled = await build({ ...options, define: { __FLUME_BUILD__: JSON.stringify(metadata) }, plugins: [snapshotPlugin(true)] });
const graph = result => Object.keys(result.metafile.inputs).filter(path => path !== "<define:__FLUME_BUILD__>").sort();
if (JSON.stringify(graph(discovered)) !== JSON.stringify(graph(compiled))) {
  throw new Error(`Local bundle graph changed during snapshot replay: ${JSON.stringify({
    missing: graph(discovered).filter(path => !graph(compiled).includes(path)),
    added: graph(compiled).filter(path => !graph(discovered).includes(path)),
  })}`);
}
for (const path of graph(compiled)) {
  if (!inputs.has(resolve(root, path))) throw new Error(`Bundled input escaped capture: ${path}`);
}
for (const file of compiled.outputFiles) {
  mkdirSync(dirname(file.path), { recursive: true });
  writeFileSync(file.path, file.contents);
}
// Audit sidecar only; the running facade never rereads it to identify itself.
writeFileSync(join(root, options.outdir, "build-inputs.json"), `${JSON.stringify({
  version: 2, source_sha256: metadata.source_sha256, resolutions: resolverSnapshot,
  inputs: [...inputs].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([path, bytes]) => ({
    path: localPath(path), sha256: createHash("sha256").update(bytes).digest("hex"),
  })),
}, null, 2)}\n`);
