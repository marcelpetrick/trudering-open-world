// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the red car in few draw calls, and with the same triangles as its parts.
import {
  BackSide,
  Box3,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  SkinnedMesh,
  Vector3,
  type BufferAttribute,
  type Object3D,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  CLEAN_WEAR,
  FULL_HEALTH,
  PANEL_NAMES,
  type DamageState,
  type PanelName,
  type WearState,
} from "../../../src/car/damage";
import { buildHatchback } from "../../../src/car/startVehicles";
import type { Separation } from "../../../src/car/surfaceDamage";
import { allSteps, type VehicleModel } from "../../../src/car/vehicleModel";
import { markMovers, MOVER_LAYER } from "../../../src/shadows";
import { drawnMeshes, trianglesOf, unmatched } from "./drawn";

// Each test compares some 13,000 triangles; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 30_000 });

const MOVERS = 1 << MOVER_LAYER;
const flat = () => 0;
const slope = (x: number, z: number) => 0.1 * z + 0.05 * x;
const still = { x: 3, z: -4, heading: 0.7, speed: 0, steerAngle: 0 };
const worn = (wear: Partial<WearState>): DamageState => ({
  ...FULL_HEALTH,
  wear: { ...CLEAN_WEAR, ...wear },
});

/** The car as the game has it: on the layer of what moves, placed, and shown once. */
function shownCar(damage: DamageState = FULL_HEALTH) {
  const car = allSteps(buildHatchback());
  markMovers(car.root);
  car.place(still, flat, 0);
  car.showDamage(damage, 0);
  car.root.updateMatrixWorld(true);
  return car;
}
const isJoined = (mesh: Mesh) => mesh.name.startsWith("joined ");
const joined = ({ root }: VehicleModel, name: string) =>
  root.getObjectByName(`joined ${name}`) as Mesh;
const calls = ({ root }: VehicleModel) => drawnMeshes(root).length;

/** What the car draws has each triangle of its visible parts once, and no other. */
function expectAllParts({ root }: VehicleModel) {
  root.updateMatrixWorld(true);
  const parts: Mesh[] = [];
  root.traverseVisible((part) => {
    if (part instanceof Mesh && !isJoined(part as Mesh)) parts.push(part as Mesh);
  });
  // The wide glass has all orders of its panes in the index; the draw range is one of them.
  const camera = new PerspectiveCamera();
  camera.position.set(9, 4, 9);
  camera.updateMatrixWorld();
  look(root, camera);
  const [drawn, wanted] = [trianglesOf(drawnMeshes(root)), trianglesOf(parts)];
  expect(wanted.length).toBeGreaterThan(9000);
  expect([drawn.length, unmatched(drawn, wanted)]).toEqual([wanted.length, 0]);
}
function look(root: Object3D, camera: PerspectiveCamera) {
  const glass = root.getObjectByName("joined glass") as Mesh;
  const [renderer, scene, group] = [undefined, undefined, undefined] as never[];
  glass.onBeforeRender(
    renderer as never,
    scene as never,
    camera,
    glass.geometry,
    glass.material as MeshStandardMaterial,
    group as never,
  );
}

describe("REQ-073 the draw calls of the red car", () => {
  it("draws the whole car with its driver in 11 calls, and without the driver too", () => {
    const car = shownCar();
    expect(drawnMeshes(car.root).map(({ name }) => name)).toEqual([
      "steering wheel",
      "number plate",
      "taillight",
      ...["joined paint", "joined glass", "joined cabin", "joined chrome", "joined trim"],
      ...["joined headlights", "joined tires", "joined rims"],
    ]);
    car.seat(false);
    expect(calls(car)).toBe(11);
  });

  it("draws each part itself until the game shows the car: the traffic is made of the parts", () => {
    const car = allSteps(buildHatchback());
    car.paint(0x2f7d46);
    car.place(still, flat, 0);
    const meshes = drawnMeshes(car.root);
    expect(meshes).toHaveLength(55);
    expect(meshes.filter(isJoined)).toEqual([]);
  });

  it("casts the shadow of the body without its panels, of the tyres and of the steering wheel", () => {
    const car = shownCar();
    const casters = drawnMeshes(car.root).filter(({ castShadow }) => castShadow);
    expect(casters.map(({ name }) => name)).toEqual([
      ...["steering wheel", "joined paint", "joined tires"],
    ]);
    const paint = joined(car, "paint");
    const { count } = (car.root.getObjectByName("paint") as Mesh).geometry.getAttribute("position");
    const { drawRange } = paint.geometry;
    const pass = [] as unknown as Parameters<Mesh["onBeforeShadow"]>;
    paint.onBeforeShadow(...pass);
    expect(drawRange).toEqual({ start: 0, count });
    paint.onAfterShadow(...pass);
    expect(drawRange).toEqual({ start: 0, count: Infinity });
  });

  it("has a plain caster with one side: its shader is that of the ramps, which come later", () => {
    const casters = drawnMeshes(shownCar().root).filter(({ castShadow }) => castShadow);
    const plain = casters.filter((mesh) => {
      const { shadowSide } = mesh.material as MeshStandardMaterial;
      return !(mesh instanceof SkinnedMesh) && shadowSide === BackSide;
    });
    expect(plain.map(({ name }) => name)).toEqual(["steering wheel"]);
    expect(plain[0]?.geometry.hasAttribute("normal")).toBe(true);
    // Its own material: else the body with two sides would take this shader, and the buggy comes late.
    expect(plain[0]?.customDepthMaterial).toBeInstanceOf(MeshDepthMaterial);
  });

  it("frees the places of its wheels with the geometries of the car", () => {
    const { root } = shownCar();
    const gone = vi.fn();
    const wheels = drawnMeshes(root).filter(
      (mesh): mesh is SkinnedMesh => mesh instanceof SkinnedMesh,
    );
    // One for the tyres and the rims.
    expect(new Set(wheels.map(({ skeleton }) => skeleton)).size).toBe(1);
    for (const { skeleton } of wheels) vi.spyOn(skeleton, "dispose").mockImplementation(gone);
    for (const { geometry } of wheels) geometry.dispose();
    expect(gone).toHaveBeenCalledTimes(2);
  });
});

