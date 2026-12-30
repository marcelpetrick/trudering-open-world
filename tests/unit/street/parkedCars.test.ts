// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Color,
  InstancedMesh,
  Matrix4,
  PerspectiveCamera,
  type InterleavedBufferAttribute,
  type Mesh,
} from "three";
import { describe, expect, it } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { OWN_SHAPES, STILL, createFleet, plateOf, type CarHost } from "../../../src/cars/carFleet";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { CAR_SHAPES, PAINTS, type CarShape } from "../../../src/cars/carShapes";
import type { Box } from "../../../src/cars/collision";
import { createBody } from "../../../src/cars/flight";
import type { Wreck } from "../../../src/cars/pileup";
import { FLAT_HEIGHT, type Press } from "../../../src/cars/press";
import { MOST_CARS } from "../../../src/npc/spawn";
import { parkedCarAt } from "../../../src/police/chase";
import { parkedBoxes, variantAt, withParkedCars } from "../../../src/street/parkedCars";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { flatPress, instanceValues } from "../npc/fixtures";
import { fakeCanvas } from "./fakeCanvas";

const data = parseStreetLife({
  parkedCars: [
    [7, 2, 0],
    [600, 0, Math.PI / 2],
  ],
});

/** The meshes of the levels of detail, near first. */
const levelsOf = (life: ReturnType<typeof createStreetLife>) =>
  [0, 1].map((level) => life.group.getObjectByName(`Parked cars ${level}`) as InstancedMesh);
const counts = (life: ReturnType<typeof createStreetLife>) =>
  levelsOf(life).map(({ count }) => count);

it("packs the bodies of the traffic with their paint, each at the level of its distance", () => {
  const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
  const [near, far] = levelsOf(life) as [InstancedMesh, InstancedMesh];
  expect(near).toBeInstanceOf(InstancedMesh);
  // Before the first view all are small, so that loading does not build every near body at once.
  expect(counts(life)).toEqual([0, 2]);
  life.updateView({ x: 7, z: 2 });
  expect(counts(life)).toEqual([1, 0]);
  expect(Array.from(near.instanceMatrix.array.slice(12, 15))).toEqual([7, 3, 2]);
  expect(near.instanceMatrix.array[8]).toBe(1);
  expect(near.geometry.getAttribute("instanceVariant").getX(0)).toBe(0);
  const colour = new Color(PAINTS[0]);
  const paints = near.geometry.getAttribute("instancePaint");
  expect([paints.getX(0), paints.getY(0), paints.getZ(0)]).toEqual(
    [colour.r, colour.g, colour.b].map(Math.fround),
  );
  // Nobody sits in it, and its lamps are off.
  expect(instanceValues(near, "instanceLamps")).toEqual([0, 0, 0, 0]);
  life.updateView({ x: 600, z: 0 });
  expect(counts(life)).toEqual([1, 0]);
  expect([near.visible, far.visible]).toEqual([true, false]);
  expect(near.geometry.getAttribute("instanceVariant").getX(0)).toBe(1);
  expect(Array.from(near.instanceMatrix.array.slice(12, 15))).toEqual([600, 3, 0]);
  life.updateView({ x: 550, z: 0 });
  expect(counts(life)).toEqual([0, 1]);
  expect(Array.from(far.instanceMatrix.array.slice(12, 15))).toEqual([600, 3, 0]);
  // From high above the same place it is far away too.
  const camera = new PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(600, 103, 0);
  camera.lookAt(600, 0, 0.01);
  life.updateView(camera);
  expect(counts(life)).toEqual([0, 1]);
  camera.position.y = 20;
  life.updateView(camera);
  expect(counts(life)).toEqual([1, 0]);
});

