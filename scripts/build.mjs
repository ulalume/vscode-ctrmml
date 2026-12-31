// Bundles the extension into out/ and the pages of its views into dist/.
// `--watch` keeps both up to date.
import { cp, rm } from "node:fs/promises";
import path from "node:path";
import * as esbuild from "esbuild";

const root = path.join(import.meta.dirname, "..");
const modules = path.join(root, "node_modules/ctrmml-panels/dist");
const isWatching = process.argv.includes("--watch");

const common = {
  absWorkingDir: root,
  bundle: true,
  minify: !isWatching,
  legalComments: "none",
};
const page = {
  ...common,
  platform: "browser",
  format: "esm",
  target: "es2022",
  outdir: "dist",
  loader: { ".ttf": "copy" },
};

const builds = [
  {
    ...common,
    entryPoints: ["src/extension.ts"],
    outfile: "out/extension.js",
    platform: "node",
    format: "cjs",
    target: "node20",
    sourcemap: true,
    external: ["vscode"],
  },
  {
    ...page,
    entryPoints: ["instruments", "help", "license", "piano-roll", "export"].map(
      (name) => `webview/${name}.ts`
    ),
    splitting: true,
    chunkNames: "chunks/[hash]",
    assetNames: "[name]",
  },
  { ...page, entryPoints: ["ctrmml-panels/audio/player-worklet"], entryNames: "[name]" },
];

await rm(path.join(root, "dist"), { recursive: true, force: true });
for (const file of [
  "ctrmml_lang_wasm_bg.wasm",
  "ctrmml_preview.wasm",
  "ym2612_format.js",
  "ym2612_format.wasm",
]) {
  await cp(path.join(modules, file), path.join(root, "dist/wasm", file));
}
if (isWatching) {
  for (const options of builds) await (await esbuild.context(options)).watch();
} else {
  await Promise.all(builds.map((options) => esbuild.build(options)));
}
