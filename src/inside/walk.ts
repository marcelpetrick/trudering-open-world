// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: walking in a house: walls and furniture of the storey the player is on, the stairs
 * between the two storeys, and the air that the camera may use.
 */
import { createCollider, type Point } from "../game/collision";
import { RADIUS, type WalkerWorld } from "../game/walker";
import { DOOR_ANGLE, DOOR_REACH, headingGap } from "./doors";
import type { Side } from "./facts";
import type { Box, Placed } from "./furnish";
import {
  CEILING,
  DOOR_HEIGHT,
  type Plan,
  type Rect,
  RISERS,
  type Room,
  STOREY,
  WALL,
} from "./plan";

/** Where the player stands after the door has closed behind them. */
export const START = { x: 0, z: 1.2, heading: 0 } as const;
/** What is higher than this (m) stops the camera. */
const TALL = 1.25;
/** The camera keeps this far (m) from walls and from furniture. */
const MARGIN = 0.16;

const ring = ({ x0, x1, z0, z1 }: Rect): Point[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

/** The walls of a room as thin blocks with gaps at its open doors. */
function wallBlocks(room: Room): Rect[] {
  const thick = WALL / 2;
  return (["front", "back", "low", "high"] as Side[]).flatMap((side) => {
    const along = side === "front" || side === "back";
    const [from, to] = along ? [room.x0, room.x1] : [room.z0, room.z1];
    const doors = room.openings[side]
      .filter(({ kind }) => kind === "door")
      .sort((a, b) => a.at - b.at);
    const edges = [
      from - thick,
      ...doors.flatMap(({ at, half }) => [at - half, at + half]),
      to + thick,
    ];
    const line = { front: room.z0 - thick, back: room.z1, low: room.x0 - thick, high: room.x1 }[
      side
    ];
    return doors.concat([{ kind: "door", at: 0, half: 0, low: 0, high: 0 }]).map((_, i): Rect => {
      const [a, b] = [edges[2 * i] as number, edges[2 * i + 1] as number];
      return along
        ? { x0: a, x1: b, z0: line, z1: line + thick }
        : { x0: line, x1: line + thick, z0: a, z1: b };
    });
  });
}

const inside = ({ x0, x1, z0, z1 }: Rect, x: number, z: number, margin = 0) =>
  x > x0 + margin && x < x1 - margin && z > z0 + margin && z < z1 - margin;

export function createWalk(
  { rooms, stairs, passages }: Plan,
  placed: readonly Placed[],
  people: readonly Point[],
) {
  let level: 0 | 1 = 0;
  const rail = 0.03;
  const colliders = ([0, 1] as const).map((storey) => {
    const here = rooms.filter((room) => room.level === storey);
    const blocks: Rect[] = [
      ...here.flatMap(wallBlocks),
      ...placed.filter(({ room }) => room.level === storey).flatMap(({ solids }) => solids),
    ];
    if (stairs) {
      const { x0, x1, z0, z1, open } = stairs;
      const line = open === "high" ? x1 : x0;
      blocks.push({ x0: line - rail, x1: line + rail, z0, z1 });
      // Below, the high end of the stairs is closed; above, the edge over their first steps.
      const end = storey === 0 ? z1 : z0;
      blocks.push({ x0, x1, z0: end - rail, z1: end + rail });
    }
    return createCollider(blocks.map(ring), storey === 0 ? people : []);
  });
  /** The slope over the edges of the steps; undefined off the stairs. */
  function slope(x: number, z: number): number | undefined {
    if (!stairs || x < stairs.x0 || x > stairs.x1) return undefined;
    const tread = (stairs.z1 - stairs.z0) / (RISERS - 1);
    if (z <= stairs.z0 - tread || z >= stairs.z1) return undefined;
    if (level === 1 && z < stairs.z0) return undefined;
    return (STOREY / RISERS) * (1 + (z - stairs.z0) / tread);
  }
  const heightAt = (x: number, z: number) => slope(x, z) ?? level * STOREY;
  const world: WalkerWorld = {
    heightAt,
    resolve(prevX, prevZ, x, z) {
      const free = (colliders[level] as (typeof colliders)[number]).resolve(
        prevX,
        prevZ,
        x,
        z,
        RADIUS,
      );
      const high = slope(free.x, free.z);
      if (high !== undefined) level = high > STOREY / 2 ? 1 : 0;
      return free;
    },
  };

  const air: Box[] = rooms.map((room) => ({
    ...{ x0: room.x0 + MARGIN, x1: room.x1 - MARGIN, z0: room.z0 + MARGIN, z1: room.z1 - MARGIN },
    y0: room.level * STOREY + 0.12,
    y1: room.level * STOREY + room.ceiling - 0.1,
  }));
  for (const { x0, x1, z0, z1, level: storey } of passages) {
    const across = x1 - x0 < z1 - z0;
    const [dx, dz] = across ? [-MARGIN - 0.01, 0.1] : [0.1, -MARGIN - 0.01];
    air.push({
      ...{ x0: x0 + dx, x1: x1 - dx, z0: z0 + dz, z1: z1 - dz },
      y0: storey * STOREY + 0.12,
      y1: storey * STOREY + DOOR_HEIGHT - 0.1,
    });
  }
  if (stairs) {
    const { x0, x1, z0, z1 } = stairs;
    air.push({
      ...{ x0: x0 + 0.1, x1: x1 - 0.1, z0: z0 + 0.1, z1: z1 - 0.1 },
      ...{ y0: CEILING - 0.11, y1: STOREY + 0.13 },
    });
  }
  const blocks: Box[] = placed
    .filter(({ thing, solids }) => thing.h > TALL && solids.length > 0)
    .flatMap(({ solids, room }) =>
      solids.map(({ x0, x1, z0, z1, y1 }) => ({
        ...{ x0: x0 - 0.1, x1: x1 + 0.1, z0: z0 - 0.1, z1: z1 + 0.1 },
        ...{ y0: room.level * STOREY, y1: room.level * STOREY + y1 + 0.1 },
      })),
    );
  // Somebody who stands there; all of them are on the ground floor.
  const body = 0.38;
  for (const { x, z } of people)
    blocks.push({ x0: x - body, x1: x + body, z0: z - body, z1: z + body, y0: 0, y1: 2 });
  const holds = (box: Box, x: number, y: number, z: number) =>
    inside(box, x, z) && y > box.y0 && y < box.y1;

  return {
    world,
    level: () => level,
    /** Puts the player on a storey (tests). */
    setLevel(to: 0 | 1) {
      level = to;
    },
    roomAt: (x: number, z: number) =>
      rooms.find((room) => room.level === level && inside(room, x, z)),
    /** True at the inner side of the front door, turned to it. */
    atDoor: (x: number, z: number, heading: number) =>
      level === 0 && Math.hypot(x, z) <= DOOR_REACH && headingGap(heading, Math.PI) <= DOOR_ANGLE,
    /** True where the camera has room. */
    airAt: (x: number, y: number, z: number) => {
      if (!air.some((box) => holds(box, x, y, z)) || blocks.some((box) => holds(box, x, y, z)))
        return false;
      if (!stairs || !inside(stairs, x, z, -0.05)) return true;
      const share = (z - stairs.z0) / (stairs.z1 - stairs.z0);
      return y > share * STOREY + 0.35;
    },
  };
}
export type Walk = ReturnType<typeof createWalk>;