it("draws the moving cars in the same meshes, before the parked ones (REQ-077)", () => {
  const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
  const host = life.carHost as CarHost;
  const [near, far] = levelsOf(life) as [InstancedMesh, InstancedMesh];
  expect(host.meshes.map(({ mesh }) => mesh)).toEqual(levelsOf(life));
  life.updateView({ x: 600, z: 0 });
  const fleet = createFleet("Cars", MOST_CARS, host);
  const show = (cars: number, distance: number) => {
    fleet.begin();
    for (let id = 0; id < cars; id++) {
      fleet.put({ id, variant: 5, paint: 0 }, { x: id, y: 0, z: 0, heading: 0 }, STILL, distance);
    }
    fleet.end();
    // The street comes after the traffic in each picture.
    life.updateView({ x: 600, z: 0 });
  };
  const variants = (mesh: InstancedMesh) =>
    Array.from({ length: mesh.count }, (_, slot) =>
      mesh.geometry.getAttribute("instanceVariant").getX(slot),
    );
  show(2, 5);
  expect(variants(near)).toEqual([5, 5, 1]);
  expect(Array.from(near.instanceMatrix.array.slice(44, 47))).toEqual([600, 3, 0]);
  const { data: written } = near.geometry.getAttribute(
    "instanceVariant",
  ) as InterleavedBufferAttribute;
  const { version } = written;
  // The parked cars are written again only when their slots change.
  show(2, 5);
  expect(written.version).toBe(version + 1);
  // All of them fit in front of the parked ones, in every level.
  show(MOST_CARS, 30);
  expect(variants(near)).toEqual([1]);
  expect(variants(far)).toEqual(Array.from({ length: MOST_CARS }, () => 5));
  expect([near.visible, far.visible]).toEqual([true, true]);
  show(0, 0);
  expect(counts(life)).toEqual([1, 0]);
  expect(far.visible).toBe(false);
  // Every site and every moving car has a slot.
  expect(near.instanceMatrix.count).toBe(2 + MOST_CARS);
});

it("draws both levels and a hit car once unseen while the game loads (REQ-073)", () => {
  const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
  life.updateView({ x: 600, z: 0 });
  expect(counts(life)).toEqual([1, 0]);
  const before = life.group.children.length;
  const undo = life.rehearse();
  expect(counts(life)).toEqual([1, 1]);
  expect(life.group.children.slice(before).map(({ name }) => name)).toEqual(["NPC wreck"]);
  undo();
  expect(counts(life)).toEqual([1, 0]);
  expect(life.group.children).toHaveLength(before);
  // The next car of the far level is written into its slot anew.
  life.updateView({ x: 550, z: 0 });
  const far = levelsOf(life)[1] as InstancedMesh;
  expect(Array.from(far.instanceMatrix.array.slice(12, 15))).toEqual([600, 3, 0]);
  // Without parked cars there is nothing to draw.
  const empty = createStreetLife(parseStreetLife({}), { terrain: () => 3 }, fakeCanvas());
  const parts = empty.group.children.length;
  empty.rehearse()();
  expect(empty.group.children).toHaveLength(parts);
});

it("adds a solid aligned with the visible body and preserves existing trunk collisions", () => {
  const grid = createCarCollisionGrid([], [{ x: 7, z: 9, radius: 0.3 }]);
  const combined = withParkedCars(grid, data.parkedCars);
  expect(withParkedCars(grid, [])).toBe(grid);
  const hit = (z: number) => {
    const start = { x: 3, z, heading: Math.PI / 2, speed: 10, steerAngle: 0 };
    return collideCar(combined, start, { ...start, x: 12 }).contact;
  };
  expect(hit(2)?.kind).toBe("building");
  expect(hit(5)).toBeUndefined();
  expect(hit(9)?.kind).toBe("tree");
});

it("each parked car stops a car in the air up to its own height (REQ-077)", () => {
  // The rows of a small car and of a delivery van, 100 m apart.
  const sites = Array.from({ length: 16 }, (_, row): [number, number, number] => [100 * row, 0, 0]);
  const grid = withParkedCars(createCarCollisionGrid([]), sites);
  const stops = (row: number, above: number) => {
    const flight = { y: above, climb: 0, above, top: above, seconds: 0, length: 0 };
    const at = (z: number) => ({ x: 100 * row, z, heading: 0, speed: 20, steerAngle: 0, flight });
    return collideCar(grid, at(-4), at(-2)).contact !== undefined;
  };
  expect([1.48, 1.49].map((above) => stops(5, above))).toEqual([true, false]);
  expect([1.49, 2.25, 2.26].map((above) => stops(15, above))).toEqual([true, true, false]);
  expect(parkedBoxes(sites).map(({ height }) => height)[15]).toBe(2.25);
});

