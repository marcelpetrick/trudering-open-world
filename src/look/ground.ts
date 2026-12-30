// SPDX-License-Identifier: GPL-3.0-or-later
// Ground for world format 2: terrain patches aligned to the 0.4 m orthophoto tiles, so each
// patch shows one tile once it has loaded near the camera, and the overview until then. Each
// square of a patch picks its own level of detail, and only squares in view are drawn (REQ-073).
import {
  Group,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
  type Texture,
} from "three";
import { vertexHeight, type HeightField } from "../game/terrainHeight";
import { allAtOnce, type Steps } from "../guard/steps";
import type { CellBox } from "./cells";
import { nearest, placesOf, travelled, type Eye, type Place } from "./eyes";
import { firstCut, groundPatches, tilesNear, type Patch, type TileRect } from "./format2";
import { formOf, patchSteps, type PatchForms } from "./groundPatch";
import { cullRanges, outside, type DrawRange } from "./ranges";
import { standStill } from "./standStill";

/** The space that a square of the grid fills. */
function squareBox(field: HeightField, { col, row, cols, rows }: Patch): CellBox {
  const { step, xMin, zMin } = field.grid;
  let low = Infinity;
  let high = -Infinity;
  for (let r = row; r <= row + rows; r++) {
    for (let c = col; c <= col + cols; c++) {
      const y = vertexHeight(field, c, r);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  }
  const [x, z] = [xMin + col * step, zMin + row * step];
  return [x, low, z, x + cols * step, high, z + rows * step];
}

type Part = Pick<DrawRange, "start" | "count">;

/** A square of a patch. `start` and `count` are the part of the index of the level it shows. */
interface Square extends DrawRange {
  start: number;
  count: number;
  /** The part of each level. */
  levels: readonly Part[];
  /** The level that is shown now is right from this distance ... */
  from: number;
  /** ... up to this one. Both are Infinity until the first picture. */
  to: number;
}

const eye = new Vector3();

/** From here on each square of the patch `mesh` shows the level of its own distance. */
function pickLevels(
  mesh: Mesh,
  squares: readonly Square[],
  distances: readonly number[],
  drawn: () => void,
): void {
  const draw = mesh.onBeforeRender.bind(mesh);
  mesh.onBeforeRender = (...args) => {
    eye.setFromMatrixPosition(args[2].matrixWorld);
    for (const square of squares) {
      const [west, low, north, east, high, south] = square.box;
      const x = outside(eye.x, west, east);
      const y = outside(eye.y, low, high);
      const z = outside(eye.z, north, south);
      const away = Math.sqrt(x * x + y * y + z * z);
      // A square that keeps its level costs one distance.
      if (away >= square.from && away < square.to) continue;
      const shown = distances.findLastIndex((distance) => away >= distance);
      square.from = distances[shown] as number;
      square.to = distances[shown + 1] ?? Infinity;
      Object.assign(square, square.levels[shown]);
    }
    draw(...args);
    drawn();
  };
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
  /** Columns and rows of cells per patch. A patch is one draw call and shows one tile. */
  patchCells: readonly [number, number];
  /** Cells per edge of the squares that a patch is drawn in. */
  squareCells: number;
  /**
   * Distance in metres from the camera to the nearest edge of a square, from which each coarser
   * level (stride 1, 2, 4, ...) is used. The first is 0.
   */
  lodDistances: readonly number[];
  /** Tiles within this distance of the focus are loaded ... */
  loadRadius: number;
  /** ... and freed again beyond this one (metres). */
  unloadRadius: number;
}

/** The focus must move this far (metres) before the tiles are checked again. */
const REFRESH = 16;
/**
 * The finest level of a patch is built at the latest this far (metres) before it is drawn. From AHEAD
 * metres before on, each frame builds a small share of the nearest patch, so none has to build a whole
 * one.
 */
const LATEST = 30;
const AHEAD = 120;

/** A patch without its finest level, which has most of the points (REQ-069). */
interface CoarsePatch {
  readonly box: CellBox;
  /** Does the next share of the finest level. The last one shows it and tells true. */
  readonly refine: () => boolean;
  /** How far (m) the nearest place is from where the level is drawn. */
  early: number;
}

export function createLookGround(field: HeightField, options: LookGroundOptions) {
  const { width, height, step, xMin, zMin } = field.grid;
  const group = new Group();
  const byTile = new Map<string, Mesh[]>();
  /** The patches that are not on the graphics card yet. */
  const unseen = new Set<Mesh>();
  let coarse: CoarsePatch[] = [];
  const strides = options.lodDistances.map((_, level) => 2 ** level);
  /** Patches with as many columns, rows and levels have the same index, so they share it. */
  const forms: PatchForms = new Map();
  const first = firstCut(field.grid, options.rects, options.patchCells);
  for (const patch of groundPatches(width, height, ...options.patchCells, first)) {
    const centreX = xMin + (patch.col + patch.cols / 2) * step;
    const centreZ = zMin + (patch.row + patch.rows / 2) * step;
    const tile = options.rects.find(
      (rect) =>
        centreX >= rect.x0 &&
        centreX < rect.x0 + rect.size &&
        centreZ >= rect.z0 &&
        centreZ < rect.z0 + rect.size,
    );
    // The world has photo tiles wherever a player can get near (REQ-069); no ground elsewhere.
    if (options.rects.length > 0 && !tile) continue;
    // The squares have their own columns and rows; the patch gives them their place in the grid.
    const places = groundPatches(patch.cols + 1, patch.rows + 1, options.squareCells).map(
      ({ col, row, cols, rows }) => ({ col: patch.col + col, row: patch.row + row, cols, rows }),
    );
    const squares = places.map((place): Square => {
      const box = squareBox(field, place);
      return { box, levels: [], start: 0, count: 0, from: Infinity, to: Infinity };
    });
    /** The levels lie one after the other in one mesh, so a patch is one draw call. */
    const build = function* (used: readonly number[]): Steps<BufferGeometry> {
      const middle = { x: centreX, z: centreZ };
      const geometry = yield* patchSteps(field, places, used, forms, middle);
      const { groups } = geometry;
      squares.forEach((square, at) => {
        // The finest level of `used` stands in for a finer one.
        square.levels = strides.map((stride) => {
          const level = Math.max(0, used.indexOf(stride));
          return groups[level * places.length + at] as Part;
        });
        square.from = square.to = Infinity;
      });
      geometry.clearGroups();
      return geometry;
    };
    const [, ...later] = strides;
    const geometry = allAtOnce(build(later.length > 0 ? later : strides));
    const mesh = new Mesh(geometry, options.overview);
    mesh.position.set(centreX, 0, centreZ);
    mesh.receiveShadow = true;
    cullRanges(mesh, squares);
    unseen.add(mesh);
    pickLevels(mesh, squares, options.lodDistances, () => unseen.delete(mesh));
    if (tile) byTile.set(tile.file, [...(byTile.get(tile.file) ?? []), mesh]);
    group.add(mesh);
    if (later.length === 0) continue;
    // The long part of the finest level is done now, and not while somebody drives (REQ-073).
    formOf(places, strides, forms);
    const west = xMin + patch.col * step;
    const north = zMin + patch.row * step;
    const finest = build(strides);
    coarse.push({
      early: Infinity,
      box: [west, 0, north, west + patch.cols * step, 0, north + patch.rows * step],
      refine: () => {
        const { done, value } = finest.next();
        if (!done) return false;
        mesh.geometry = value;
        // Other patches still use the index, and three.js would free it too.
        geometry.setIndex(null).dispose();
        unseen.add(mesh);
        return true;
      },
    });
  }
  standStill(group);

  /** The patches whose finest level comes next, the nearest first. */
  let due: CoarsePatch[] = [];
  /** Builds the finest level of the patches near the focus, and looks which ones come next. */
  function refine(places: readonly Place[]) {
    const drawn = options.lodDistances[1] as number;
    coarse = coarse.filter((patch) => {
      const [west, , north, east, , south] = patch.box;
      const away = nearest(places, ({ x, z }) =>
        Math.hypot(outside(x, west, east), outside(z, north, south)),
      );
      patch.early = away - drawn;
      if (patch.early > LATEST) return true;
      while (!patch.refine()) continue;
      return false;
    });
    due = coarse.filter(({ early }) => early <= AHEAD).sort((a, b) => a.early - b.early);
  }

  /** Does the next share of the nearest patch that is due. */
  function refineAhead() {
    const [next] = due;
    if (!next?.refine()) return;
    due.shift();
    coarse.splice(coarse.indexOf(next), 1);
  }

  let ahead: Mesh | undefined;
  /**
   * Has the nearest unseen patch drawn although it may be out of view. None of its squares is
   * drawn then, but three.js uploads it. So a turn or a jump does not upload many at once.
   */
  function uploadAhead(places: readonly Place[]) {
    if (ahead && unseen.has(ahead)) return;
    if (ahead) ahead.frustumCulled = true;
    const away = ({ position }: Mesh) =>
      nearest(places, ({ x, z }) => Math.hypot(position.x - x, position.z - z));
    ahead = [...unseen].sort((a, b) => away(a) - away(b))[0];
    if (ahead) ahead.frustumCulled = false;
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
  let last: readonly Place[] = [];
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

  /** The tiles so near to one of the places. */
  const around = (places: readonly Place[], radius: number) =>
    new Set(places.flatMap(({ x, z }) => tilesNear(tiles, x, z, radius)));
  function stream(places: readonly Place[]) {
    if (travelled(last, places) < REFRESH) return;
    last = places;
    if (coarse.length > 0) refine(places);
    const keep = around(places, options.unloadRadius);
    for (const rect of tiles) {
      const current = state.get(rect.file);
      if (current === undefined || keep.has(rect)) continue;
      state.delete(rect.file);
      if (typeof current !== "symbol") {
        show(rect.file, options.overview);
        free(current);
      }
    }
    for (const rect of around(places, options.loadRadius)) {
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
     * texture on the graphics card, so a turn of the view does not upload several at once. The
     * patches themselves follow one per picture without a new tile, and so do the shares of their
     * finest level. The `others` are the cameras of the other views (REQ-104).
     */
    update: (
      x: number,
      z: number,
      upload?: (texture: Texture) => void,
      others?: readonly Eye[],
    ) => {
      const places = placesOf(x, z, others);
      stream(places);
      if (showNext(upload)) return;
      uploadAhead(places);
      refineAhead();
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
