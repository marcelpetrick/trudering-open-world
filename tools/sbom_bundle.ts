// SPDX-License-Identifier: GPL-3.0-or-later
// Prints as JSON what the software bill of materials needs from the code of the game (REQ-060):
// the maker, the credits of the Sources dialog, the files and modules of the bundle, and what it uses
// of each module of a package.
// tools/sbom.py starts it: node tools/sbom_bundle.ts. It builds in memory and writes no file.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build, type Plugin, runnerImport } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const load = async <T>(path: string) => (await runnerImport<T>(root + path)).module;

const { ABOUT } = await load<typeof import("../src/ui/about.ts")>("src/ui/about.ts");
const { collectSources } = await load<typeof import("../src/ui/sources.ts")>("src/ui/sources.ts");
const { lookTextureCredits } =
  await load<typeof import("../src/look/credits.ts")>("src/look/credits.ts");
const { TEXTURE_CREDITS } =
  await load<typeof import("../src/roads/credits.ts")>("src/roads/credits.ts");
const manifest = JSON.parse(
  readFileSync(`${root}web/public/world/turnerschule/manifest.json`, "utf8"),
) as Parameters<typeof collectSources>[0];
// The same three lists as in src/world.ts and src/loadWorld.ts.
const credits = collectSources({
  attribution: [...manifest.attribution, ...lookTextureCredits, ...TEXTURE_CREDITS],
});

const files = new Set<string>();
const modules = new Set<string>();
const used: Record<string, string[]> = {};
/** Notes each file, and each module that leaves code in it. A worker has a build of its own. */
const note = (): Plugin => ({
  name: "sbom",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      for (const file of Object.values(bundle)) {
        files.add(file.fileName);
        if (file.type === "asset") continue;
        for (const [id, { renderedLength, renderedExports }] of Object.entries(file.modules)) {
          if (renderedLength === 0) continue;
          const name = id.replace(root, "");
          modules.add(name);
          if (name.startsWith("node_modules/")) (used[name] ??= []).push(...renderedExports);
        }
      }
    },
  },
});
await build({
  root,
  logLevel: "error",
  plugins: [note()],
  worker: { plugins: () => [note()] },
  build: { write: false },
});

console.log(
  JSON.stringify({
    about: ABOUT,
    credits,
    files: [...files].sort(),
    modules: [...modules].sort(),
    used,
  }),
);
