// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-067: puts the ramps into the loaded world: its ground, the grid of the cars, and the scene. */
import { Mesh, MeshStandardMaterial, type Object3D } from "three";
import { isBlocked } from "../car/collision";
import type { WalkGraph } from "../npc/graph";
import type { RoadSurface } from "../roads/height";
import type { Breakables } from "./breakables";
import { rampGeometry } from "./rampMesh";
import { nearWalk, placeRamps, rampObstacle, withRamps, type Ramp, type RampSites } from "./ramps";

type HeightAt = (x: number, z: number) => number;
interface RampWorld {
  readonly group: Object3D;
  readonly heightAt: HeightAt;
  readonly roads?:
    | {
        readonly groundAt: HeightAt;
        readonly surfaceAt: (x: number, z: number) => RoadSurface;
      }
    | undefined;
  readonly area: Pick<RampSites, "bounds" | "contains">;
  readonly carSpawn: readonly [x: number, y: number, z: number, heading: number];
}

/** The world with the ramps of this list on its ground; installRamps fills the list. */
export function rampWorld<W extends RampWorld>(world: W, ramps: readonly Ramp[]): W {
  const { heightAt, roads } = world;
  return {
    ...world,
    heightAt: withRamps(heightAt, ramps),
    roads: roads && { ...roads, groundAt: withRamps(roads.groundAt, ramps) },
  };
}

/** Finds the places, and adds the ramps to the list, to the obstacles and to the scene. */
export function installRamps(
  ramps: Ramp[],
  { group, heightAt, roads, area, carSpawn }: RampWorld,
  breakables: Pick<Breakables, "grid" | "addSolid">,
  walk: WalkGraph | undefined,
): void {
  if (!roads || !walk) return;
  const [x, , z] = carSpawn;
  const { grid } = breakables;
  const found = placeRamps({
    start: { x, z },
    bounds: area.bounds,
    contains: area.contains,
    surfaceAt: roads.surfaceAt,
    groundAt: heightAt,
    isFree: (px, pz, heading, length, width) =>
      !isBlocked(
        grid,
        { x: px, z: pz, heading, speed: 0, steerAngle: 0 },
        { length, width, crushes: false },
      ),
    nearPath: nearWalk(walk),
  });
  if (found.length === 0) return;
  // The picture stands on the bare ground, so it comes before the ramps join it.
  const mesh = new Mesh(
    rampGeometry(found, heightAt),
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  );
  mesh.name = "ramps";
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  for (const ramp of found) {
    const { ring, passing } = rampObstacle(ramp);
    breakables.addSolid(ring, passing);
  }
  ramps.push(...found);
}
