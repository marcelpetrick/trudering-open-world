// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the shadows of cars, people, fences and hedges in the light of the sun, on high.
import {
  BoxGeometry,
  Matrix4,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Layers,
  MeshDepthMaterial,
  Object3D,
  Vector3,
  type Mesh,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createFleet, freeMesh } from "../../../src/cars/carFleet";
import { ALL_SHAPES, BUS, CAR_SHAPES, type CarShape } from "../../../src/cars/carShapes";
import { createBody } from "../../../src/cars/flight";
import { newPress } from "../../../src/cars/press";
import { createWrecks } from "../../../src/cars/wrecks";
import { EXTRAS } from "../../../src/look/extras";
import { createSunCasters } from "../../../src/look/sunCasters";
import { createPoliceModel } from "../../../src/police/model";
import { createSun, MOVER_SHADOW_LAYER, NEAR_SHADOW_LAYER } from "../../../src/shadows";
import type { BarrierPiece } from "../../../src/street/barriers";
import { instanceParkedCars } from "../../../src/street/parkedCars";
import { createShovedCars } from "../../../src/street/shovedCars";
import { takeAway } from "../../../src/takeAway";

const onLayer = (layer: number) => {
  const layers = new Layers();
  layers.set(layer);
  return layers;
};
/** A mesh of cars as src/cars/carFleet.ts has it. */
function carsOf(count: number, most = 4) {
  const geometry = new BoxGeometry();
  geometry.setAttribute("instanceVariant", new InstancedBufferAttribute(new Float32Array(most), 1));
  const mesh = new InstancedMesh(geometry, undefined, most);
  mesh.count = count;
  return mesh;
}
function peopleOf(count: number) {
  const geometry = new BoxGeometry();
  geometry.setAttribute("instanceWalk", new InstancedBufferAttribute(new Float32Array(16), 4));
  const mesh = new InstancedMesh(geometry, undefined, 4);
  mesh.name = "NPC people";
  mesh.count = count;
  mesh.customDepthMaterial = new MeshDepthMaterial();
  return mesh;
}
const FENCE: BarrierPiece = {
  ...{ kind: "fence", a: [0, 0], b: [10, 0], length: 10, height: 1.2, seed: 0.5, line: 0 },
  ...{ halfWidth: 0.025, look: "pickets" },
};
const piece = (change: Partial<BarrierPiece>): BarrierPiece => ({ ...FENCE, ...change });
const make = (barriers: readonly BarrierPiece[] = [], on: Partial<typeof EXTRAS> = {}) =>
  createSunCasters(barriers, (x) => x / 10, { ...EXTRAS, ...on });
const shown = (group: Group) =>
  group.children.filter((child): child is InstancedMesh => child.visible);

