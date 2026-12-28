// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Is a fence or a hedge between two places? A fence stops everybody on foot (CR-09); a hedge stops only
 * dogs, and people with a dog take no way through one (REQ-087, A-7). Pure.
 * It goes into the NpcOptions.
 */
import { cellKey } from "../worldPositions";
import { barrierPieces, type BarrierPiece, type Stretch } from "./barriers";
import type { Break } from "./breakables";
import type { StreetLifeData } from "./furniture";

/**
 * "built": as the map has it; "standing": without the openings that were torn since. With "fence" the
 * hedges do not count.
 */
export type FenceBetween = (
  ax: number,
  az: number,
  bx: number,
  bz: number,
  which: "built" | "standing",
  only?: "fence",
) => boolean;

/** Edge (m) of a cell of the grid with the pieces. */
const CELL = 16;

/** Calls `visit` with each cell of the rectangle round two places, until it returns true. */
function someCell(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  visit: (key: number) => boolean,
): boolean {
  const toX = Math.floor(Math.max(ax, bx) / CELL);
  const toZ = Math.floor(Math.max(az, bz) / CELL);
  for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= toX; cx++) {
    for (let cz = Math.floor(Math.min(az, bz) / CELL); cz <= toZ; cz++) {
      if (visit(cellKey(cx, cz))) return true;
    }
  }
  return false;
}

/** How far along the piece (m) the way from a to b crosses it; undefined when it does not. */
function crossedAt(
  { a, b, length }: BarrierPiece,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number | undefined {
  const [wayX, wayZ] = [bx - ax, bz - az];
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const turn = wayX * dz - wayZ * dx;
  if (turn === 0) return undefined;
  const [offX, offZ] = [a[0] - ax, a[1] - az];
  const onWay = (offX * dz - offZ * dx) / turn;
  const onPiece = (offX * wayZ - offZ * wayX) / turn;
  const crosses = onWay >= 0 && onWay <= 1 && onPiece >= 0 && onPiece <= 1;
  return crosses ? onPiece * length : undefined;
}

/** `breaks` is the list of breakables.ts: everything that broke so far, in order. */
export function createFenceBetween(
  street: Pick<StreetLifeData, "hedges" | "fences">,
  breaks: () => readonly Pick<Break, "barrier">[],
): FenceBetween {
  // The same order as in breakables.ts, so `ref` of a break is the place in this list.
  const pieces = barrierPieces(street);
  const cells = new Map<number, number[]>();
  pieces.forEach(({ a, b, halfWidth }, ref) => {
    // What is too low to stop a car stops nobody else either.
    if (halfWidth === undefined) return;
    someCell(...a, ...b, (key) => {
      const cell = cells.get(key);
      if (cell) cell.push(ref);
      else cells.set(key, [ref]);
      return false;
    });
  });
  /** What stands of each piece that was torn, and how many breaks were read. */
  const torn = new Map<number, readonly Stretch[]>();
  let read = 0;
  function readBreaks() {
    const list = breaks();
    for (; read < list.length; read++) {
      const barrier = list[read]?.barrier;
      if (barrier) torn.set(barrier.ref, barrier.standing);
    }
  }
  return (ax, az, bx, bz, which, only) => {
    readBreaks();
    return someCell(ax, az, bx, bz, (key) =>
      (cells.get(key) ?? []).some((ref) => {
        const piece = pieces[ref] as BarrierPiece;
        if (only && piece.kind !== only) return false;
        const at = crossedAt(piece, ax, az, bx, bz);
        if (at === undefined) return false;
        const left = which === "standing" ? torn.get(ref) : undefined;
        return !left || left.some(([from, to]) => at >= from && at <= to);
      }),
    );
  };
}