describe("REQ-073 the joined red car looks like its parts", () => {
  it("as new, at rest and while it steers and rolls over a slope", () => {
    const car = shownCar();
    expectAllParts(car);
    for (let i = 0; i < 3; i++) car.place({ ...still, speed: 7, steerAngle: 0.4 }, slope, 1 / 60);
    expectAllParts(car);
  });

  it("without the driver, at once", () => {
    const car = shownCar();
    const corners = () => trianglesOf([joined(car, "cabin")]).length;
    const whole = corners();
    car.seat(false);
    expect(corners()).toBe(whole - 8172 / 3);
    expectAllParts(car);
    car.seat(true);
    expect(corners()).toBe(whole);
  });

  it("in another paint, also on the window pillars, and burnt", () => {
    const car = shownCar();
    car.paint(0x1f4fa3);
    expectAllParts(car);
    car.burn();
    expectAllParts(car);
    car.repair();
    expectAllParts(car);
  });

  it("with dents that no panel comes loose from: no draw call more", () => {
    const car = shownCar();
    const paint = () => trianglesOf([joined(car, "paint")]);
    const before = paint();
    car.dent(still, { point: [3, -2], normal: [0, -1], impactSpeed: 6 });
    expect(unmatched(paint(), before)).toBeGreaterThan(100);
    car.showDamage(worn({ panels: { bonnet: { dent: 0.13, hinge: 0 } } }), 0);
    expect(calls(car)).toBe(11);
    expectAllParts(car);
    car.restore(0.5);
    expectAllParts(car);
    car.restore(1);
    expect(unmatched(paint(), before)).toBe(0);
  });

  it("with every panel just short of coming loose: none moves, and no draw call more", () => {
    const short = { dent: 0.6, hinge: 0.49 };
    const car = shownCar(worn({ panels: Object.fromEntries(PANEL_NAMES.map((n) => [n, short])) }));
    car.place({ ...still, speed: 12, steerAngle: 0.2 }, slope, 1 / 60);
    expect(calls(car)).toBe(11);
    expectAllParts(car);
  });

  it("with every panel loose: each draws itself", () => {
    const loose = { dent: 0.3, hinge: 0.5 };
    const car = shownCar(worn({ panels: Object.fromEntries(PANEL_NAMES.map((n) => [n, loose])) }));
    expect(calls(car)).toBeGreaterThan(11 + PANEL_NAMES.length);
    expectAllParts(car);
  });

  it("with bent and dangling wheels", () => {
    const car = shownCar(worn({ wheels: { frontLeft: 1, rearRight: 2 } }));
    car.place({ ...still, speed: 9 }, flat, 1 / 60);
    car.showDamage(worn({ wheels: { frontLeft: 1, rearRight: 2 } }), 1 / 60);
    expect(calls(car)).toBe(11);
    expectAllParts(car);
  });

  it("with a loose door: only what is on it draws itself, and it goes back after the repair", () => {
    const loose = worn({ panels: { frontLeft: { dent: 0.3, hinge: 0.68 } } });
    const car = shownCar(loose);
    const alone = drawnMeshes(car.root.getObjectByName("frontLeft") as Object3D);
    expect(alone.map(({ name }) => name)).toEqual([
      "frontLeft",
      "door lining",
      "frontLeft",
      "chrome",
    ]);
    expect(alone.map(({ layers }) => layers.mask)).toEqual(Array(4).fill(MOVERS));
    expect(calls(car)).toBe(15);
    expectAllParts(car);
    car.repair();
    expect(calls(car)).toBe(11);
    expectAllParts(car);
  });

  it("with a door that comes off: whoever copies it gets all of it, and the car draws no more of it", () => {
    const car = shownCar();
    const copies: Object3D[] = [];
    const separation: Separation = {
      detach: (_: PanelName, hinge) => void copies.push(hinge.clone()),
      shatter: vi.fn(),
    };
    car.showDamage(
      worn({ panels: { frontLeft: { dent: 0.5, hinge: 1 } }, glass: { frontLeft: 1 } }),
      0,
      separation,
    );
    const [copy] = copies.map((one) => drawnMeshes(one).map(({ name }) => name));
    // Its pane is broken.
    expect(copy).toEqual(["frontLeft", "door lining", "chrome"]);
    expect(calls(car)).toBe(11);
    expectAllParts(car);
  });

  it("with cracks on a pane and without a broken one", () => {
    const car = shownCar(worn({ glass: { windshield: 0.6, rear: 1 } }));
    const cracks = drawnMeshes(car.root).filter(({ parent }) => parent?.name === "glass");
    expect(cracks).toHaveLength(1);
    expect(calls(car)).toBe(12);
    expectAllParts(car);
  });

  it("with scratches, which are on the layer of the car", () => {
    const scratches = [
      { panel: "frontLeft", at: 0.3, length: 0.4 },
      { panel: "rearBumper", at: 0, length: 0.4 },
    ] as const;
    const car = shownCar(worn({ scratches }));
    const cut = drawnMeshes(car.root).filter(({ name }) => name === "scratch decal");
    expect(cut.map(({ layers }) => layers.mask)).toEqual([MOVERS, MOVERS]);
    expect(calls(car)).toBe(13);
  });

  it("after it has come to the scene again", () => {
    const car = shownCar();
    markMovers(car.root);
    car.showDamage(FULL_HEALTH, 0);
    expect(calls(car)).toBe(11);
    expectAllParts(car);
  });
});

