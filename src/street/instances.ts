// SPDX-License-Identifier: GPL-3.0-or-later
import {
  InstancedMesh,
  Matrix4,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type MeshStandardMaterial,
  type Sphere,
} from "three";
import {
  buildFurniture,
  emptyStreetLife,
  type OrientedSite,
  type SignalRecord,
  type StreetLifeData,
} from "./furniture";
import type { LensRecord } from "./lights";
import type { HeightAt } from "./markings";
import { createPacking, type Packed, type StreetVisibility } from "./packing";
import { PLAY, playGeometry, type PlayKind } from "./play";
import type { Point2 } from "./speedTrap";

/** `post` names what can break, such as "lamp:3" (REQ-041) or "bench:3" (REQ-059). */
type Site = Point2 & { heading?: number; group?: number; post: string };
interface Placed extends Packed {
  site: Site;
  matrix: Matrix4;
  placed: Matrix4;
}
interface Batch {
  mesh: InstancedMesh;
  packing: ReturnType<typeof createPacking<Placed>>;
  bounds: Sphere;
}
/** One shape around the origin. */
interface Template {
  readonly geometry: BufferGeometry;
  readonly triangles: number;
  readonly lenses: readonly LensRecord[];
}
const POINT = new Vector3();

/** Lights for the same traffic this near (m) behind each other and beside each other are one row. */
const ROW = { length: 15, width: 5 };
/** A stop line is this wide (m); that of a light is this near, and at right angles to the traffic. */
const STOP_LINE = { width: 0.5, reach: 9, across: 0.4 };
/** The arm over one lane, and over a road with more: to the middle, clear of the trees at the kerb. */
const ARM = { short: 2.4, long: 5.5, wide: 6.5 };

/**
 * REQ-021: how far the arm of a light reaches over the road; 0 without an arm (A-362). The last light
 * of each row has one: the head on it is seen from far away, and by those who wait at the first line.
 */
export function armOf(
  signal: SignalRecord,
  { signals, markings }: Pick<StreetLifeData, "signals" | "markings">,
): number {
  if (signal.kind !== "car") return 0;
  // The lenses look towards the traffic, which drives the other way.
  const [ux, uz] = [-Math.cos(signal.heading), -Math.sin(signal.heading)];
  /** How far a place is ahead of the light and to the left of it, as the traffic sees it. */
  const from = (x: number, z: number) => {
    const [dx, dz] = [x - signal.x, z - signal.z];
    return { ahead: dx * ux + dz * uz, left: dx * uz - dz * ux };
  };
  const hasNext = signals.some(({ x, z, kind, heading }) => {
    const { ahead, left } = from(x, z);
    const inRow = ahead > 0 && ahead < ROW.length && Math.abs(left) < ROW.width;
    return kind === "car" && inRow && Math.cos(heading - signal.heading) > 0.85;
  });
  if (hasNext) return 0;
  let nearest = STOP_LINE.reach;
  let arm = 0;
  for (const { w, p } of markings) {
    const [a, b] = p;
    if (w !== STOP_LINE.width || p.length !== 2 || !a || !b) continue;
    const [one, two] = [from(...a), from(...b)];
    const gap = Math.hypot(one.ahead + two.ahead, one.left + two.left) / 2;
    const slant = Math.abs(one.ahead - two.ahead);
    if (gap >= nearest || slant > STOP_LINE.across * Math.hypot(a[0] - b[0], a[1] - b[1])) continue;
    nearest = gap;
    const far = Math.max(one.left, two.left);
    // Some posts stand on the left of their lane: there is no road for an arm on their other side.
    arm = far < 0 ? 0 : far < ARM.wide ? ARM.short : ARM.long;
  }
  return arm;
}

