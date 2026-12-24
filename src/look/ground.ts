// SPDX-License-Identifier: GPL-3.0-or-later
// Ground for world format 2: terrain patches aligned to the 0.4 m orthophoto tiles, so each
// patch shows one tile once it has loaded near the camera, and the overview until then.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LOD,
  Mesh,
  type Material,
  type MeshStandardMaterial,
  type Texture,
} from "three";
import { vertexHeight, type HeightField } from "../game/terrainHeight";
import { groundPatches, tilesNear, type Patch, type TileRect } from "./format2";

/** Grid columns used by a level that keeps every `stride`-th point and both patch edges. */
function samples(first: number, count: number, stride: number): number[] {
  const points: number[] = [];
  for (let offset = 0; offset < count; offset += stride) points.push(first + offset);
  points.push(first + count);
  return points;
}

/**
 * Patch geometry in world X and Z. Coarser levels retain the full terrain samples along their
 * perimeter so neighbouring patches at different levels meet at the same heights.
 */
export function patchGeometry(field: HeightField, patch: Patch, stride: number): BufferGeometry {
  const { width, height, step, xMin, zMin } = field.grid;
  const at = (col: number, row: number) => vertexHeight(field, col, row);
  const cols = samples(patch.col, patch.cols, stride);
  const rows = samples(patch.row, patch.rows, stride);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const addPoint = (c: number, r: number, y: number, nx: number, ny: number, nz: number) => {
    const vertex = position.length / 3;
    const length = Math.hypot(nx, ny, nz);
    position.push(xMin + c * step, y, zMin + r * step);
    normal.push(nx / length, ny / length, nz / length);
    uv.push(c / (width - 1), 1 - r / (height - 1));
    return vertex;
  };
  const addSample = (c: number, r: number) => {
    const left = Math.max(0, c - 1);
    const right = Math.min(width - 1, c + 1);
    const north = Math.max(0, r - 1);
    const south = Math.min(height - 1, r + 1);
    const dx = (at(left, r) - at(right, r)) / ((right - left) * step);
    const dz = (at(c, north) - at(c, south)) / ((south - north) * step);
    return addPoint(c, r, at(c, r), dx, 1, dz);
  };
  for (const r of rows) for (const c of cols) addSample(c, r);
  const index: number[] = [];
  const across = cols.length;
  for (let row = 0; row < rows.length - 1; row++) {
    for (let col = 0; col < across - 1; col++) {
      const northWest = row * across + col;
      const southWest = northWest + across;
      const northEast = northWest + 1;
      const southEast = southWest + 1;
      if (stride === 1 || (row > 0 && col > 0 && row < rows.length - 2 && col < across - 2)) {
        index.push(northWest, southWest, northEast, southWest, southEast, northEast);
        continue;
      }
      const c0 = cols[col] as number;
      const c1 = cols[col + 1] as number;
      const r0 = rows[row] as number;
      const r1 = rows[row + 1] as number;
      const perimeter = [northWest];
      if (col === 0) for (let r = r0 + 1; r < r1; r++) perimeter.push(addSample(c0, r));
      perimeter.push(southWest);
      if (row === rows.length - 2) {
        for (let c = c0 + 1; c < c1; c++) perimeter.push(addSample(c, r1));
      }
      perimeter.push(southEast);
      if (col === across - 2) for (let r = r1 - 1; r > r0; r--) perimeter.push(addSample(c1, r));
      perimeter.push(northEast);
      if (row === 0) for (let c = c1 - 1; c > c0; c--) perimeter.push(addSample(c, r0));
      // The midpoint lies on the original SW–NE diagonal. Its triangles share every fine edge.
      const mid = addPoint(
        (c0 + c1) / 2,
        (r0 + r1) / 2,
        (at(c0, r1) + at(c1, r0)) / 2,
        (normal[southWest * 3] as number) + (normal[northEast * 3] as number),
        (normal[southWest * 3 + 1] as number) + (normal[northEast * 3 + 1] as number),
        (normal[southWest * 3 + 2] as number) + (normal[northEast * 3 + 2] as number),
      );
      perimeter.push(northWest);
      for (let side = 0; side < perimeter.length - 1; side++) {
        index.push(perimeter[side] as number, perimeter[side + 1] as number, mid);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return geometry;
}

export interface LookGroundOptions {
  /**
   * Orthophoto tiles that may be streamed in; only the ground under them is drawn. Empty draws
   * all of it with the overview.
   */
  rects: readonly TileRect[];
  /** Material of every patch without a loaded tile. */
  overview: Material;
  /** Loads one tile and returns the material that shows it. */
  tileMaterial: (rect: TileRect) => Promise<MeshStandardMaterial>;
  /** Cells per patch edge; 128 cells of 2 m fit the 512 m tiles four times. */
  patchCells: number;
  /** Camera distance in metres from which each coarser level (stride 1, 2, 4, ...) is used. */
  lodDistances: readonly number[];
  /** Tiles within this distance of the focus are loaded ... */
  loadRadius: number;
  /** ... and freed again beyond this one (metres). */
  unloadRadius: number;
}

/** The focus must move this far (metres) before the tiles are checked again. */
const REFRESH = 16;
/**
 * The finest level of a patch is built at the latest this far (metres) before it is drawn. Up to
 * AHEAD metres before, one patch is built at each check, so that no frame has to build a whole row.
 */
const LATEST = 30;
const AHEAD = 120;

export function createLookGround(field: HeightField, options: LookGroundOptions) {
  const { width, height, step, xMin, zMin } = field.grid;
  const group = new Group();
  const byTile = new Map<string, Mesh[]>();
  /** The patches whose finest level is not built yet. It has most of the points (REQ-069). */
  let coarse: { x: number; z: number; mesh: Mesh; build: () => BufferGeometry }[] = [];
  for (const patch of groundPatches(width, height, options.patchCells)) {
    const lod = new LOD();
    const centreX = xMin + (patch.col + patch.cols / 2) * step;
    const centreZ = zMin + (patch.row + patch.rows / 2) * step;
    lod.position.set(centreX, 0, centreZ);
    const tile = options.rects.find(
      (rect) =>
        centreX >= rect.x0 &&
        centreX < rect.x0 + rect.size &&
        centreZ >= rect.z0 &&
        centreZ < rect.z0 + rect.size,
    );
    // The world has photo tiles wherever a player can get near (REQ-069); no ground elsewhere.
    if (options.rects.length > 0 && !tile) continue;
    const build = (level: number) => {
      const geometry = patchGeometry(field, patch, 2 ** level);
      geometry.translate(-centreX, 0, -centreZ);
      geometry.computeBoundingSphere();
      return geometry;
    };
    // The second level stands in for the finest one until the player comes near.
    const [, second] = options.lodDistances;
    const standIn = second === undefined ? undefined : build(1);
    options.lodDistances.forEach((distance, level) => {
      const geometry = level < 2 && standIn ? standIn : build(level);
      const mesh = new Mesh(geometry, options.overview);
      if (level === 0 && standIn) {
        coarse.push({ x: centreX, z: centreZ, mesh, build: () => build(0) });
      }
      mesh.receiveShadow = true;
      lod.addLevel(mesh, distance);
      if (tile) byTile.set(tile.file, [...(byTile.get(tile.file) ?? []), mesh]);
    });
    group.add(lod);
  }

  /** A loaded tile's material, or the token of the request that is loading it. */
  const state = new Map<string, MeshStandardMaterial | symbol>();
  const tiles = options.rects.filter((rect) => byTile.has(rect.file));
  const show = (file: string, material: Material) => {
    for (const mesh of byTile.get(file) as Mesh[]) mesh.material = material;
  };
  const free = (material: MeshStandardMaterial) => {
    material.map?.dispose();
    material.map = null;
    material.dispose();
  };
  let last: { x: number; z: number } | undefined;
  /** Requests that have not finished yet. */
  const pending = new Set<Promise<void>>();
  /** Loaded tiles that wait for their frame, first come first served. */
  const arrived: { file: string; request: symbol; material: MeshStandardMaterial }[] = [];

  /** Shows the next tile that is still wanted; false if none waits. */
  function showNext(upload?: (texture: Texture) => void): boolean {
    for (let next = arrived.shift(); next; next = arrived.shift()) {
      const { file, request, material } = next;
      if (state.get(file) !== request) {
        free(material);
        continue;
      }
      upload?.(material.map as Texture);
      state.set(file, material);
      show(file, material);
      return true;
    }
    return false;
  }

  /** Builds the finest level of the patches near the focus, one per check ahead of time. */
  function refine(x: number, z: number) {
    const drawn = options.lodDistances[1] ?? 0;
    let spare = 1;
    coarse = coarse.filter((patch) => {
      const early = Math.hypot(patch.x - x, patch.z - z) - drawn;
      if (early > AHEAD || (early > LATEST && spare-- <= 0)) return true;
      patch.mesh.geometry = patch.build();
      return false;
    });
  }

  function stream(x: number, z: number) {
    if (last && Math.hypot(x - last.x, z - last.z) < REFRESH) return;
    last = { x, z };
    refine(x, z);
    const keep = new Set(tilesNear(tiles, x, z, options.unloadRadius));
    for (const rect of tiles) {
      const current = state.get(rect.file);
      if (current === undefined || keep.has(rect)) continue;
      state.delete(rect.file);
      if (typeof current !== "symbol") {
        show(rect.file, options.overview);
        free(current);
      }
    }
    for (const rect of tilesNear(tiles, x, z, options.loadRadius)) {
      if (state.has(rect.file)) continue;
      const request = Symbol(rect.file);
      state.set(rect.file, request);
      const finished = options.tileMaterial(rect).then(
        (material) => {
          arrived.push({ file: rect.file, request, material });
        },
        () => {
          if (state.get(rect.file) === request) state.delete(rect.file);
        },
      );
      pending.add(finished);
      void finished.then(() => pending.delete(finished));
    }
  }

  return {
    group,
    /**
     * Streams tiles around the focus (x, z); call it every frame, it is cheap. At most one tile
     * appears per call, because its upload takes most of a frame (REQ-073); `upload` puts its
     * texture on the graphics card, so a turn of the view does not upload several at once.
     */
    update: (x: number, z: number, upload?: (texture: Texture) => void) => {
      stream(x, z);
      showNext(upload);
    },
    /** Resolves once every tile request made so far is on screen or failed (tests, captures). */
    settled: async (): Promise<void> => {
      await Promise.all(pending);
      while (showNext());
    },
    /** Files of the tiles on screen now, in load order. */
    loaded: (): string[] => {
      return [...state].filter(([, value]) => typeof value !== "symbol").map(([file]) => file);
    },
  };
}
