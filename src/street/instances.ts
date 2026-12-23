// SPDX-License-Identifier: GPL-3.0-or-later
import { InstancedMesh, Matrix4, Vector3, type MeshStandardMaterial, type Sphere } from "three";
import { buildFurniture, emptyStreetLife, type StreetLifeData } from "./furniture";
import type { LensRecord } from "./lights";
import type { HeightAt } from "./markings";
import type { Point2 } from "./speedTrap";

/** `post` names what can break, such as "lamp:3" (REQ-041) or "bench:3" (REQ-059). */
type Site = Point2 & { heading?: number; group?: number; post?: string };
interface Placed {
  site: Site;
  matrix: Matrix4;
  placed: Matrix4;
}
interface Batch {
  mesh: InstancedMesh;
  instances: Placed[];
  bounds: Sphere;
}
export type StreetVisibility = (center: Vector3, radius: number) => boolean;
const POINT = new Vector3();

/** Draw repeated furniture from a single geometry per shape, using the authored dimensions. */
export function instanceFurniture(
  data: StreetLifeData,
  heightAt: HeightAt,
  material: MeshStandardMaterial,
) {
  const batches: Batch[] = [];
  const posts = new Map<string, { batch: Batch; instance: Placed }>();
  let shown: StreetVisibility = () => true;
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
      const y = heightAt(x, z);
      const matrix = new Matrix4().makeRotationY(-heading).setPosition(x, y, z);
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
          ...(site.post !== undefined && { post: site.post }),
        });
      }
      return { site, matrix, placed: matrix.clone() };
    });
    triangles += template.solid.triangles * sites.length;
    mesh.geometry.computeBoundingSphere();
    const batch = { mesh, instances, bounds: mesh.geometry.boundingSphere as Sphere };
    batches.push(batch);
    for (const instance of instances) {
      if (instance.site.post !== undefined) posts.set(instance.site.post, { batch, instance });
    }
  }

  add(
    "Street lamps",
    { lamps: [[0, 0, 0]] },
    data.lamps.map(([x, z, heading], i) => ({ x, z, heading, post: `lamp:${i}` })),
  );
  for (const kind of ["car", "ped"] as const) {
    add(
      `Signals (${kind})`,
      { signals: [{ x: 0, z: 0, heading: 0, kind, group: 0 }] },
      data.signals
        .map((signal, i) => ({ ...signal, post: `signal:${i}` }))
        .filter((signal) => signal.kind === kind),
    );
  }
  add(
    "Benches",
    { benches: [[0, 0]] },
    data.benches.map(([x, z], i) => ({ x, z, post: `bench:${i}` })),
  );
  add(
    "Bins",
    { bins: [[0, 0]] },
    data.bins.map(([x, z], i) => ({ x, z, post: `bin:${i}` })),
  );
  add(
    "Bicycle stands",
    { bikeStands: [[0, 0, 0]] },
    data.bikeStands.map(([x, z, heading], i) => ({ x, z, heading, post: `bikeStand:${i}` })),
  );
  add(
    "Post boxes",
    { postBoxes: [[0, 0, 0]] },
    data.postBoxes.map(([x, z, heading], i) => ({ x, z, heading, post: `postBox:${i}` })),
  );
  add(
    "Bollards",
    { bollards: [[0, 0]] },
    data.bollards.map(([x, z], i) => ({ x, z, post: `bollard:${i}` })),
  );
  for (const [part, name] of [
    ["shelter", "stopShelter"],
    ["bench", "stopBench"],
    ["bin", "stopBin"],
  ] as const) {
    add(
      `Bus stop ${part}`,
      {
        busStops: [
          { x: 0, z: 0, heading: 0, shelter: false, bench: false, bin: false, [part]: true },
        ],
      },
      data.busStops
        .map((stop, i) => ({ ...stop, post: `${name}:${i}` }))
        .filter((stop) => stop[part]),
    );
  }
  add(
    "Speed cameras",
    {
      speedTraps: [{ x: 0, z: 0, heading: 0, camera: [0, 0], limit: 50, reach: 10 }],
    },
    data.speedTraps.map(({ camera: [x, z], heading }, i) => ({
      x,
      z,
      heading,
      post: `camera:${i}`,
    })),
  );

  function pack({ mesh, instances, bounds }: Batch) {
    let count = 0;
    for (const { placed } of instances) {
      POINT.copy(bounds.center).applyMatrix4(placed);
      if (shown(POINT, bounds.radius)) mesh.setMatrixAt(count++, placed);
    }
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    lenses,
    triangles,
    meshes: batches.map(({ mesh }) => mesh),
    update(visible: StreetVisibility) {
      shown = visible;
      batches.forEach(pack);
    },
    /** Moves one post (REQ-041) by `pose` from where it stands; unknown posts are ignored. */
    setPose(post: string, pose: Matrix4) {
      const found = posts.get(post);
      if (!found) return;
      found.instance.placed.multiplyMatrices(pose, found.instance.matrix);
      pack(found.batch);
    },
  };
}