describe("REQ-079 what moves casts a shadow", () => {
  it("draws the cars of a mesh with its own places, only into the map of what moves", () => {
    const { group, begin, cast } = make();
    const cars = carsOf(3);
    begin(0, 0);
    cast(cars);
    const [shadow] = shown(group) as [InstancedMesh];
    expect(shadow.count).toBe(3);
    // The same buffers: nothing is copied or uploaded twice.
    expect(shadow.instanceMatrix).toBe(cars.instanceMatrix);
    expect(shadow.geometry.getAttribute("instanceVariant")).toBe(
      cars.geometry.getAttribute("instanceVariant"),
    );
    expect(shadow.layers.mask).toBe(onLayer(MOVER_SHADOW_LAYER).mask);
    expect([shadow.castShadow, shadow.frustumCulled]).toEqual([true, false]);
  });

  it("follows the number of cars, makes one shadow for each mesh and hides one that is gone", () => {
    const { group, begin, cast } = make();
    const [near, far] = [carsOf(1), carsOf(2)];
    begin(0, 0);
    cast(near);
    cast(far);
    near.count = 4;
    begin(0, 0);
    cast(near);
    expect(shown(group).map(({ count }) => count)).toEqual([4]);
    // Nobody in the mesh: no draw call.
    near.count = 0;
    begin(0, 0);
    cast(near);
    expect(shown(group)).toEqual([]);
  });

  it("draws the people with their own form and depth shader, so their legs move in it", () => {
    const { group, begin, cast } = make();
    const people = peopleOf(2);
    begin(0, 0);
    cast(people);
    const [shadow] = shown(group) as [InstancedMesh];
    expect(shadow.geometry.getAttribute("position")).toBe(people.geometry.getAttribute("position"));
    expect(shadow.geometry.getIndex()).toBe(people.geometry.getIndex());
    expect(shadow.customDepthMaterial).toBe(people.customDepthMaterial);
    expect(shadow.layers.mask).toBe(onLayer(MOVER_SHADOW_LAYER).mask);
  });

  it("draws only the people within 60 m, each with their own step, and uploads no more", () => {
    const { group, begin, cast } = make();
    const people = peopleOf(3);
    const steps = people.geometry.getAttribute("instanceWalk");
    [100, 59, 61].forEach((x, i) => {
      people.setMatrixAt(i, new Matrix4().makeTranslation(x, 1, 0));
      steps.setX(i, 10 + i);
    });
    begin(0, 0);
    cast(people);
    const [shadow] = shown(group) as [InstancedMesh];
    const [places, walks] = [shadow.instanceMatrix, shadow.geometry.getAttribute("instanceWalk")];
    expect(shadow.count).toBe(1);
    expect([...places.array.slice(12, 15)]).toEqual([59, 1, 0]);
    expect(walks.getX(0)).toBe(11);
    expect(places.updateRanges).toEqual([{ start: 0, count: 16 }]);
    // The people themselves stay as they are.
    expect(people.instanceMatrix.array[12]).toBe(100);
    begin(-100, 0);
    cast(people);
    expect(shown(group)).toEqual([]);
    begin(200, 0);
    cast(people);
    expect(shown(group)).toEqual([]);
    begin(160, 0);
    cast(people);
    expect(shadow.count).toBe(1);
    expect(walks.getX(0)).toBe(10);
  });

  it("is once in the shadow map with nobody in it, so its shader is there before it is needed", () => {
    const { group, begin, cast } = make();
    for (const empty of [peopleOf(0), carsOf(0)]) {
      begin(0, 0);
      cast(empty);
      expect(shown(group).map(({ count }) => count)).toEqual([0]);
      begin(0, 0);
      cast(empty);
      expect(shown(group)).toEqual([]);
    }
  });

  it("casts nothing for other things, or when it is switched off", () => {
    const other = make();
    other.begin(0, 0);
    other.cast(new InstancedMesh(new BoxGeometry(), undefined, 1));
    const noSteps = peopleOf(1);
    noSteps.geometry.deleteAttribute("instanceWalk");
    other.cast(noSteps);
    const off = make([], { crowdShadows: false });
    off.begin(0, 0);
    off.cast(carsOf(1));
    const hidden = make();
    const cars = carsOf(1);
    cars.visible = false;
    hidden.begin(0, 0);
    hidden.cast(cars);
    for (const { group } of [other, off, hidden]) expect(shown(group)).toEqual([]);
  });

  it("has a closed form that knows the size of each type of car", () => {
    const { group, begin, cast } = make();
    begin(0, 0);
    cast(carsOf(1));
    const [{ geometry, material }] = shown(group) as [InstancedMesh];
    const index = geometry.getIndex();
    if (!index) throw new Error("no index");
    expect(index.count / 3).toBeLessThanOrEqual(44);
    // Each edge is run once in both directions: the form has no hole and one outside.
    const edges = new Map<string, number>();
    for (let at = 0; at < index.count; at += 3) {
      const corners = [0, 1, 2].map((k) => index.getX(at + k));
      corners.forEach((from, k) => {
        const to = corners[(k + 1) % 3] as number;
        edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
      });
    }
    for (const [edge, times] of edges) {
      expect(times).toBe(1);
      expect(edges.has(edge.split(">").reverse().join(">")), edge).toBe(true);
    }
    // The bonnet falls to the nose as the real one does, or it would put its own nose in the shade.
    // The cabin begins below it, so no light comes through between the two.
    const { vertexShader } = material as unknown as { vertexShader: string };
    expect(vertexShader).toContain("place.y = hull.z * ( 0.89 - 0.11 * position.z )");
    expect(vertexShader).toContain("place.y = hull.z * 0.75");
    const { uniforms } = material as unknown as {
      uniforms: Record<string, { value: { toArray(): number[] }[] }>;
    };
    expect(uniforms.carHull?.value).toHaveLength(ALL_SHAPES.length);
    expect(uniforms.carCabin?.value).toHaveLength(ALL_SHAPES.length);
    // REQ-103: the school bus is a long box of windows.
    expect(uniforms.carHull?.value[BUS]?.toArray()).toEqual([1.22, 4.97, 1.2, 2.97]);
    const [van] = [CAR_SHAPES[3]];
    expect(uniforms.carHull?.value[3]?.toArray()).toEqual([
      ...[1.9 / 2 - 0.03, 4.9 / 2 - 0.03, van?.belt, (van?.height ?? 0) - 0.03],
    ]);
    expect(uniforms.carCabin?.value[3]?.toArray()).toEqual([-2.4, 1.3, -2.4, 0.85]);
  });
});

