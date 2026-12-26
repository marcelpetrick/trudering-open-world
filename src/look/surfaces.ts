// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-033 and REQ-034, A-55: the image textures of the walls and roofs.
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from "three";
import { caughtUp } from "./rehearsal";

/** The layers of the wall textures, in the order the shader uses (LAYER in facadeMaterial.ts). */
export const WALL_SURFACES = [
  "plaster-smooth",
  "plaster-rough",
  "brick",
  "clinker",
  "wood",
  "plinth",
] as const;
export const ROOF_SURFACE = "roof-tiles";
/** Width and height of the wall and the roof images, in pixels. */
export const WALL_SIZE = 512;
export const ROOF_SIZE = 1024;

/** Loads `<name>.webp` (relative brightness) or `<name>-normal.webp` (relief). */
export type LoadSurface = (name: string) => Promise<Texture>;

function repeating(texture: Texture, colour: boolean) {
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  // Row 0 is the top of the image, as in the layers of an array texture.
  texture.flipY = false;
  texture.needsUpdate = true;
}

/** Reserves the layers on the graphics card; the images are copied in later. */
function layers(size: number, colour: boolean) {
  const texture = new DataArrayTexture(null, size, size, WALL_SURFACES.length);
  texture.source.dataReady = false;
  repeating(texture, colour);
  return texture;
}

/**
 * One array texture holds the colours of all wall finishes and one their relief, so a material
 * needs two texture units for them (a phone has 16). Nothing is loaded before `start`. A finish
 * without its image keeps the drawn look: its "ready" value stays 0. Without `relief` (low
 * quality) the normal maps are not loaded at all.
 */
export function createHouseSurfaces(load: LoadSurface, relief: boolean) {
  const uniforms = {
    lookWallColours: { value: layers(WALL_SIZE, true) },
    lookWallNormals: { value: layers(relief ? WALL_SIZE : 1, false) },
    lookWallReady: { value: WALL_SURFACES.map(() => 0) },
    lookWallRelief: { value: WALL_SURFACES.map(() => 0) },
    lookRoofTiles: { value: null as Texture | null },
    lookRoofNormal: { value: null as Texture | null },
    lookRoofReady: { value: 0 },
    lookRoofRelief: { value: 0 },
  };
  let renderer: WebGLRenderer | undefined;
  let loading: Promise<(readonly [Texture | undefined, Texture | undefined])[]> | undefined;
  let shown: Promise<void> | undefined;

  async function image(name: string, size: number) {
    const texture = await load(name).catch(() => undefined);
    if ((texture?.image as { width?: number } | undefined)?.width === size) return texture;
    console.warn(`House texture ${name} is missing; its finish stays drawn.`);
    return undefined;
  }

  function start() {
    loading ??= Promise.all(
      [...WALL_SURFACES, ROOF_SURFACE].map((name) => {
        const size = name === ROOF_SURFACE ? ROOF_SIZE : WALL_SIZE;
        const normal = relief ? image(`${name}-normal`, size) : undefined;
        return Promise.all([image(name, size), normal]);
      }),
    );
    return loading;
  }

  async function show(graphics: WebGLRenderer) {
    const images = await start();
    const copy = (from: Texture, to: DataArrayTexture, layer: number) => {
      graphics.copyTextureToTexture(from, to, null, new Vector3(0, 0, layer));
      from.dispose();
    };
    // While the card has other work, a copy would stop the page until that is done (REQ-073).
    const room = () => caughtUp(graphics.getContext() as WebGL2RenderingContext);
    for (const layer of WALL_SURFACES.keys()) {
      const [colour, normal] = images[layer] as (typeof images)[number];
      if (!colour) continue;
      await room();
      copy(colour, uniforms.lookWallColours.value, layer);
      uniforms.lookWallReady.value[layer] = 1;
      if (!normal) continue;
      copy(normal, uniforms.lookWallNormals.value, layer);
      uniforms.lookWallRelief.value[layer] = 1;
    }
    const [tiles, normal] = images[WALL_SURFACES.length] as (typeof images)[number];
    if (!tiles) return;
    repeating(tiles, true);
    uniforms.lookRoofTiles.value = tiles;
    uniforms.lookRoofReady.value = 1;
    if (!normal) return;
    repeating(normal, false);
    uniforms.lookRoofNormal.value = normal;
    uniforms.lookRoofRelief.value = 1;
  }

  return {
    relief,
    uniforms,
    /** Starts the download; more calls change nothing. */
    start: () => void start(),
    /** Gives the renderer that draws the houses; the materials call it when they compile. */
    attach(graphics: WebGLRenderer) {
      renderer ??= graphics;
      shown ??= show(renderer);
    },
    /**
     * REQ-080: the graphics card has lost the images. The houses are drawn without them until the
     * materials compile again, which copies them in once more.
     */
    restore: () => {
      shown = undefined;
      uniforms.lookWallReady.value.fill(0);
      uniforms.lookWallRelief.value.fill(0);
      uniforms.lookRoofReady.value = uniforms.lookRoofRelief.value = 0;
    },
    /** Resolves when the images are loaded and, once a frame was drawn, on screen. */
    async settled() {
      await start();
      await shown;
    },
  };
}

export type HouseSurfaces = ReturnType<typeof createHouseSurfaces>;