it("finds the parked car of a crash by the box that the grid stands for (REQ-051)", () => {
  const sites = [
    [0, 0, 0],
    [30, 0, 0.7],
    [60, 0, Math.PI / 2],
    [90, 0, -2.1],
  ] as const;
  const boxes = parkedBoxes(sites);
  expect(boxes[0]).toEqual({
    x: 0,
    z: 0,
    heading: Math.PI / 2,
    halfLength: 1.95,
    halfWidth: 0.86,
    height: 1.46,
  });
  const grid = withParkedCars(createCarCollisionGrid([], []), sites);
  sites.forEach(([x, z], index) => {
    for (let k = 0; k < 8; k++) {
      const heading = (k * Math.PI) / 4;
      const from = {
        x: x - 8 * Math.sin(heading),
        z: z - 8 * Math.cos(heading),
        heading,
        speed: 10,
        steerAngle: 0,
      };
      const { contact } = collideCar(grid, from, { ...from, x, z });
      if (!contact) throw new Error("no contact");
      expect(parkedCarAt(boxes, [contact.point[0], contact.point[1]])).toBe(index);
    }
  });
});

describe("parked cars that a hit shoves away (REQ-059)", () => {
  const box = parkedBoxes(data.parkedCars)[0] as Box;
  const [shape] = CAR_SHAPES;
  const car = (press?: Press): Wreck => ({
    ...{ id: 0, variant: 0, paint: PAINTS[0] as number, startX: 0, startZ: 0, unseen: 0, hitAt: 0 },
    body: createBody({ ...box, z: box.z + 5, speed: 0 }, shape, 3),
    ...(press && { press }),
  });

  it("draws the car at its new place instead of the old one, dented and without hazard lights", () => {
    const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
    life.updateView({ x: box.x, z: box.z });
    expect(counts(life)).toEqual([1, 0]);
    const plate = levelsOf(life)[0]?.geometry.getAttribute("instancePlate").getX(0);
    life.showShoved([car()]);
    expect(counts(life)).toEqual([0, 0]);
    const mesh = life.group.getObjectByName("NPC wreck") as Mesh;
    expect(mesh.position.toArray()).toEqual([box.x, 3, box.z + 5]);
    expect(mesh.castShadow).toBe(false);
    // It keeps its number plate, and nobody switches on its lamps.
    expect(plate).toBeCloseTo(plateOf(0), 6);
    expect(mesh.geometry.getAttribute("instancePlate").getX(0)).toBeCloseTo(plateOf(0), 6);
    expect(instanceValues(mesh, "instanceLamps")).toEqual([0, 0, 0, 0]);
    const nose = () => [...mesh.geometry.getAttribute("position").array];
    const smooth = nose();
    life.dentShoved({
      ...{ index: 0, x: box.x + shape.length / 2, y: 3.55, z: box.z + 5 },
      ...{ dent: [-1, 0, 0], speed: 8 },
    });
    // The next picture shows it.
    life.updateView({ x: box.x, z: box.z });
    expect(nose()).not.toEqual(smooth);
    const press = flatPress(0);
    life.showShoved([car(press)]);
    // What a tank presses shows within eight pictures.
    for (let picture = 0; picture < 8; picture++) life.updateView({ x: box.x, z: box.z });
    const height = Math.max(...nose().filter((_, i) => i % 3 === 1));
    expect(height).toBeLessThan(FLAT_HEIGHT + 0.03);
    expect(life.group.getObjectByName("NPC wreck")).toBe(mesh);
    // It stays away from its old place in a new view.
    life.updateView({ x: box.x, z: box.z });
    expect(counts(life)).toEqual([0, 0]);
  });

  it("has no dark ground under it once it lies on its side, and its wheels turn while it rolls (REQ-082)", () => {
    const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
    const moved = car();
    life.showShoved([moved]);
    const mesh = life.group.getObjectByName("NPC wreck") as Mesh;
    const ground = () => {
      const { pieces } = carForm(0, 0);
      const { index, drawRange } = mesh.geometry;
      return Array.from(index?.array.slice(0, drawRange.count) ?? []).some(
        (corner) => pieces[corner] === PIECE.ground,
      );
    };
    const view = () => {
      life.updateView({ x: box.x, z: box.z });
    };
    view();
    expect([ground(), instanceValues(mesh, "instancePose")[0]]).toEqual([true, 0]);
    // It faces +x.
    moved.body.vx = 3;
    view();
    expect(instanceValues(mesh, "instancePose")[0]).toBeGreaterThan(0.1);
    Object.assign(moved.body, { vx: 0, face: "side", resting: true });
    view();
    expect(ground()).toBe(false);
  });

  it("a hard hit takes parts off it as off a car of the traffic (REQ-082)", () => {
    const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
    life.updateView({ x: box.x, z: box.z });
    const moved = car();
    const hit = (kmh: number) =>
      life.dentShoved({
        ...{ index: 0, x: moved.body.x + shape.length / 2, y: 3.55, z: moved.body.z },
        ...{ dent: [-1, 0, 0], speed: kmh / 3.6 },
      });
    // Nothing falls off a car that is not drawn on its own.
    expect(hit(60)).toBeUndefined();
    life.showShoved([moved]);
    const loose = hit(60);
    expect(loose?.parts.map(({ kind }) => kind)).toEqual(["glass", "glass", "bumper"]);
    expect([loose?.body, loose?.paint]).toEqual([moved.body, moved.paint]);
    // The parts are gone, and slow touches take nothing.
    expect(hit(60)?.parts).toEqual([]);
    // A car that was given back to the others is whole again.
    life.showShoved([moved], 8);
    moved.body.x += 1;
    life.showShoved([moved]);
    expect(hit(60)?.parts).toHaveLength(3);
  });

  it("does nothing in a street without parked cars", () => {
    const empty = createStreetLife(parseStreetLife({}), { terrain: () => 3 }, fakeCanvas());
    expect(() => empty.showShoved([])).not.toThrow();
    expect(empty.group.getObjectByName("NPC wreck")).toBeUndefined();
  });
});