const meshesOf = (things: readonly Object3D[]) =>
  things.filter((thing): thing is InstancedMesh => thing instanceof InstancedMesh);
/** Where every shadow of what moves lies as the renderer sees it, and its share of the height. */
function placesOf(group: Group) {
  group.updateMatrixWorld();
  return shown(group).flatMap((mesh) =>
    Array.from({ length: mesh.count }, (_, slot) => {
      const matrix = new Matrix4();
      mesh.getMatrixAt(slot, matrix);
      matrix.premultiply(mesh.matrixWorld);
      const at = new Vector3().setFromMatrixPosition(matrix).toArray();
      return at.map((metres) => Math.round(metres * 1000) / 1000);
    }),
  );
}
const wreckAt = (id: number, x: number, z: number, variant = 0, y = 0) => ({
  ...{ id, variant, paint: 0xff0000, startX: x, startZ: z, unseen: 0, hitAt: 0 },
  body: createBody({ x, z, heading: 1, speed: 0 }, CAR_SHAPES[variant] as CarShape, y),
});
/** The wrecks of the traffic as src/npc/index.ts has them, below a group that has moved. */
function traffic() {
  const parent = new Group();
  parent.position.set(1000, 0, 0);
  return { parent, wrecks: createWrecks(parent, new Object3D()) };
}

