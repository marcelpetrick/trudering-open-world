// SPDX-License-Identifier: GPL-3.0-or-later
// docs/assets.md names every shipped file and every credit (REQ-009).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { lookTextureCredits } from "../../../src/look/credits";
import { TEXTURE_CREDITS } from "../../../src/roads/credits";
import { collectSources, type SourceEntry } from "../../../src/ui/sources";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const assets = read("docs/assets.md");
const world = "world/turnerschule/";

describe("docs/assets.md", () => {
  test("names every file that the web build ships from web/public", () => {
    const files = readdirSync(new URL("web/public/", root), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile())
      .map((entry) => `${entry.parentPath}/${entry.name}`.replace(/^.*web\/public\/+/, ""))
      // The web app manifest is our own page setting.
      .filter((path) => path !== "manifest.webmanifest")
      .map((path) =>
        path.startsWith(`${world}ground/`)
          ? "ground/*.webp"
          : path.replace(world, "").replace(/^textures\//, ""),
      );
    expect(files.length).toBeGreaterThan(20);
    expect([...new Set(files)].filter((path) => !assets.includes(`\`${path}\``))).toEqual([]);
  });

  test("links every source that the game credits", () => {
    const manifest = JSON.parse(read(`web/public/${world}manifest.json`)) as {
      attribution: SourceEntry[];
    };
    const credits = collectSources({
      attribution: [...manifest.attribution, ...lookTextureCredits, ...TEXTURE_CREDITS],
    });
    expect(credits.length).toBeGreaterThan(15);
    const own = "https://github.com/marcelpetrick/trudering-open-world/blob/main/LICENSE";
    const missing = credits.filter(({ url }) => url !== own && !assets.includes(`(${url})`));
    expect(missing).toEqual([]);
    // The game links the same licence texts as this file, or one that ships beside it.
    const unlinked = credits.filter(({ licenceUrl = "none" }) =>
      licenceUrl.startsWith("./")
        ? !assets.includes(`\`${licenceUrl.slice(2)}\``)
        : !assets.includes(`(${licenceUrl})`),
    );
    expect(unlinked).toEqual([]);
  });

  test("names every runtime library", () => {
    const { dependencies } = JSON.parse(read("package.json")) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(dependencies).filter((name) => !assets.includes(`[${name}](`))).toEqual([]);
  });
});
