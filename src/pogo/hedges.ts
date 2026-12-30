// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088, CR-08: the pogo stick crushes the part of a hedge on which it lands, so something breaks
 * on foot, too. Fences and all other things hold. The hedge itself breaks by the rules of the
 * vehicles (src/street/breakables.ts). No three.js scene and no DOM.
 */
import type { Breaks } from "../car/breakThrough";
import type { CarCollisionGrid, PointXZ } from "../car/collision";
import type { Broken } from "../npc";
import { barrierPieces, type BarrierPiece } from "../street/barriers";
import { LEAST_CAR_MASS } from "../street/breakRules";
import type { StreetLifeData } from "../street/furniture";
import type { PogoState } from "./physics";

/**
 * All the weight comes down on one rubber tip, so a hedge takes a landing like a slow car: the mass
 * (kg), the width (m), which gives the shortest opening of 2 m, and the least speed (m/s).
 */
const TIP = { mass: LEAST_CAR_MASS, width: 0.5 };
const LEAST_SPEED = 2;
/** For the comparison of two outlines (m). */
const SAME = 1e-6;

/** Metres along a piece and to its side. */
function placeOn({ a, b, length }: BarrierPiece, [x, z]: PointXZ): readonly [number, number] {
  const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const [dx, dz] = [x - a[0], z - a[1]];
  return [dx * ux + dz * uz, dx * uz - dz * ux];
}

export function createHedgeCrusher(options: {
  readonly street: Pick<StreetLifeData, "hedges">;
  readonly grid: () => CarCollisionGrid;
  readonly breaks: Breaks;
  /** Tells the people in the street. */
  readonly harm: (broken: Omit<Broken, "who">) => void;
}) {
  const hedges = barrierPieces({ hedges: options.street.hedges, fences: [] }).flatMap((piece) =>
    piece.halfWidth === undefined ? [] : [{ piece, halfWidth: piece.halfWidth }],
  );

  /** What stands of a hedge at a place: the outline in the grid that has the sides of the hedge. */
  function standingAt(piece: BarrierPiece, halfWidth: number, tip: PointXZ): object | undefined {
    const { cells, cellSize } = options.grid();
    const key = `${Math.floor(tip[0] / cellSize)},${Math.floor(tip[1] / cellSize)}`;
    const [at] = placeOn(piece, tip);
    return cells.get(key)?.find((item) => {
      if (!("rings" in item)) return false;
      const corners = item.rings.flat().map((corner) => placeOn(piece, corner));
      const along = corners.map(([metres]) => metres);
      return (
        corners.every(([, aside]) => Math.abs(Math.abs(aside) - halfWidth) < SAME) &&
        at >= Math.min(...along) &&
        at <= Math.max(...along)
      );
    });
  }

  /** Call it with the state before and after each step of the stick. */
  return (before: PogoState, after: PogoState) => {
    if (!before.airborne || after.airborne) return;
    const { x, z, vx, vz } = after;
    const tip = [x, z] as const;
    for (const { piece, halfWidth } of hedges) {
      const [along, aside] = placeOn(piece, tip);
      if (Math.abs(aside) > halfWidth || along < 0 || along > piece.length) continue;
      const obstacle = standingAt(piece, halfWidth, tip);
      if (!obstacle) continue;
      // Straight across the hedge, to the side to which the stick goes: along it the opening of a
      // vehicle gets longer.
      const across = Math.atan2(piece.b[1] - piece.a[1], piece.a[0] - piece.b[0]);
      const goesBack = vx * Math.sin(across) + vz * Math.cos(across) < 0;
      const heading = goesBack ? across + Math.PI : across;
      const speed = Math.max(LEAST_SPEED, -before.vy);
      const normal = [-Math.sin(heading), -Math.cos(heading)] as const;
      const contact = { kind: "fence", point: tip, normal, impactSpeed: speed } as const;
      const hitter = { x, z, heading, speed, steerAngle: 0 };
      if (options.breaks(obstacle, contact, hitter, 1, TIP))
        options.harm({ kind: "hedge", x, z, by: "foot" });
    }
  };
}