describe("REQ-079 a car that was hit keeps one shadow, where it is", () => {
  const castAll = (casters: ReturnType<typeof make>, things: readonly Object3D[]) => {
    casters.begin(0, 0);
    meshesOf(things).forEach(casters.cast);
    return placesOf(casters.group);
  };

  it("a thrown car of the traffic, in the picture of its move", () => {
    const { parent, wrecks } = traffic();
    const casters = make();
    wrecks.sync([wreckAt(1, 100, -40)]);
    expect(castAll(casters, parent.children)).toEqual([[1100, 0, -40]]);
    // It flies on, and nothing has worked out its place in the scene yet.
    wrecks.sync([wreckAt(1, 104, -41, 0, 2.5), wreckAt(2, 7, 8, 3)]);
    expect(castAll(casters, parent.children)).toEqual([
      [1104, 2.5, -41],
      [1007, 0, 8],
    ]);
    const [shadow] = shown(casters.group) as [InstancedMesh];
    const types = shadow.geometry.getAttribute("instanceVariant");
    expect([types.getX(0), types.getX(1)]).toEqual([0, 3]);
    expect(shadow.layers.mask).toBe(onLayer(MOVER_SHADOW_LAYER).mask);
    // The next picture has none of them.
    expect(castAll(casters, [])).toEqual([]);
  });

  it("turns over with the car", () => {
    const { parent, wrecks } = traffic();
    const casters = make();
    const wreck = wreckAt(1, 0, 0);
    // On its roof: the wheels are up.
    Object.assign(wreck.body, { qx: 0, qy: 0, qz: 1, qw: 0 });
    wrecks.sync([wreck]);
    castAll(casters, parent.children);
    const [shadow] = shown(casters.group) as [InstancedMesh];
    const matrix = new Matrix4();
    shadow.getMatrixAt(0, matrix);
    const roof = new Vector3(0, 1.46, 0).applyMatrix4(matrix.premultiply(shadow.matrixWorld));
    expect(roof.y).toBeCloseTo(0, 4);
  });

  it("a police car with a dent, beside the whole ones", () => {
    const police = createPoliceModel();
    const eye = { x: 100, y: 2, z: -45 };
    const poses = [100, 110].map((x) => ({ x, y: 0, z: -40, heading: 0, speed: 0 }));
    police.update(poses, [eye], () => false, 0);
    police.dent(0, { x: 100, y: 0.6, z: -38, dent: [0, 0, -1], speed: 10 });
    police.update(poses, [eye], () => false, 0.1);
    const places = castAll(make(), police.group.children);
    expect(places.toSorted(([a = 0], [b = 0]) => a - b)).toEqual([
      [100, 0, -40],
      [110, 0, -40],
    ]);
  });

  it("a parked car that was shoved", () => {
    const street = new Group();
    const parked = instanceParkedCars(
      [
        [80, 0, 0],
        [90, 0, 0],
      ],
      () => 0,
    );
    if (!parked) throw new Error("no parked cars");
    street.add(parked.mesh);
    const shoved = createShovedCars(street, parked);
    const casters = make();
    const all = () => [...parked.host.meshes.map(({ mesh }) => mesh), ...street.children];
    const before = castAll(casters, all()).map(([x]) => x);
    expect(before.toSorted()).toEqual([80, 90]);
    shoved.show([wreckAt(0, 83, 2)], [{ x: 80, z: 0 }], 0);
    const after = castAll(casters, all()).map(([x]) => x);
    expect(after.toSorted()).toEqual([83, 90]);
  });

  it("is as low as a car that a tank has pressed flat", () => {
    const { parent, wrecks } = traffic();
    const casters = make();
    const height = () => {
      castAll(casters, parent.children);
      const matrix = new Matrix4();
      (shown(casters.group)[0] as InstancedMesh).getMatrixAt(0, matrix);
      return new Vector3().setFromMatrixScale(matrix);
    };
    const press = newPress(0);
    const wreck = { ...wreckAt(1, 0, 0), press };
    wrecks.sync([wreck]);
    expect(height().y).toBeCloseTo(1, 2);
    press.low.fill(0.3);
    press.version += 1;
    // The mesh of a pressed car follows after eight pictures at most.
    for (let picture = 0; picture < 9; picture++) wrecks.refresh();
    const { x, y, z } = height();
    expect([x, z]).toEqual([expect.closeTo(1, 6), expect.closeTo(1, 6)]);
    expect(y).toBeGreaterThan(0.1);
    expect(y).toBeLessThan(0.4);
  });

  it("has none from here when the mesh casts its own, as the car that the player drives", () => {
    const own = carsOf(1, 1);
    own.castShadow = true;
    expect(castAll(make(), [own])).toEqual([]);
  });

  it("holds twice as many as there can be, and drops the rest", () => {
    const many = Array.from({ length: 20 }, () => carsOf(1, 1));
    expect(castAll(make(), many)).toHaveLength(16);
  });
});