describe("at most eight cars have a shape of their own (REQ-082)", () => {
  const sites = Array.from({ length: 12 }, (_, row): [number, number, number] => [20 * row, 0, 0]);
  const street = () => {
    const life = createStreetLife(
      parseStreetLife({ parkedCars: sites }),
      { terrain: () => 3 },
      fakeCanvas(),
    );
    life.updateView({ x: 0, z: 0 });
    return life;
  };
  const boxes = parkedBoxes(sites);
  const wreck = (id: number, press?: Press): Wreck => {
    const box = boxes[id] as Box;
    const shape = CAR_SHAPES[variantAt(id)] as CarShape;
    return {
      ...{ id, variant: variantAt(id), paint: 0, startX: 0, startZ: 0, unseen: 0, hitAt: 0 },
      body: createBody({ ...box, z: 2, speed: 0 }, shape, 3),
      ...(press && { press }),
    };
  };
  /** The places along x of the cars with a mesh of their own, and of the instances with height. */
  const own = (life: ReturnType<typeof street>) =>
    life.group.children
      .filter(({ name }) => name === "NPC wreck")
      .map(({ position }) => position.x)
      .sort((a, b) => a - b);
  const instances = (life: ReturnType<typeof street>) =>
    levelsOf(life)
      .flatMap((cars) =>
        Array.from({ length: cars.count }, (_, i) => {
          const matrix = new Matrix4();
          cars.getMatrixAt(i, matrix);
          const { elements } = matrix;
          return [elements[12], elements[14], elements[5]] as [number, number, number];
        }),
      )
      .sort(([a], [b]) => a - b);

  it("the far ones go back to the others, flat when the tank was on them", () => {
    expect(OWN_SHAPES).toBe(8);
    const life = street();
    const cars = sites.map((_, id) => wreck(id, id % 2 ? flatPress(variantAt(id)) : undefined));
    life.showShoved(cars);
    expect(own(life)).toEqual([0, 20, 40, 60, 80, 100, 120, 140]);
    const flat = Math.fround(0.34);
    const simple = [
      [160, 2, 1],
      [180, 2, flat],
      [200, 2, 1],
      [220, 2, flat],
    ];
    expect(instances(life)).toEqual(simple);
    // They stay so in a new view, and nothing is made anew while nothing changes.
    const before = life.group.children.slice();
    life.updateView({ x: 220, z: 0 });
    life.showShoved(cars);
    expect(instances(life)).toEqual(simple);
    expect(life.group.children).toEqual(before);
  });

  it("the traffic counts too, and the farthest car gives up its shape", () => {
    const life = street();
    const cars = [0, 1, 2, 3].map((id) => wreck(id));
    life.showShoved(cars, 5);
    expect(own(life)).toEqual([0, 20, 40]);
    // Two more cars of the traffic were hit, and the player is at the other end now.
    life.updateView({ x: 40, z: 0 }, 7);
    expect(own(life)).toEqual([40]);
    life.updateView({ x: 40, z: 0 }, 9);
    expect(own(life)).toEqual([]);
    expect(instances(life).filter(([, z]) => z === 2)).toHaveLength(4);
  });

  it("REQ-104 with two views the cars near either of them keep their shape", () => {
    const life = street();
    const eyes = [0, 220].map((x) => {
      const eye = new PerspectiveCamera();
      eye.position.set(x, 2, 0);
      return eye;
    });
    const cars = sites.map((_, id) => wreck(id));
    const picture = (others: number) => {
      for (const eye of eyes) life.updateView(eye, others, eyes);
    };
    picture(4);
    life.showShoved(cars, 4);
    expect(own(life)).toEqual([0, 20, 200, 220]);
    picture(6);
    expect(own(life)).toEqual([0, 220]);
  });

  it("REQ-104 a car keeps its form in a view, whatever the other view shows of it", () => {
    const life = street();
    const eyes = [0, 220].map((x) => new PerspectiveCamera().translateX(x));
    const [red, blue] = eyes as [PerspectiveCamera, PerspectiveCamera];
    // The first car: near from 18 m on when red comes, and far from 20 m on when red goes.
    const at = (metres: number) => {
      red.position.x = -metres;
      red.rotation.y = -Math.PI / 2;
      for (const eye of eyes) life.updateView(eye, 0, eyes);
      life.updateView(red, 0, eyes);
      const near = levelsOf(life)[0]?.count;
      life.updateView(blue, 0, eyes);
      return near;
    };
    expect([25, 19, 17, 19, 21, 19].map(at)).toEqual([0, 0, 1, 1, 0, 0]);
  });

  it("REQ-104 a wheel turns once for each picture, however many views it has", () => {
    const turnOf = (count: number) => {
      const life = street();
      const eyes = Array.from({ length: count }, () => new PerspectiveCamera());
      const rolling = wreck(0);
      rolling.body.vx = 3;
      life.showShoved([rolling]);
      for (const eye of eyes) life.updateView(eye, 0, eyes);
      const mesh = life.group.getObjectByName("NPC wreck") as Mesh;
      return instanceValues(mesh, "instancePose")[0];
    };
    expect(turnOf(1)).toBeGreaterThan(0.1);
    expect(turnOf(2)).toBe(turnOf(1));
  });

  it("a simple car that is hit or pressed again gets a shape again, and a towed one goes", () => {
    const life = street();
    const cars = [0, 1].map((id) => wreck(id));
    life.showShoved(cars, 8);
    expect(own(life)).toEqual([]);
    const at = () => instances(life).filter(([, z]) => z === 2);
    expect(at()).toHaveLength(2);
    const [first, second] = cars as [Wreck, Wreck];
    first.body.x += 1;
    life.showShoved(cars);
    expect(own(life)).toEqual([1]);
    expect(at()).toEqual([[20, 2, 1]]);
    second.press = flatPress(second.variant);
    life.showShoved(cars);
    expect(own(life)).toEqual([1, 20]);
    expect(at()).toEqual([]);
    life.showShoved(cars, 8);
    expect(at()).toHaveLength(2);
    life.showShoved([], 8);
    expect(at()).toEqual([]);
    expect(own(life)).toEqual([]);
  });
});
