// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: where the doors of the houses are. The finished wall mesh of the look carries the door of
 * each building in its vertices (src/look/facadeGeometry.ts), so nothing is stored for it.
 */
import { Vector3, type BufferAttribute, type Mesh } from "three";
import { DOOR_SILL, GARAGE_SILL } from "../look/facadeGeometry";

export interface HouseDoor {
  readonly building: number;
  /** The middle of the threshold on the wall, in world metres. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The direction into the house: 0 is +z, as the heading of the walker. */
  readonly heading: number;
  readonly width: number;
  readonly height: number;
  readonly garage: boolean;
}

/** The player opens a door from this far away (m), and turned at most this far (rad) from it. */
export const DOOR_REACH = 1.5;
export const DOOR_ANGLE = Math.PI / 3;
/** The module with the inside loads when a door is this near (m). */
export const DOOR_NEAR = 12;
/** Edge of a square of the index (m). */
const CELL = 16;

/** The angle between two headings, 0 to PI. */
export function headingGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/** The doors in a flattened wall mesh, one for each building that has one. */
export function readDoors(mesh: Mesh): HouseDoor[] {
  const { lookDoor, lookFacadeLayout, position, _building } = mesh.geometry.attributes as Partial<
    Record<string, BufferAttribute>
  >;
  if (!lookDoor || !lookFacadeLayout || !position || !_building) return [];
  const doors = new Map<number, HouseDoor>();
  const [a, b] = [new Vector3(), new Vector3()];
  // The plain arrays: the mesh has more than a million corners.
  const [openings, ids] = [lookDoor.array, _building.array];
  for (let i = 0; i < ids.length; i += 3) {
    const width = openings[4 * i + 1] as number;
    if (width < 0.5 || doors.has(ids[i] as number)) continue;
    const u = lookFacadeLayout.getX(i);
    // The corner farthest along the wall gives its direction.
    const far = [i + 1, i + 2].reduce((best, corner) =>
      Math.abs(lookFacadeLayout.getX(corner) - u) > Math.abs(lookFacadeLayout.getX(best) - u)
        ? corner
        : best,
    );
    const run = lookFacadeLayout.getX(far) - u;
    a.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, far).applyMatrix4(mesh.matrixWorld);
    const [tx, tz] = [(b.x - a.x) / run, (b.z - a.z) / run];
    const along = lookDoor.getX(i) - u;
    const garage = lookDoor.getZ(i) < 0;
    doors.set(_building.getX(i), {
      building: _building.getX(i),
      x: a.x + tx * along,
      y: a.y - lookFacadeLayout.getY(i) + (garage ? GARAGE_SILL : DOOR_SILL) + lookDoor.getW(i),
      z: a.z + tz * along,
      heading: Math.atan2(tz, -tx),
      width,
      height: Math.abs(lookDoor.getZ(i)),
      garage,
    });
  }
  return [...doors.values()];
}

export interface DoorIndex {
  readonly count: number;
  /** True when a door is within DOOR_NEAR of a place. */
  near(x: number, z: number): boolean;
  /** The door that a player at a place with this heading can open. */
  at(x: number, z: number, heading: number): HouseDoor | undefined;
}

export function createDoorIndex(doors: readonly HouseDoor[]): DoorIndex {
  const cells = new Map<string, HouseDoor[]>();
  const cell = (value: number) => Math.floor(value / CELL);
  for (const door of doors) {
    const key = `${cell(door.x)},${cell(door.z)}`;
    cells.set(key, [...(cells.get(key) ?? []), door]);
  }
  /** The doors within a range of at most CELL, with their distance, the nearest first. */
  function around(x: number, z: number, range: number) {
    const found: { door: HouseDoor; distance: number }[] = [];
    for (let i = cell(x - range); i <= cell(x + range); i++) {
      for (let j = cell(z - range); j <= cell(z + range); j++) {
        for (const door of cells.get(`${i},${j}`) ?? []) {
          const distance = Math.hypot(door.x - x, door.z - z);
          if (distance <= range) found.push({ door, distance });
        }
      }
    }
    return found.sort((a, b) => a.distance - b.distance).map(({ door }) => door);
  }
  return {
    count: doors.length,
    near: (x, z) => around(x, z, DOOR_NEAR).length > 0,
    at: (x, z, heading) =>
      around(x, z, DOOR_REACH).find((door) => {
        // In front of the wall, not behind it.
        const ahead =
          (door.x - x) * Math.sin(door.heading) + (door.z - z) * Math.cos(door.heading) > 0;
        return ahead && headingGap(heading, door.heading) <= DOOR_ANGLE;
      }),
  };
}