describe("REQ-080 a stand-in goes with its owner", () => {
  /** Counts what is freed of a mesh: its own buffers and its form. */
  const watch = (mesh: InstancedMesh) => {
    const freed = vi.fn<(what: string) => void>();
    mesh.addEventListener("dispose", () => freed("places"));
    mesh.geometry.addEventListener("dispose", () => freed("form"));
    return freed;
  };

  it("keeps nothing of 100 wrecks that have gone", () => {
    const { parent, wrecks } = traffic();
    const casters = make();
    const before = casters.group.children.length;
    for (let id = 0; id < 100; id++) {
      wrecks.sync([wreckAt(id, id, 0)]);
      casters.begin(0, 0);
      meshesOf(parent.children).forEach(casters.cast);
      expect(placesOf(casters.group)).toEqual([[1000 + id, 0, 0]]);
    }
    wrecks.sync([]);
    casters.begin(0, 0);
    expect(casters.group.children).toHaveLength(before);
    expect(placesOf(casters.group)).toEqual([]);
  });

  it.each([
    // The people of a layer that starts again after an error (src/npc/index.ts).
    ["people", () => peopleOf(2), freeMesh],
    ["cars", () => createFleet("Cars", 4).meshes[0] as InstancedMesh, freeMesh],
    [
      "a whole group",
      () => peopleOf(1),
      (mesh: InstancedMesh) => {
        takeAway(new Group().add(mesh));
      },
    ],
  ] as const)(
    "%s that are freed take theirs along, and new ones get a new one",
    (_, build, free) => {
      const casters = make();
      const before = casters.group.children.length;
      const cast = (herd: InstancedMesh) => {
        herd.visible = true;
        casters.begin(0, 0);
        casters.cast(herd);
        return shown(casters.group)[0] as InstancedMesh;
      };
      const [old, other] = [build(), build()];
      const stays = watch(cast(other));
      const freed = watch(cast(old));
      free(old as Parameters<typeof freeMesh>[0] & InstancedMesh);
      expect(freed.mock.calls.flat().toSorted()).toEqual(["form", "places"]);
      expect(stays).not.toHaveBeenCalled();
      expect(casters.group.children).toHaveLength(before + 1);
      for (let restart = 0; restart < 20; restart++) {
        const next = build();
        cast(next);
        free(next as Parameters<typeof freeMesh>[0] & InstancedMesh);
      }
      expect(casters.group.children).toHaveLength(before + 1);
    },
  );

  it("shares no buffer with the shadows of other cars, whose buffers three.js would free", () => {
    const casters = make();
    casters.begin(0, 0);
    for (const cars of [carsOf(1), carsOf(1)]) casters.cast(cars);
    const [one, two] = shown(casters.group) as [InstancedMesh, InstancedMesh];
    expect(one.geometry.getAttribute("position")).not.toBe(two.geometry.getAttribute("position"));
    expect(one.geometry.getIndex()).not.toBe(two.geometry.getIndex());
  });
});

