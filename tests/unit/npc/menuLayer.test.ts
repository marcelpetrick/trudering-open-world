// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the layer draws the red cars, the buggies and the school buses of the traffic, also after a
// hit, with their drivers, and in no more draw calls than two for each type.
import { InstancedMesh, PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { BOX_VAN, BUGGY, BUS, RED_CAR as RED } from "../../../src/cars/carShapes";
import { LAMPS_OF, STREET_LAMPS } from "../../../src/night/vehicles";
import { createNpcLayer, type NpcLayerOptions, type WreckFx } from "../../../src/npc";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { smallForms } from "../cars/menuForms";
import { ONE, alone, picture } from "./alone";
import { hitAt, straight } from "./fixtures";

const DT = 1 / 60;
const graph = straight(1500);

/** One vehicle of this type alone on a lane to the north, seen from 16 m beside it. */
function street(type: number, options: Partial<NpcLayerOptions> = {}) {
  const layer = createNpcLayer(graph, {
    heightAt: () => 0,
    carRing: { min: 20, max: 150, despawn: 3000, target: 1 },
    pedestrianRing: { min: 0, max: 1, despawn: 2, target: 0 },
    ...options,
  });
  const { simulation } = layer;
  layer.dress(type, smallForms());
  simulation.step(DT, alone({ x: 0, z: 30 }));
  for (const { id } of [...simulation.cars]) simulation.removeCar(id);
  simulation.admit(type, new Set([0]));
  const id = simulation.send(type, { x: 0, z: -300 });
  const car = simulation.cars.find((one) => one.id === id);
  if (!car) throw new Error("no vehicle");
  const camera = new PerspectiveCamera(70, 1, 0.1, 900);
  let away = 16;
  const step = (seconds = DT) => {
    const { x, z } = simulation.states().wrecks[0] ?? simulation.states().cars[0] ?? { x: 0, z: 0 };
    camera.position.set(x + away, 3, z);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
    picture(layer, seconds, { x: 0, z: 30 }, camera);
  };
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) step();
  };
  const meshes = () =>
    layer.object3d.children.filter((one) => one instanceof InstancedMesh) as InstancedMesh[];
  /** The meshes of the menu's vehicles that are drawn. */
  const drawn = () =>
    meshes().flatMap(({ name, visible, count }) =>
      visible && /red car|buggy|bus/.test(name) ? [`${name}: ${count}`] : [],
    );
  /** Numbers of the first one in the near mesh. */
  const numbers = (name: string) => {
    const near = meshes().find((mesh) => mesh.name.endsWith(" 0") && mesh.visible);
    const at = near?.geometry.getAttribute(name);
    return at && [at.getX(0), at.getY(0), at.getZ(0), at.getW(0)].slice(0, at.itemSize);
  };
  const hit = (kmh: number) => {
    const { x, z } = carPose(graph, car);
    simulation.throwCar(car, 0, hitAt([x, z + halfLength(car)], [0, 1], kmh), true, ONE);
  };
  return { layer, simulation, car, step, run, drawn, numbers, hit, far: () => (away = 60) };
}
const NAMES = { [RED]: "red car", [BUGGY]: "buggy", [BUS]: "school bus" };

describe("REQ-103 the menu's vehicles in the picture of the traffic", () => {
  it.each([RED, BUGGY, BUS])("type %s is drawn once, near and far, with its driver", (type) => {
    const { step, drawn, far, layer, numbers, car } = street(type);
    step();
    expect(drawn()).toEqual([`NPC ${NAMES[type]} 0: 1`]);
    expect(layer.stats.drawnCars).toBe(1);
    expect(numbers("instanceVariant")).toEqual([type]);
    expect(numbers("instanceLamps")?.[3]).toBe(1);
    expect(numbers("instanceHarm")).toEqual([0, 0]);
    expect(car.speed).toBeGreaterThan(5);
    step();
    // The wheels turn (REQ-077).
    expect(numbers("instancePose")?.[0]).not.toBe(0);
    far();
    step();
    expect(drawn()).toEqual([`NPC ${NAMES[type]} 1: 1`]);
  });

  it("the end of a bus is seen when its middle is not in the picture", () => {
    const { layer, car, drawn } = street(BUS);
    const { x, z } = carPose(graph, car);
    // The camera looks along the street, and the middle of the bus is 4 m behind it.
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(x, 3, z - 4);
    camera.lookAt(x, 3, z - 100);
    camera.updateMatrixWorld();
    picture(layer, 0, { x: 0, z: 30 }, camera);
    expect(drawn()).toEqual(["NPC school bus 0: 1"]);
    camera.position.z = z - 12;
    camera.updateMatrixWorld();
    picture(layer, 0, { x: 0, z: 30 }, camera);
    expect(drawn()).toEqual([]);
  });

  it("a box van is drawn as long as a corner of it may be in the picture", () => {
    const { layer, car } = street(BOX_VAN);
    const { x, z } = carPose(graph, car);
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    // The upper corners of its box are 3.9 m from the point 1 m over the street in its middle.
    const drawn = [3.8, 4.4].map((ahead) => {
      camera.position.set(x, 1, z - ahead);
      camera.lookAt(x, 1, z - 100);
      camera.updateMatrixWorld();
      picture(layer, 0, { x: 0, z: 30 }, camera);
      return layer.stats.drawnCars;
    });
    expect(drawn).toEqual([1, 0]);
  });

  it.each([
    [3.5, 1],
    [6, 0],
  ])("a far bus that drives stays while one end is in view: %s m, %s left", (ahead, left) => {
    const { layer, simulation, car } = street(BUS, {
      carRing: { min: 20, max: 40, despawn: 60, target: 0 },
    });
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    // The camera goes along with it and looks to the north, as the bus does.
    for (let t = 0; t < 1; t += DT) {
      const { x, z } = carPose(graph, car);
      camera.position.set(x, 1.5, z - ahead);
      camera.lookAt(x, 1.5, z - 90);
      camera.updateMatrixWorld();
      picture(layer, DT, { x: 0, z: 900 }, camera);
    }
    expect(simulation.cars).toHaveLength(left);
  });

  it("shines at night with the lamps of the menu's vehicle", () => {
    expect([RED, BUGGY, BUS].map((type) => STREET_LAMPS[type])).toEqual([
      ...[LAMPS_OF.hatchback, LAMPS_OF.buggy, LAMPS_OF.bus],
    ]);
  });
});

