// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: the light of the rooms, worked into the colours of the corners: daylight from each
 * window, warm light from the lamps, and shade in the corners. A room without a window gets the
 * same brightness as the others. Only the spots of the sun on the floor come from a real light.
 */
import type { Light, Vec } from "./brush";
import { openingBox } from "./furnish";
import type { Side } from "./facts";
import { STOREY, type Plan, type Room } from "./plan";

const INWARD: Readonly<Record<Side, Vec>> = {
  front: [0, 0, 1],
  back: [0, 0, -1],
  low: [1, 0, 0],
  high: [-1, 0, 0],
};
/** The mean brightness of walls and floor in every room. */
const MEAN = 0.86;

/** The lamps under the ceiling of a room: one, or more in a big one. */
export function lampsOf(room: Room): Vec[] {
  const [w, d] = [room.x1 - room.x0, room.z1 - room.z0];
  const [nx, nz] = [Math.max(1, Math.round(w / 4.5)), Math.max(1, Math.round(d / 4.5))];
  return Array.from({ length: nx * nz }, (_, i): Vec => [
    room.x0 + (((i % nx) + 0.5) * w) / nx,
    room.level * STOREY + room.ceiling,
    room.z0 + ((Math.floor(i / nx) + 0.5) * d) / nz,
  ]);
}

function lightOf(room: Room): Light {
  const floor = room.level * STOREY;
  const windows = (Object.entries(room.openings) as [Side, Room["openings"][Side]][]).flatMap(
    ([side, openings]) =>
      openings
        .filter(({ kind }) => kind === "window")
        .map(({ at, half, low, high }) => {
          const { x0, z0 } = openingBox(room, side, at, 0, 0);
          return {
            at: [x0, floor + (low + high) / 2, z0] as Vec,
            inward: INWARD[side],
            area: 2 * half * (high - low),
          };
        }),
  );
  const lamps = lampsOf(room).map(([x, y, z]): Vec => [x, y - 0.4, z]);
  const raw: Light = (x, y, z, nx, ny, nz, out) => {
    let day = 0.55 + 0.06 * ny;
    for (const { at, inward, area } of windows) {
      const [dx, dy, dz] = [at[0] - x, at[1] - y, at[2] - z];
      const far = dx * dx + dy * dy + dz * dz + 0.7;
      const root = Math.sqrt(far);
      const facing = Math.max(0, (dx * nx + dy * ny + dz * nz) / root + 0.25);
      const out = Math.max(0, -(dx * inward[0] + dy * inward[1] + dz * inward[2]) / root + 0.1);
      day += (0.75 * area * facing * out) / far;
    }
    let warm = 0;
    for (const [lx, ly, lz] of lamps) {
      const [dx, dy, dz] = [lx - x, ly - y, lz - z];
      const far = dx * dx + dy * dy + dz * dz + 1;
      warm += (0.75 * Math.max(0, (dx * nx + dy * ny + dz * nz) / Math.sqrt(far) + 0.3)) / far;
    }
    // Shade where two surfaces meet.
    const near = (distance: number, across: number) =>
      1 - (0.3 * (1 - Math.abs(across))) / (1 + 14 * distance * distance);
    const shade =
      near(x - room.x0, nx) *
      near(room.x1 - x, nx) *
      near(z - room.z0, nz) *
      near(room.z1 - z, nz) *
      near(y - floor, ny) *
      near(floor + room.ceiling - y, ny);
    // Bright spots level off as in a photograph.
    const soft = (value: number) => (value * shade * 1.6) / (1 + 0.6 * value * shade);
    out[0] = soft(day * 0.98 + warm * 1.1);
    out[1] = soft(day + warm);
    out[2] = soft(day * 1.03 + warm * 0.8);
  };
  const sample = [0, 0, 0];
  let sum = 0;
  let count = 0;
  for (let i = 0.5; i < 6; i++)
    for (let j = 0.5; j < 6; j++) {
      const x = room.x0 + ((room.x1 - room.x0) * i) / 6;
      const z = room.z0 + ((room.z1 - room.z0) * j) / 6;
      raw(x, floor, z, 0, 1, 0, sample);
      sum += sample[1] as number;
      raw(x, floor + 1.2, room.z1, 0, 0, -1, sample);
      sum += sample[1] as number;
      count += 2;
    }
  const scale = MEAN / (sum / count);
  return (x, y, z, nx, ny, nz, out) => {
    raw(x, y, z, nx, ny, nz, out);
    for (let i = 0; i < 3; i++) out[i] = Math.min(1.35, (out[i] as number) * scale);
  };
}

export function createLights({ rooms }: Plan): ReadonlyMap<Room, Light> {
  return new Map(rooms.map((room) => [room, lightOf(room)]));
}