describe("REQ-079 fences and hedges cast a shadow", () => {
  /** The stretches in the slots: ends, ground at both, height, kind and start along the piece. */
  const slots = ({ group }: ReturnType<typeof make>) => {
    const mesh = group.children.find(({ name }) => name === "barrier shadows") as Mesh;
    const { geometry } = mesh;
    const count = (geometry as unknown as { instanceCount: number }).instanceCount;
    const read = (name: string, slot: number) => {
      const made = geometry.getAttribute(name);
      return Array.from(
        { length: made.itemSize },
        (_, at) => Math.round(made.getComponent(slot, at) * 1000) / 1000,
      );
    };
    return Array.from({ length: count }, (_, slot) => ({
      ends: read("ends", slot),
      form: read("form", slot),
      from: read("from", slot)[0],
    }));
  };

  it("stand on the ground, each with the number of its kind, only in the near map", () => {
    const casters = make([
      piece({ kind: "hedge", look: undefined, height: 1.8 }),
      piece({ look: "boards" }),
      FENCE,
      piece({ look: "bars" }),
      piece({ look: "mesh" }),
    ]);
    casters.begin(0, 0);
    expect(slots(casters).map(({ form }) => form)).toEqual([
      [0, 1, 1.8, 0],
      [0, 1, 1.2, 1],
      [0, 1, 1.2, 2],
      [0, 1, 1.2, 2],
      [0, 1, 1.2, 3],
    ]);
    expect(slots(casters)[0]).toMatchObject({ ends: [0, 0, 10, 0], from: 0 });
    const [mesh] = shown(casters.group) as [InstancedMesh];
    expect(mesh.layers.mask).toBe(onLayer(NEAR_SHADOW_LAYER).mask);
    expect(mesh.castShadow).toBe(true);
  });

  it("are those near the camera, by their nearest point, and chosen again after 8 m", () => {
    const long = piece({ a: [0, 0], b: [240, 0], length: 240 });
    const casters = make([long, piece({ a: [0, 100], b: [10, 100] })]);
    casters.begin(200, 0);
    expect(slots(casters)).toHaveLength(1);
    casters.begin(200, 7);
    casters.begin(200, 90);
    // 90 m from the long one, 190 m from the short one.
    expect(slots(casters)).toHaveLength(0);
    casters.begin(5, 84);
    expect(slots(casters)).toHaveLength(2);
    // Within 8 m of the last choice nothing changes.
    casters.begin(5, 91);
    expect(slots(casters)).toHaveLength(2);
  });

  it("are chosen only for a picture that draws the near map (REQ-073)", () => {
    const casters = make([FENCE, piece({ a: [0, 300], b: [10, 300] })]);
    casters.begin(0, 0, false);
    expect(slots(casters)).toEqual([]);
    casters.begin(0, 0, true);
    expect(slots(casters)).toHaveLength(1);
    casters.begin(0, 300, false);
    expect(slots(casters)[0]?.ends).toEqual([0, 0, 10, 0]);
    // A car has broken one, and the map comes some pictures later.
    casters.open(0, [[0, 2]]);
    casters.begin(0, 0, false);
    expect(slots(casters)[0]?.ends).toEqual([0, 0, 10, 0]);
    casters.begin(0, 0, true);
    expect(slots(casters)[0]?.ends).toEqual([0, 0, 2, 0]);
  });

  it("are those of the view whose map is drawn, also after a lost graphics context", () => {
    const casters = make([FENCE, piece({ a: [0, 300], b: [10, 300] })]);
    const sun = createSun();
    sun.split();
    const places = [0, 300];
    /** One picture of both views: the fences in the buffer when each of them draws its near map. */
    const picture = () =>
      places.map((z, view) => {
        sun.use(view);
        const due = sun.pending();
        casters.begin(0, z, due);
        // three.js draws the maps that are due and takes the marks away.
        for (const { shadow } of [sun.sun, sun.far]) shadow.needsUpdate = false;
        return due ? slots(casters).map(({ ends }) => ends[1]) : undefined;
      });
    const follow = () => {
      places.forEach((z, view) => {
        sun.use(view);
        sun.follow(0, 0, z);
      });
    };
    follow();
    expect(picture()).toEqual([[0], [300]]);
    // The far maps come one picture later; then all of them wait for the next way.
    follow();
    picture();
    follow();
    expect(picture()).toEqual([undefined, undefined]);
    sun.refresh();
    expect(picture()).toEqual([[0], [300]]);
  });

  it("open where a car broke through", () => {
    const casters = make([FENCE, piece({ a: [0, 3], b: [10, 3] })]);
    casters.begin(0, 0);
    casters.open(0, [
      [0, 2],
      [5, 10],
    ]);
    casters.begin(0, 0);
    expect(slots(casters).slice(0, 2)).toEqual([
      { ends: [0, 0, 2, 0], form: [0, 0.2, 1.2, 2], from: 0 },
      { ends: [5, 0, 10, 0], form: [0.5, 1, 1.2, 2], from: 5 },
    ]);
    casters.open(1, []);
    casters.begin(0, 0);
    expect(slots(casters)).toHaveLength(2);
  });

  it("cast nothing when it is switched off, or without a piece", () => {
    for (const casters of [make([FENCE], { barrierShadows: false }), make()]) {
      casters.begin(0, 0);
      casters.open(0, []);
      expect(shown(casters.group)).toEqual([]);
    }
  });

  it("leave out a piece without a length, as two equal points in the data make it", () => {
    const casters = make([piece({ b: [0, 0], length: 0 }), FENCE]);
    casters.begin(0, 0);
    expect(slots(casters)).toEqual([{ ends: [0, 0, 10, 0], form: [0, 1, 1.2, 2], from: 0 }]);
  });

  it("drop what does not fit into the slots", () => {
    const many = Array.from({ length: 700 }, () => FENCE);
    const casters = make(many);
    casters.begin(0, 0);
    expect(slots(casters)).toHaveLength(600);
  });
});
