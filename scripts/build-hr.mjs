#!/usr/bin/env node
// Embed input identity in the bundle. Runtime never labels a fresh checkout as loaded code.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = [];
function collect(path) {
  for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) collect(child);
    else if (entry.isFile()) files.push(child);
  }
}
for (const path of ["packages/flume-hr/src", "packages/flume-core/src", "contracts"]) collect(join(root, path));
for (const path of ["package.json", "packages/flume-hr/package.json", "packages/flume-core/package.json", "scripts/build-hr.mjs"]) files.push(join(root, path));
const inputs = new Map(files.sort().map(file => [file, readFileSync(file)]));
const hash = createHash("sha256");
for (const [file, bytes] of inputs) hash.update(relative(root, file)).update("\0").update(bytes).update("\0");
const metadata = {
  version: JSON.parse(inputs.get(join(root, "packages/flume-hr/package.json")).toString("utf8")).version,
  source_sha256: hash.digest("hex"),
  built_at: new Date().toISOString(),
};
await build({
  absWorkingDir: root,
  entryPoints: ["packages/flume-hr/src/index.ts", "packages/flume-hr/src/mcp-server.ts"],
  bundle: true, packages: "external", platform: "node", format: "esm", sourcemap: true,
  outdir: "packages/flume-hr/dist",
  define: { __FLUME_BUILD__: JSON.stringify(metadata) },
  // Compile the captured bytes we fingerprinted, even if an editor replaces an input mid-build.
  plugins: [{ name: "captured-inputs", setup(builder) {
    builder.onLoad({ filter: /\.(ts|json)$/ }, args => {
      const bytes = inputs.get(args.path);
      return bytes ? { contents: bytes, loader: args.path.endsWith(".json") ? "json" : "ts", resolveDir: dirname(args.path) } : undefined;
    });
  } }],
});