/** Draw repeated furniture from a single geometry per shape, using the authored dimensions. */
export function instanceFurniture(
  data: StreetLifeData,
  heightAt: HeightAt,
  material: MeshStandardMaterial,
) {
  const batches: Batch[] = [];
  const posts = new Map<string, { batch: Batch; instance: Placed }>();
  const lenses: LensRecord[] = [];
  let triangles = 0;

  function add(name: string, shape: Partial<StreetLifeData>, sites: readonly Site[]) {
    place(name, sites, () => {
      const { solid, lenses } = buildFurniture({ ...emptyStreetLife(), ...shape }, () => 0);
      return { geometry: solid.geometry(), triangles: solid.triangles, lenses };
    });
  }

  function place(name: string, sites: readonly Site[], build: () => Template) {
    if (sites.length === 0) return;
    const template = build();
    const mesh = new InstancedMesh(template.geometry, material, sites.length);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.geometry.computeBoundingSphere();
    const bounds = mesh.geometry.boundingSphere as Sphere;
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
          post: site.post,
        });
      }
      const center = bounds.center.clone().applyMatrix4(matrix);
      return { site, matrix, placed: matrix.clone(), center, radius: bounds.radius };
    });
    triangles += template.triangles * sites.length;
    const packing = createPacking(mesh, instances, [mesh.instanceMatrix], ({ placed }, slot) => {
      mesh.setMatrixAt(slot, placed);
    });
    const batch = { mesh, packing, bounds };
    batches.push(batch);
    for (const instance of instances) posts.set(instance.site.post, { batch, instance });
  }

  add(
    "Street lamps",
    { lamps: [[0, 0, 0]] },
    data.lamps.map(([x, z, heading], i) => ({ x, z, heading, post: `lamp:${i}` })),
  );
  const signals = data.signals.map((signal, i) => ({
    ...{ ...signal, post: `signal:${i}` },
    arm: armOf(signal, data),
  }));
  for (const [name, kind, arm] of [
    ["car", "car", 0],
    ["short arm", "car", ARM.short],
    ["long arm", "car", ARM.long],
    ["ped", "ped", 0],
  ] as const) {
    add(
      `Signals (${name})`,
      { signals: [{ x: 0, z: 0, heading: 0, kind, group: 0, arm }] },
      signals.filter((signal) => signal.kind === kind && signal.arm === arm),
    );
  }
  add(
    "Benches",
    { benches: [[0, 0]] },
    // The drawn bench looks to -z; without a heading it stays like that.
    data.benches.map(([x, z, facing = -Math.PI / 2], i) => ({
      x,
      z,
      heading: facing + Math.PI / 2,
      post: `bench:${i}`,
    })),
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

  const sites = (name: string, list: readonly OrientedSite[]) =>
    list.map(([x, z, heading], i) => ({ x, z, heading, post: `${name}:${i}` }));
  const goals = data.goals.map(([x, z, heading, width], i) => ({
    ...{ x, z, heading, width },
    post: `goal:${i}`,
  }));
  for (const width of new Set(goals.map((goal) => goal.width))) {
    add(
      `Goals (${width} m)`,
      { goals: [[0, 0, 0, width]] },
      goals.filter((goal) => goal.width === width),
    );
  }
  add("Floodlights", { floodlights: [[0, 0, 0]] }, sites("floodlight", data.floodlights));
  add("Basketball hoops", { hoops: [[0, 0, 0]] }, sites("hoop", data.hoops));
  add("Table tennis tables", { tables: [[0, 0, 0]] }, sites("table", data.tables));
  // REQ-018: the school yards. The number of a piece counts through all kinds, as in things.ts.
  const play = (data.play ?? []).map(([x, z, heading, kind], i) => ({
    ...{ x, z, heading, kind },
    post: `play:${i}`,
  }));
  for (const kind of Object.keys(PLAY) as PlayKind[]) {
    place(
      `Play (${kind})`,
      play.filter((site) => site.kind === kind),
      () => {
        const geometry = playGeometry(kind);
        const { count } = geometry.getIndex() as BufferAttribute;
        return { geometry, triangles: count / 3, lenses: [] };
      },
    );
  }

  return {
    lenses,
    triangles,
    meshes: batches.map(({ mesh }) => mesh),
    /** Draws what is in `view`; `reach` is given when the camera has come to another cell. */
    update(view: StreetVisibility, reach?: StreetVisibility) {
      for (const { packing } of batches) packing.update(view, reach);
    },
    /** Moves one post (REQ-041) by `pose` from where it stands; unknown posts are ignored. */
    setPose(post: string, pose: Matrix4) {
      const found = posts.get(post);
      if (!found) return;
      const { batch, instance } = found;
      instance.placed.multiplyMatrices(pose, instance.matrix);
      instance.center.copy(batch.bounds.center).applyMatrix4(instance.placed);
      batch.packing.refresh([instance]);
    },
  };
}