describe("REQ-103 the menu's vehicles after a hit", () => {
  it.each([RED, BUGGY, BUS])("type %s stays the same vehicle, dark and folded", (type) => {
    const effects: WreckFx[] = [];
    const { step, run, hit, drawn, numbers, layer } = street(type, {
      onWreck: (fx) => void effects.push(fx),
    });
    step();
    hit(80);
    step();
    // The mesh of its type draws it, and there is none for each wreck.
    expect(drawn()).toEqual([`NPC ${NAMES[type]} 0: 1`]);
    expect(layer.object3d.children.some(({ name }) => name === "NPC wreck")).toBe(false);
    const [wear = 0, broken = 0] = numbers("instanceHarm") ?? [];
    expect(wear).toBeGreaterThan(0.5);
    // The glass, and lamps at the end of the hit.
    expect(broken & (1 << 8)).toBeGreaterThan(0);
    expect(effects.map(({ kind }) => kind)).toContain("glass");
    expect(layer.stats).toMatchObject({ drawnCars: 0 });
    // It waits with hazard lights (REQ-039).
    const lit = new Set<number>();
    for (let i = 0; i < 60; i++) {
      run(DT);
      lit.add(numbers("instanceLamps")?.[1] ?? NaN);
    }
    expect([...lit].toSorted()).toEqual([0, 1]);
  });

  it("a wrecked bus stays while one end of it is in view (REQ-026)", () => {
    const { layer, simulation, run, hit } = street(BUS);
    run(DT);
    hit(90);
    const wreck = simulation.wrecks[0];
    if (!wreck) throw new Error("no wreck");
    for (let i = 0; i < 1200 && !wreck.body.resting; i++) run(DT);
    expect(wreck.body.resting).toBe(true);
    const [{ x, z, heading } = { x: 0, z: 0, heading: 0 }] = simulation.wreckBoxes();
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    /** Looks along the bus from so far (m) ahead of its middle. */
    const look = (ahead: number, seconds: number) => {
      camera.position.set(x + ahead * sin, 1.5, z + ahead * cos);
      camera.lookAt(x + 90 * sin, 1.5, z + 90 * cos);
      camera.updateMatrixWorld();
      for (let t = 0; t < seconds; t += DT) picture(layer, DT, { x: 0, z: 30 }, camera);
    };
    // Its middle is 3.6 m outside the picture, and its front reaches 5 m.
    look(3.5, 30);
    expect(simulation.wrecks.map(({ id }) => id)).toEqual([wreck.id]);
    look(12, 30);
    expect(simulation.wrecks).toEqual([]);
  });

  it("its driver gets out, and nobody is drawn in it then (REQ-068)", () => {
    const { run, hit, numbers, simulation } = street(RED);
    run(DT);
    hit(20);
    for (let i = 0; i < 600 && simulation.states().drivers.length === 0; i++) run(DT);
    expect(simulation.states().drivers).toHaveLength(1);
    run(2 * DT);
    expect(numbers("instanceLamps")?.[3]).toBe(0);
  });
});

describe("REQ-103 the end of the layer", () => {
  it("takes the meshes of the menu's vehicles away, and the forms stay for the next one (REQ-080)", () => {
    const { layer, step } = street(BUS);
    step();
    const freed = vi.fn();
    const mesh = layer.object3d.children.find(({ name }) => name === "NPC school bus 0");
    (mesh as InstancedMesh).geometry.addEventListener("dispose", freed);
    layer.dispose();
    expect(freed).toHaveBeenCalledOnce();
    expect(layer.object3d.children.some(({ name }) => name.includes("bus"))).toBe(false);
  });
});