describe("REQ-073 the glass of the red car", () => {
  /** The panes in the order in which they are drawn for an eye there, by the middle of each. */
  function order(car: VehicleModel, eye: readonly [number, number, number]) {
    const camera = new PerspectiveCamera();
    camera.position.copy(car.root.localToWorld(new Vector3(...eye)));
    camera.updateMatrixWorld();
    look(car.root, camera);
    const { geometry } = joined(car, "glass");
    const { start, count } = geometry.drawRange;
    const position = geometry.getAttribute("position");
    expect(count).toBe(36);
    return Array.from({ length: 6 }, (_, pane) => {
      const box = new Box3();
      for (let i = 0; i < 6; i++)
        box.expandByPoint(
          new Vector3().fromBufferAttribute(
            position,
            geometry.index?.getX(start + 6 * pane + i) as number,
          ),
        );
      return box.getCenter(new Vector3());
    });
  }

  it("draws the panes on the far side first, from every side", () => {
    const car = shownCar();
    car.root.updateMatrixWorld(true);
    const sides = (eye: readonly [number, number, number], axis: "x" | "z") =>
      order(car, eye).map((middle) => Math.sign(Math.round(middle[axis] * 10)));
    // From the left: the panes on the right come first, those on the left are the last.
    const left = sides([6, 1.2, -0.5], "x");
    expect(left.lastIndexOf(-1)).toBeLessThan(left.indexOf(1));
    const right = sides([-6, 1.2, -0.5], "x");
    expect(right.lastIndexOf(1)).toBeLessThan(right.indexOf(-1));
    // From the front the windscreen is the last, from behind the rear window.
    expect(order(car, [0, 1.2, 8]).at(-1)?.z).toBeCloseTo(0.485, 1);
    expect(order(car, [0, 1.2, -8]).at(-1)?.z).toBeCloseTo(-1.5, 1);
  });
});

describe("REQ-073 what a change costs", () => {
  it("sends only the dented panels, once however long the car is out of sight", () => {
    const car = shownCar();
    const place = joined(car, "paint").geometry.getAttribute("position") as BufferAttribute;
    const { version } = place;
    car.showDamage(FULL_HEALTH, 0);
    expect([place.version, place.updateRanges]).toEqual([version, []]);
    for (let i = 0; i < 2; i++) {
      car.dent(still, { point: [3, -2], normal: [0, -1], impactSpeed: 6 });
      car.showDamage(FULL_HEALTH, 0);
    }
    const sent = place.updateRanges.reduce((sum, { count }) => sum + count, 0);
    expect(new Set(place.updateRanges.map(({ start }) => start)).size).toBe(
      place.updateRanges.length,
    );
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(place.array.length);
  });
});
