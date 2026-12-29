// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: blades of grass and flowers around the camera. The map is cut into squares, and those in
 * reach have a row each in the texture of blades.ts. A picture plants a few new squares, and it lists
 * the groups of tufts in view, the nearest first. All of it is one draw call, and none without grass.
 */
import { Box3, Frustum, Matrix4, type Camera, type Texture } from "three";
import type { WorldBounds } from "../game/worldArea";
import { outside } from "../look/ranges";
import { windClock } from "../trees/wind";
import { CHUNK_TRIANGLES, createBlades } from "./blades";
import { CELL, CHUNK, plantCell, REACH, TUFT_NUMBERS, TUFTS, type MeadowGround } from "./plants";

/** Squares along a side of the grid. It goes with the camera, and a square keeps its row. */
export const SIDE = 2 * Math.ceil(REACH / CELL) + 1;
/** At most so many triangles are in a picture. */
export const MOST_TRIANGLES = 20_000;
const MOST_CHUNKS = Math.floor(MOST_TRIANGLES / CHUNK_TRIANGLES);
/** So many squares are planted in a second, whatever the rate of the pictures; one takes 0.05 ms. */
export const PLANTED = 180;
/** A pause longer than this (s), as while the shader is made, is not caught up in one picture. */
const LONGEST = 0.1;
/** The numbers of a row, and of a group of tufts. */
const ROW = TUFTS * TUFT_NUMBERS;
const CHUNK_NUMBERS = CHUNK * TUFT_NUMBERS;

/** Who presses the grass down: a line on the ground (m) and how far to its sides. */
export interface Press {
  readonly x: number;
  readonly z: number;
  /** The direction of the line and half its length; without them it is a point. */
  readonly heading?: number;
  readonly half?: number;
  readonly radius: number;
}

interface Square {
  cx: number;
  cz: number;
  count: number;
  low: number;
  high: number;
  away: number;
}

/** Math.hypot takes many times as long, and a picture asks a thousand times. */
const long = (a: number, b: number) => Math.sqrt(a * a + b * b);
const wrap = (cell: number) => ((cell % SIDE) + SIDE) % SIDE;

