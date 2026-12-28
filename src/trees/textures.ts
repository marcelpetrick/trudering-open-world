// SPDX-License-Identifier: GPL-3.0-or-later
import { Texture, TextureLoader } from "three";
import { optional } from "../guard/files";
import type { QualitySetting } from "../look/quality";
import type { ShaderDetail } from "./material";
import type { Foliage } from "./variants";

export interface TreeTextures extends Record<Foliage, Texture> {
  /** The bark and the leaves of high quality (detail.ts). */
  readonly detail?: ShaderDetail | undefined;
}

/** Loads one atlas and reports a missing or unreadable image. */
export async function loadAtlas(
  loader: { loadAsync(url: string): Promise<Texture> },
  name: Foliage,
  url: string,
  report: (message: string) => void,
): Promise<Texture> {
  try {
    return await loader.loadAsync(url);
  } catch {
    report(`Tree atlas ${name} did not load from ${url}; the trees stay hidden`);
    return new Texture();
  }
}

/** Loads both atlases, and the detail on high, before the first scene draw and static shadow pass. */
export async function loadTreeTextures(
  warn: (text: string) => void,
  quality: QualitySetting,
): Promise<TreeTextures> {
  const loader = new TextureLoader();
  const load = (name: Foliage) =>
    loadAtlas(loader, name, new URL(`textures/trees/${name}.webp`, document.baseURI).href, warn);
  const [broadleaf, conifer, detail] = await Promise.all([
    load("broadleaf"),
    load("conifer"),
    optional(
      "The relief of the bark",
      async () => (quality === "high" ? (await import("./detail")).treeDetail : undefined),
      undefined,
      warn,
    ),
  ]);
  return { broadleaf, conifer, detail };
}
