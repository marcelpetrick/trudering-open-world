// SPDX-License-Identifier: GPL-3.0-or-later
import { Texture, TextureLoader } from "three";
import type { Foliage } from "./variants";

export type TreeTextures = Record<Foliage, Texture>;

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

/** Loads both atlases before the first scene draw and static shadow pass. */
export async function loadTreeTextures(): Promise<TreeTextures> {
  const loader = new TextureLoader();
  const load = (name: Foliage) =>
    loadAtlas(
      loader,
      name,
      new URL(`textures/trees/${name}.webp`, document.baseURI).href,
      (message) => console.error(message),
    );
  const [broadleaf, conifer] = await Promise.all([load("broadleaf"), load("conifer")]);
  return { broadleaf, conifer };
}