export function createMeadow(ground: MeadowGround, photo: Texture, bounds: WorldBounds) {
  const blades = createBlades({ photo, bounds, cells: SIDE * SIDE, chunks: MOST_CHUNKS });
  const { mesh, tufts, chunk, presses, pressed } = blades;
  const { geometry } = mesh;
  const data = tufts.image.data as Float32Array;
  const list = chunk.array as Float32Array;
  const squares = Array.from({ length: SIDE * SIDE }, (): Square => ({
    cx: NaN,
    cz: NaN,
    count: 0,
    low: 0,
    high: 0,
    away: 0,
  }));
  const frustum = new Frustum();
  const view = new Matrix4();
  /** The view of the last list, and how many groups it has; -1 when squares were planted since. */
  const listedView = new Matrix4();
  let listed = -1;
  const box = new Box3();
  const seen: Square[] = [];
  const missing: { cx: number; cz: number; away: number }[] = [];
  const nearestFirst = (a: { away: number }, b: { away: number }) => a.away - b.away;
  let [middleX, middleZ, complete] = [NaN, NaN, false];
  let before = windClock.value;

  /** The distance on the ground from (x, z) to a square. */
  const awayFrom = (x: number, z: number, cx: number, cz: number) =>
    long(outside(x, cx * CELL, (cx + 1) * CELL), outside(z, cz * CELL, (cz + 1) * CELL));

  function plant(cx: number, cz: number) {
    const slot = wrap(cz) * SIDE + wrap(cx);
    const row = data.subarray(slot * ROW, (slot + 1) * ROW);
    const planted = plantCell(ground, cx, cz, windClock.value, row);
    // The rest of the last group is empty.
    const rest = planted.count * TUFT_NUMBERS;
    row.fill(0, rest, Math.ceil(rest / CHUNK_NUMBERS) * CHUNK_NUMBERS);
    Object.assign(squares[slot] as Square, { cx, cz, ...planted });
    listed = -1;
    if (planted.count === 0) return;
    tufts.needsUpdate = true;
    send(slot);
  }

  /** While no grass is in view nothing takes the ranges away, so each row has one at most. */
  function send(slot: number) {
    if (!tufts.updateRanges.some(({ start }) => start === slot * ROW))
      tufts.addUpdateRange(slot * ROW, ROW);
  }

  /** Plants up to `most` of the squares in reach that are new, the nearest first. */
  function plantNear(x: number, z: number, most: number) {
    const [cellX, cellZ] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    if (cellX === middleX && cellZ === middleZ && complete) return;
    [middleX, middleZ] = [cellX, cellZ];
    missing.length = 0;
    const half = (SIDE - 1) / 2;
    for (let cz = cellZ - half; cz <= cellZ + half; cz++)
      for (let cx = cellX - half; cx <= cellX + half; cx++) {
        const square = squares[wrap(cz) * SIDE + wrap(cx)] as Square;
        if (square.cx !== cx || square.cz !== cz)
          missing.push({ cx, cz, away: awayFrom(x, z, cx, cz) });
      }
    missing.sort(nearestFirst);
    for (const { cx, cz } of missing.slice(0, most)) plant(cx, cz);
    complete = missing.length <= most;
  }

  /** Lists the groups of tufts in view and tells how many there are. */
  function listSeen(camera: Camera, x: number, y: number, z: number): number {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    // A camera that stands still sees the same groups as in the last picture.
    if (listed >= 0 && view.equals(listedView)) return listed;
    listedView.copy(view);
    seen.length = 0;
    for (const square of squares) {
      const { cx, cz, count, low, high } = square;
      if (count === 0) continue;
      square.away = long(awayFrom(x, z, cx, cz), outside(y, low, high));
      if (square.away >= REACH) continue;
      // The wind and a neighbour move the tips out of their square.
      box.min.set(cx * CELL - 0.3, low - 0.1, cz * CELL - 0.3);
      box.max.set((cx + 1) * CELL + 0.3, high + 0.1, (cz + 1) * CELL + 0.3);
      if (frustum.intersectsBox(box)) seen.push(square);
    }
    seen.sort(nearestFirst);
    let used = 0;
    let changed = false;
    for (const { cx, cz, count, away } of seen) {
      const first = ((wrap(cz) * SIDE + wrap(cx)) * TUFTS) / CHUNK;
      for (let part = 0; part * CHUNK < count && used < MOST_CHUNKS; part++) {
        // The tufts of a square can be fewer than its places, so the first one tells its own end.
        if ((data[(first + part) * CHUNK_NUMBERS + 5] as number) <= away) break;
        changed ||= list[used] !== first + part;
        list[used++] = first + part;
      }
    }
    if (changed) chunk.needsUpdate = true;
    listed = used;
    return used;
  }

  return {
    mesh,
    /**
     * Shows the grass for the next picture of this camera. `who` presses it down; at most the first
     * two count. At most `most` squares are planted, else as many as the time since the last picture
     * allows.
     */
    update(camera: Camera, who: readonly (Press | undefined)[] = [], most?: number) {
      const { x, y, z } = camera.position;
      const seconds = Math.min(LONGEST, Math.max(0, windClock.value - before));
      before = windClock.value;
      mesh.visible = false;
      // From the plane there is nothing to see.
      if (y - ground.heightAt(x, z) >= REACH) return;
      plantNear(x, z, most ?? Math.max(1, Math.round(seconds * PLANTED)));
      const used = listSeen(camera, x, y, z);
      geometry.instanceCount = used * CHUNK;
      mesh.visible = used > 0;
      presses.forEach((line, slot) => {
        const { x: atX, z: atZ, heading = 0, half = 0, radius } = who[slot] ?? NOBODY;
        const [dx, dz] = [half * Math.sin(heading), half * Math.cos(heading)];
        line.set(atX - dx, atZ - dz, atX + dx, atZ + dz);
        pressed.setComponent(slot, radius);
      });
    },
    /** REQ-080: a new graphics card gets every row again, not only the ones planted since. */
    renew: () => {
      squares.forEach(({ count }, slot) => {
        if (count > 0) send(slot);
      });
      tufts.needsUpdate = true;
    },
    dispose: () => {
      mesh.removeFromParent();
      geometry.dispose();
      mesh.material.dispose();
      tufts.dispose();
    },
  };
}

const NOBODY: Press = { x: 1e6, z: 1e6, radius: 0 };
