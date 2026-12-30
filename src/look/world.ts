// SPDX-License-Identifier: GPL-3.0-or-later
import type { Group, Texture } from "three";
import type { HeightField } from "../game/terrainHeight";
import { terrainTriangleHeight } from "../roads/drape";
import type { WorldBounds } from "../game/worldArea";
import { createBuildingLod } from "./buildingLod";
import { lookBuildingSteps } from "./buildings";
import { createFacadeMaterial, createPlinthMaterial, createRoofMaterial } from "./facadeMaterial";
import type { Eye } from "./eyes";
import type { TileRect } from "./format2";
import { createLookGround } from "./ground";
import {
  createGroundMaterial,
  prepareMask,
  repeatingColor,
  type GroundDetail,
} from "./groundMaterial";
import { createGroundPattern } from "./groundPattern";
import type { HouseStyles } from "./houseStyle";
import type { QualitySetting } from "./quality";
import { createHouseSurfaces, type LoadSurface } from "./surfaces";

/** The format 2 extras loaded next to the slice (src/look/load.ts). */
export interface LookAssets {
  quality: QualitySetting;
  /** Ground tiles to stream near the camera. */
  rects: TileRect[];
  /** The land-class mask and detail textures used on high. */
  groundDetail?: Omit<GroundDetail, "bounds" | "overview" | "pattern"> | undefined;
  /** Loads an image of the walls and roofs by name; the houses are drawn without it until then. */
  loadSurface: LoadSurface;
  houseStyles?: HouseStyles | undefined;
  loadTile(rect: TileRect): Promise<Texture>;
}

/**
 * Columns and rows of terrain cells per patch: 256 × 128 cells of 2 m are half a ground tile of
 * 512 m. The points of a whole tile would need an index of twice the size.
 */
export const PATCH_CELLS = [256, 128] as const;
/** Terrain cells per square of a patch that picks its own level of detail: 128 m (REQ-073). */
const SQUARE_CELLS = 64;
const ANISOTROPY = 8;
/** The same for the pattern of the ground, which the shader reads twice for each pixel. */
const PATTERN_ANISOTROPY = 2;

/** Builds the format 2 ground and buildings with the look materials (D-023), in steps. */
export function* buildLook(
  field: HeightField,
  bounds: WorldBounds,
  overview: Texture,
  buildings: Group,
  assets: LookAssets,
) {
  const high = assets.quality === "high";
  // REQ-079: made here, in steps, and not while the shader of the ground compiles.
  const groundDetail = assets.groundDetail && {
    ...assets.groundDetail,
    pattern: yield* createGroundPattern(PATTERN_ANISOTROPY),
  };
  if (groundDetail) {
    prepareMask(groundDetail.mask);
    for (const texture of [groundDetail.grass, groundDetail.forestFloor, groundDetail.asphalt]) {
      repeatingColor(texture, ANISOTROPY);
    }
  }
  const detail = groundDetail && { ...groundDetail, bounds, overview };
  const options = { anisotropy: ANISOTROPY, detail };
  const ground = createLookGround(field, {
    rects: assets.rects,
    overview: createGroundMaterial(overview, bounds, options),
    tileMaterial: async (rect) =>
      createGroundMaterial(
        await assets.loadTile(rect),
        { xMin: rect.x0, zMin: rect.z0, xMax: rect.x0 + rect.size, zMax: rect.z0 + rect.size },
        options,
      ),
    patchCells: PATCH_CELLS,
    squareCells: SQUARE_CELLS,
    // The roads lie on the full ground and fade out at 115 m (ROAD_FADE).
    lodDistances: high ? [0, 160, 540, 1200] : [0, 120, 400, 900],
    // Each tile is 1280² pixels, about 8.7 MB with mipmaps; low keeps fewer of them.
    loadRadius: high ? 400 : 250,
    unloadRadius: high ? 600 : 400,
  });
  yield;
  const surfaces = createHouseSurfaces(assets.loadSurface, high);
  const materials = {
    walls: createFacadeMaterial(surfaces),
    roofs: createRoofMaterial(surfaces),
    plinths: createPlinthMaterial(surfaces),
  };
  const meshes = yield* lookBuildingSteps(buildings, materials, assets.houseStyles, (x, z) =>
    terrainTriangleHeight(field, x, z),
  );
  const lod = createBuildingLod(meshes, materials);
  yield;
  return {
    ground: ground.group,
    buildings: meshes,
    /** The pictures of the ground, which the first frame needs on the graphics card. */
    pictures: [overview, ...Object.values(groundDetail ?? {})],
    /**
     * Streams the ground tiles and sets the building detail around the camera (x, z). `upload`
     * puts the texture of a new tile on the graphics card. The `others` are the cameras of the other
     * views (REQ-104).
     */
    update: (
      x: number,
      z: number,
      upload?: (texture: Texture) => void,
      others?: readonly Eye[],
    ) => {
      surfaces.start();
      ground.update(x, z, upload, others);
      lod.update(x, z, others);
    },
    /** After a lost graphics context (REQ-080). */
    restore: surfaces.restore,
    loaded: ground.loaded,
    /** Resolves when the ground tiles in reach and the house textures are loaded. */
    settled: async () => {
      await Promise.all([ground.settled(), surfaces.settled()]);
    },
  };
}
