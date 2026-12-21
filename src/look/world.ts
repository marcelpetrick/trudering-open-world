// SPDX-License-Identifier: GPL-3.0-or-later
import type { Group, Mesh, Texture } from "three";
import type { HeightField } from "../game/terrainHeight";
import type { WorldBounds } from "../game/worldArea";
import { createBuildingLod } from "./buildingLod";
import { prepareLookBuildings } from "./buildings";
import { createFacadeMaterial, createPlinthMaterial, createRoofMaterial } from "./facadeMaterial";
import type { TileRect } from "./format2";
import { createLookGround } from "./ground";
import {
  createGroundMaterial,
  prepareMask,
  repeatingColor,
  type GroundDetail,
} from "./groundMaterial";
import type { HouseStyles } from "./houseStyle";
import type { QualitySetting } from "./quality";

/** The format 2 extras loaded next to the slice (src/look/load.ts). */
export interface LookAssets {
  quality: QualitySetting;
  /** Ground tiles to stream near the camera. */
  rects: TileRect[];
  /** The land-class mask and detail textures used on high. */
  groundDetail?: Omit<GroundDetail, "bounds"> | undefined;
  treeClasses: ArrayBuffer;
  plaster: Texture;
  roofTiles: Texture;
  concrete?: Texture | undefined;
  paving?: Texture | undefined;
  houseStyles?: HouseStyles | undefined;
  loadTile(rect: TileRect): Promise<Texture>;
}

/** Terrain cells per patch: 128 cells of 2 m fit a 512 m ground tile four times. */
const PATCH_CELLS = 128;
const ANISOTROPY = 8;

/** Builds the format 2 ground and buildings with the look materials (D-023). */
export function buildLook(
  field: HeightField,
  bounds: WorldBounds,
  overview: Texture,
  buildings: Group,
  assets: LookAssets,
) {
  const { groundDetail, plaster, roofTiles } = assets;
  const high = assets.quality === "high";
  if (groundDetail) {
    prepareMask(groundDetail.mask);
    for (const texture of [groundDetail.grass, groundDetail.forestFloor, groundDetail.asphalt]) {
      repeatingColor(texture, ANISOTROPY);
    }
  }
  const detail = groundDetail && { ...groundDetail, bounds };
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
    lodDistances: high ? [0, 320, 700] : [0, 250, 550],
    // Each tile is 1280² pixels, about 8.7 MB with mipmaps; low keeps fewer of them.
    loadRadius: high ? 400 : 250,
    unloadRadius: high ? 600 : 400,
  });
  const materials = {
    walls: createFacadeMaterial(plaster, assets.concrete, assets.paving),
    roofs: createRoofMaterial(roofTiles),
    plinths: createPlinthMaterial(),
  };
  const meshes: Mesh[] = prepareLookBuildings(buildings, materials, assets.houseStyles);
  const lod = createBuildingLod(meshes, materials);
  return {
    ground: ground.group,
    buildings: meshes,
    /** Streams the ground tiles and sets the building detail around the camera (x, z). */
    update: (x: number, z: number) => {
      ground.update(x, z);
      lod.update(x, z);
    },
    loaded: ground.loaded,
    settled: ground.settled,
  };
}
