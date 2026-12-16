// SPDX-License-Identifier: GPL-3.0-or-later
import { InstancedMesh, Matrix4, Vector3, type MeshStandardMaterial } from "three";
import { buildFurniture, emptyStreetLife, type StreetLifeData } from "./furniture";
import type { LensRecord } from "./lights";
import type { HeightAt } from "./markings";
import type { Point2 } from "./speedTrap";

type Site = Point2 & { heading?: number; group?: number };
type Visibility = (point: Point2) => boolean;
const POINT = new Vector3();

/** Draw repeated furniture from a single geometry per shape, using the authored dimensions. */
export function instanceFurniture(
  data: StreetLifeData,
  heightAt: HeightAt,
  material: MeshStandardMaterial,
) {
  const batches: { mesh: InstancedMesh; instances: { site: Site; matrix: Matrix4 }[] }[] = [];
  const lenses: LensRecord[] = [];
  let triangles = 0;

  function add(name: string, shape: Partial<StreetLifeData>, sites: readonly Site[]) {
    if (sites.length === 0) return;
    const template = buildFurniture({ ...emptyStreetLife(), ...shape }, () => 0);
    const mesh = new InstancedMesh(template.solid.geometry(), material, sites.length);
    mesh.name = name;
    mesh.frustumCulled = false;
    const instances = sites.map((site, i) => {
      const { x, z, heading = 0 } = site;
      const matrix = new Matrix4().makeRotationY(-heading).setPosition(x, heightAt(x, z), z);
      mesh.setMatrixAt(i, matrix);
      for (const lens of template.lenses) {
        POINT.set(lens.x, lens.y, lens.z).applyMatrix4(matrix);
        lenses.push({
          ...lens,
          x: POINT.x,
          y: POINT.y,
          z: POINT.z,
          heading: lens.heading + heading,
          // A signal keeps its group; a camera flash uses the index of its speed trap.
          group: site.group ?? i,
        });
      }
      return { site, matrix };
    });
    triangles += template.solid.triangles * sites.length;
    batches.push({ mesh, instances });
  }

  add(
    "Street lamps",
    { lamps: [[0, 0, 0]] },
    data.lamps.map(([x, z, heading]) => ({ x, z, heading })),
  );
  for (const kind of ["car", "ped"] as const) {
    add(
      `Signals (${kind})`,
      { signals: [{ x: 0, z: 0, heading: 0, kind, group: 0 }] },
      data.signals.filter((signal) => signal.kind === kind),
    );
  }
  add(
    "Benches",
    { benches: [[0, 0]] },
    data.benches.map(([x, z]) => ({ x, z })),
  );
  add(
    "Bins",
    { bins: [[0, 0]] },
    data.bins.map(([x, z]) => ({ x, z })),
  );
  add(
    "Bollards",
    { bollards: [[0, 0]] },
    data.bollards.map(([x, z]) => ({ x, z })),
  );
  for (const part of ["shelter", "bench", "bin"] as const) {
    add(
      `Bus stop ${part}`,
      {
        busStops: [
          { x: 0, z: 0, heading: 0, shelter: false, bench: false, bin: false, [part]: true },
        ],
      },
      data.busStops.filter((stop) => stop[part]),
    );
  }
  add(
    "Speed cameras",
    {
      speedTraps: [{ x: 0, z: 0, heading: 0, camera: [0, 0], limit: 50, reach: 10 }],
    },
    data.speedTraps.map(({ camera: [x, z], heading }) => ({ x, z, heading })),
  );

  return {
    lenses,
    triangles,
    meshes: batches.map(({ mesh }) => mesh),
    update(visible: Visibility) {
      for (const { mesh, instances } of batches) {
        let count = 0;
        for (const { site, matrix } of instances) {
          if (visible(site)) mesh.setMatrixAt(count++, matrix);
        }
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
