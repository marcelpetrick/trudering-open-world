// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: the layer shows a crash: the damage, the parts on the road, the driver and their bubble,
// and the hit car that drives on in the traffic.
import { InstancedMesh, Mesh, PerspectiveCamera, ShaderLib } from "three";
import type { Material, WebGLProgramParametersWithUniforms } from "three";
import { describe, expect, it, vi } from "vitest";
import type { CarState } from "../../../src/car/physics";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback, tank } from "../../../src/car/spec";
import { createNpcLayer, type NpcLayerOptions, type WreckFx } from "../../../src/npc";
import type { BubbleCanvas } from "../../../src/npc/bubbles";
import { OWN_SHAPES } from "../../../src/cars/carFleet";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { closingFor } from "../../../src/cars/collision";
import { DRIVER_LINES } from "../../../src/npc/drivers";
import { ELBOW_HEIGHT } from "../../../src/npc/look";
import { SHOUTS } from "../../../src/npc/shout";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { ONE, picture } from "./alone";
import { hitAt, instanceValues, straight } from "./fixtures";

const DT = 1 / 60;
const graph = straight(1500);

/** A 2D canvas that takes every call. */
const canvas = () =>
  ({
    width: 0,
    height: 0,
    getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }),
  }) as unknown as BubbleCanvas;

/** One traffic car on a lane to the north, seen from a camera that follows it. */
function street(options: Partial<NpcLayerOptions> = {}) {
  const layer = createNpcLayer(graph, {
    heightAt: () => 0,
    canvas: canvas(),
    carRing: { min: 20, max: 150, despawn: 3000, target: 1 },
    pedestrianRing: { min: 0, max: 1, despawn: 2, target: 0 },
    ...options,
  });
  const camera = new PerspectiveCamera(70, 1, 0.1, 500);
  const step = () => {
    const { x, z } = layer.simulation.states().wrecks[0] ??
      layer.simulation.states().cars[0] ?? { x: 0, z: 0 };
    camera.position.set(x + 15, 12, z + 6);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
    picture(layer, DT, { x: 0, z: 30 }, camera);
  };
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) step();
  };
  step();
  const [car] = layer.simulation.cars;
  if (!car) throw new Error("no car");
  const named = (name: string) => layer.object3d.children.find((child) => child.name === name);
  /** Something hits it in the middle of its rear end. */
  const hit = (kmh: number) => {
    const target = layer.simulation.cars.find(({ id }) => id === car.id) ?? car;
    const { x, z } = carPose(graph, target);
    layer.simulation.throwCar(
      target,
      0,
      hitAt([x, z + halfLength(target)], [0, 1], kmh),
      true,
      ONE,
    );
  };
  return { layer, car, run, hit, named, step };
}

describe("REQ-068 a crash in the layer", () => {
  it("shows the driver outside with a bubble of their own lines, and a raised arm", () => {
    const { layer, run, hit, named } = street();
    hit(20);
    run(8);
    const [driver] = layer.simulation.states().drivers;
    if (!driver) throw new Error("no driver");
    const people = named("NPC people") as InstancedMesh;
    const bubbles = named("Speech bubbles") as InstancedMesh;
    expect([layer.stats.drawnPedestrians, layer.stats.drawnBubbles]).toEqual([1, 1]);
    const row = bubbles.geometry.getAttribute("bubbleRow").getX(0);
    expect(DRIVER_LINES[row - SHOUTS.length]).toBe(driver.shout);
    const matrix = people.instanceMatrix.array;
    expect([matrix[12], matrix[14]]).toEqual([Math.fround(driver.x), Math.fround(driver.z)]);
    const walk = people.geometry.getAttribute("instanceWalk");
    expect([walk.getY(0), walk.getZ(0) > 0.35]).toEqual([0, true]);
    // The bubble goes, the driver stays, and walks back later.
    run(3);
    expect([layer.stats.drawnPedestrians, layer.stats.drawnBubbles]).toEqual([1, 0]);
    expect(walk.getZ(0)).toBe(0);
    for (let i = 0; i < 1200 && walk.getY(0) === 0; i++) run(DT);
    expect(walk.getY(0)).toBeGreaterThan(0.4);
  });

  it("does not draw who stands right before the camera of a scene, nor their bubble (REQ-061)", () => {
    const { layer, run, hit } = street();
    hit(20);
    run(8);
    const [driver] = layer.simulation.states().drivers;
    if (!driver) throw new Error("no driver");
    const eye = new PerspectiveCamera(60, 1, 0.1, 100);
    eye.position.set(driver.x + 1.4, 2.5, driver.z);
    eye.lookAt(driver.x, 1, driver.z);
    eye.updateMatrixWorld();
    const drawn = (clear?: number) => {
      picture(layer, 0, { x: driver.x, z: driver.z }, eye, clear);
      return [layer.stats.drawnPedestrians, layer.stats.drawnBubbles];
    };
    expect(drawn()).toEqual([1, 1]);
    expect(drawn(1.5)).toEqual([0, 0]);
    expect(drawn(1.3)).toEqual([1, 1]);
  });

  it("raises the arm of a driver who waves without a bubble, and folds that of a smoker (REQ-088)", () => {
    const { layer, run, hit, named, step } = street();
    // Somebody else speaks the lines.
    layer.simulation.listen(() => true);
    hit(20);
    run(8);
    const people = named("NPC people") as InstancedMesh;
    const walk = people.geometry.getAttribute("instanceWalk");
    expect([layer.stats.drawnPedestrians, layer.stats.drawnBubbles]).toEqual([1, 0]);
    expect([walk.getZ(0) > 0.35, walk.getW(0)]).toEqual([true, 0]);
    run(3);
    expect([walk.getZ(0), walk.getW(0)]).toEqual([0, 0]);
    const [driver] = layer.simulation.aftermath.drivers;
    if (!driver) throw new Error("no driver");
    Object.assign(driver, { raise: 0.75, fold: 2.25 });
    step();
    expect([walk.getZ(0), walk.getW(0)]).toEqual([0.75, 2.25]);
  });

  it("folds the forearm about the elbow before the arm turns about the shoulder, also in the shadow (REQ-088)", () => {
    const people = street().named("NPC people") as InstancedMesh;
    for (const [material, base] of [
      [people.material, ShaderLib.standard],
      [people.customDepthMaterial, ShaderLib.depth],
    ] as const) {
      const shader = { ...base, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
      (material as Material).onBeforeCompile(shader, {} as never);
      expect(shader.vertexShader).toContain(`const float ELBOW = ${ELBOW_HEIGHT.toFixed(2)};`);
      expect(shader.vertexShader).toContain(
        "float npcFold() { return limb > 4.5 ? instanceWalk.w : 0.0; }",
      );
      expect(shader.vertexShader).toContain("vec3 p = npcElbow(rest);");
    }
  });

  it("the hit car keeps its dented body when it drives on, outside the batch, lights off", () => {
    const { layer, car, run, hit, named } = street();
    expect(layer.stats.drawnCars).toBe(1);
    hit(20);
    run(45);
    // Another car has come into the traffic in the meantime.
    expect(layer.stats).toMatchObject({ cars: 2, wrecks: 0, battered: 1 });
    expect(layer.stats.drawnCars).toBeLessThanOrEqual(1);
    const mesh = named("NPC wreck") as Mesh;
    const pose = carPose(graph, car);
    const now = layer.simulation.cars.find(({ id }) => id === car.id);
    if (!now) throw new Error("gone");
    const place = carPose(graph, now);
    expect([mesh.position.x, mesh.position.z]).toEqual([place.x, place.z]);
    expect(place.z).toBeLessThan(pose.z - 20);
    for (let i = 0; i < 60; i++) {
      run(DT);
      // No hazard lights, and the driver sits in the car again.
      expect(instanceValues(mesh, "instanceLamps")).toEqual([0, 0, 0, 1]);
    }
    // Its driver flashes the headlights with a long honk (REQ-078).
    Object.defineProperty(now, "flash", { get: () => 1, set: () => undefined });
    run(DT);
    expect(instanceValues(mesh, "instanceLamps")).toEqual([0, 0, 0, 2]);
    expect(layer.ownShapes).toBe(1);
    // Hit again, it is the same mesh with one more dent.
    hit(30);
    run(DT);
    expect(layer.stats).toMatchObject({ wrecks: 1, battered: 0 });
    expect(named("NPC wreck")).toBe(mesh);
  });

  it("dented police cars leave less room for damaged cars in the traffic (REQ-082)", () => {
    const { layer, run, hit } = street();
    hit(20);
    run(45);
    const left = (dentedPolice: number) => {
      picture(layer, DT, { x: 0, z: 30, dentedPolice }, new PerspectiveCamera());
      return [layer.stats.battered, layer.ownShapes];
    };
    expect(left(OWN_SHAPES - 1)).toEqual([1, 1]);
    expect(left(OWN_SHAPES)).toEqual([0, 0]);
  });

  it("a hard hit leaves parts and marks on the road, and a front hit steams", () => {
    const { layer, car, run, hit, named } = street();
    hit(60);
    run(1);
    // At least the bumper and the glass of two lamps.
    expect(layer.stats.looseParts).toBeGreaterThanOrEqual(25);
    expect(layer.stats.skidMarks).toBeGreaterThan(10);
    expect(layer.stats.steam).toBe(0);
    expect((named("NPC loose parts") as InstancedMesh).count).toBe(layer.stats.looseParts);
    const front = street();
    const pose = carPose(graph, front.car);
    const nose = pose.z - halfLength(front.car);
    front.layer.simulation.throwCar(front.car, 0, hitAt([pose.x, nose], [0, -1], 80), true, ONE);
    front.run(1);
    expect(front.layer.stats.steam).toBeGreaterThan(5);
    expect(car.id).toBe(front.car.id);
  });

  it("a drifting car pushes the hit car the way it drives, not where its nose points (REQ-066)", () => {
    const { layer, car } = street();
    const at = carPose(graph, car);
    const throwCar = vi.spyOn(layer.simulation, "throwCar");
    // It drives towards +x into the left side; the nose is turned 40° out of the way.
    const [way, slipAngle, speed] = [Math.PI / 2, (40 * Math.PI) / 180, 60 / 3.6];
    const heading = way + slipAngle;
    const after = layer.collideCar(
      {
        x: at.x - 2.6,
        z: at.z,
        heading,
        speed,
        tyres: { slipAngle },
      },
      redHatchback,
      ONE,
    );
    const [, , hit] = throwCar.mock.calls[0] ?? [];
    expect(hit?.vx).toBeCloseTo(speed, 9);
    expect(hit?.vz).toBeCloseTo(0, 9);
    const struck = throwCar.mock.results[0]?.value as { kick: readonly number[] } | undefined;
    const kick = struck?.kick[0] ?? 0;
    expect(kick).toBeLessThan(-5);
    expect(after.speed).toBeCloseTo(speed + kick, 9);
  });

  it("a car that the player lands on is dented from above and leaves its lane (REQ-067)", () => {
    const onCrash = vi.fn();
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const { layer, car, run } = street({ onCrash, onWreck });
    const { x, z } = carPose(graph, car);
    expect(layer.simulation.roofs()).toMatchObject([{ kind: "traffic", id: car.id, x, z }]);
    const alarm = vi.spyOn(layer.simulation, "alarm");
    layer.landOn(car.id, [x, z], 5, { ...redHatchback, mass: 2500 }, ONE);
    const { height, mass } = CAR_SHAPES[car.variant] ?? CAR_SHAPES[0];
    // The heavier the vehicle, the harder the hit (closingFor).
    const speed = closingFor(5, 2500);
    expect(speed).toBeGreaterThan(6);
    const [event] = onWreck.mock.calls[0] ?? [];
    expect(event).toMatchObject({ kind: "thrown", id: car.id, x, z, y: height, byPlayer: true });
    expect(event?.speed).toBeCloseTo(speed, 9);
    expect(layer.stats).toMatchObject({ cars: 0, wrecks: 1 });
    expect(layer.simulation.aftermath.damageOf(car.id)?.wear).toBeCloseTo(speed * 3.6, 9);
    expect(alarm).toHaveBeenCalledWith(x, z);
    // The player's car has its own share of the hit already (session.ts).
    expect(onCrash).not.toHaveBeenCalled();
    const [wreck] = layer.simulation.wrecks;
    expect(wreck?.body).toMatchObject({ mass, vy: 0, wx: 0, wy: 0, wz: 0 });
    run(3);
    expect(wreck?.body).toMatchObject({ resting: true, face: "wheels" });
    expect(layer.simulation.roofs()).toContainEqual(
      expect.objectContaining({ kind: "traffic", id: car.id, x: wreck?.body.x }),
    );
    // Hit once more, it is dented again.
    onWreck.mockClear();
    layer.landOn(car.id, [x, z], 4, redHatchback, ONE);
    expect(onWreck.mock.calls[0]?.[0]).toMatchObject({ kind: "hit", id: car.id, speed: 4 });
    expect(wreck?.body.resting).toBe(false);
  });

  it("a car that a tank has pressed flat is no roof: the player comes down to the ground (REQ-067)", () => {
    /** The red car comes down over the wreck as in the game; its steps, and what it hit. */
    const comeDown = (flat: boolean, above: number, climb: number, speed = 8, behind = 0) => {
      const { layer, car, run, hit } = street();
      if (flat) {
        const pose = carPose(graph, car);
        const over = (way: number) => ({
          ...{ x: pose.x + way * Math.sin(pose.heading), z: pose.z + way * Math.cos(pose.heading) },
          ...{ heading: pose.heading, speed: 1 },
        });
        layer.collideCar(over(0), tank, ONE);
        // Its driver is out in the next step.
        run(DT);
        for (let way = -5; way <= 5; way += 0.1) layer.collideCar(over(way), tank, ONE);
      } else hit(20);
      run(2);
      const [box] = layer.simulation.wreckBoxes();
      if (!box) throw new Error("no wreck");
      const { x, z, heading } = box;
      const [back, side] = [behind * Math.cos(heading), behind * Math.sin(heading)];
      const start = {
        ...{ x: x - side, z: z - back, heading, speed, steerAngle: 0 },
        flight: { y: above, climb, above, top: above, seconds: 0.5, length: 9 },
      } as CarState;
      let session = { ...newCarSession(start), car: start };
      const heights: number[] = [];
      let [jump, roofs] = [0, 0];
      for (let tick = 0; tick < 180; tick++) {
        const before = session.car;
        const next = stepCarSession(
          session,
          { throttle: 0, steer: 0, brake: false, handbrake: false },
          createCarCollisionGrid([]),
          {
            spawn: start,
            road: { groundAt: () => 0, surfaceAt: () => "carriageway" },
            roofs: () => layer.simulation.roofs(),
          },
        );
        session = next.session;
        roofs += next.events.filter(({ type }) => type === "roof").length;
        session = { ...session, car: layer.collideCar(session.car, redHatchback, ONE) };
        const now = session.car;
        const pace = Math.max(Math.abs(before.speed), Math.abs(now.speed));
        jump = Math.max(jump, Math.hypot(now.x - before.x, now.z - before.z) - pace / 60);
        heights.push(now.flight?.above ?? 0);
      }
      return { layer, roofs, jump, above: heights, speed: session.car.speed, box };
    };
    // On its wheels at its full height the wreck holds the car.
    const { height } = CAR_SHAPES[street().car.variant] ?? CAR_SHAPES[0];
    const whole = comeDown(false, height + 0.1, -4);
    const held = ({ layer, box }: typeof whole) =>
      layer.simulation.roofs().some(({ id }) => id === box.id);
    expect(held(whole)).toBe(true);
    expect([whole.roofs, whole.above[9]]).toEqual([1, expect.closeTo(height + 0.01, 6)]);
    // Flat, it does not: the car is on the ground within half a second and rolls off.
    const flat = comeDown(true, height + 0.1, -4);
    expect(held(flat)).toBe(false);
    expect([flat.roofs, flat.above[29]]).toEqual([0, 0]);
    expect(flat.jump).toBeLessThan(0.1);
    expect(flat.speed).toBeGreaterThan(5);
    // On the ground it stops nobody either (REQ-082): the car drives over it at full speed.
    const again = { ...flat.box, speed: 10 };
    expect(flat.layer.collideCar(again, redHatchback, ONE)).toBe(again);
    const behind = [flat, whole].map(({ layer, box }) => {
      const { x, z, heading, halfLength: half } = box;
      // 10 cm into its rear end, however long it is.
      const way = half + redHatchback.length / 2 - 0.1;
      const from = {
        x: x - way * Math.sin(heading),
        z: z - way * Math.cos(heading),
        heading,
        speed: 10,
      };
      return layer.collideCar(from, redHatchback, ONE).speed;
    });
    expect(behind[0]).toBe(10);
    expect(behind[1]).toBeLessThan(7);
  });

  it("a car that the player lands on stands still when no more wrecks may be made", () => {
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const { layer, car } = street({ onWreck, maxWrecks: 0 });
    const { x, z } = carPose(graph, car);
    layer.landOn(car.id, [x, z], 5, redHatchback, ONE);
    expect(onWreck).not.toHaveBeenCalled();
    expect(layer.stats).toMatchObject({ cars: 1, wrecks: 0 });
    expect(car).toMatchObject({ speed: 0, stalled: 3 });
    // A car that has gone in the meantime is no error.
    layer.landOn(999, [x, z], 5, redHatchback, ONE);
    expect(layer.stats.cars).toBe(1);
  });

  it("a car that the player presses against for 0.3 s gives way, without a crash", () => {
    const onCrash = vi.fn();
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const { layer, car, step } = street({ onCrash, onWreck });
    const { x, z } = carPose(graph, car);
    // It stands, and the player pushes from behind at walking pace.
    const push = () => {
      car.speed = 0;
      const heading = Math.PI;
      const gap = halfLength(car) + redHatchback.length / 2 - 0.02;
      const now = carPose(graph, car);
      return layer.collideCar({ x: now.x, z: now.z + gap, heading, speed: 0.8 }, redHatchback, ONE);
    };
    let steps = 0;
    for (; steps < 60 && layer.simulation.wrecks.length === 0; steps++) {
      push();
      step();
    }
    expect(steps).toBeGreaterThanOrEqual(18);
    expect(steps).toBeLessThanOrEqual(20);
    expect(onCrash).not.toHaveBeenCalled();
    expect(onWreck).not.toHaveBeenCalled();
    expect(Math.hypot(carPose(graph, car).x - x, carPose(graph, car).z - z)).toBeLessThan(1);
    // Let go in between, it stays on its lane.
    const other = street();
    for (let i = 0; i < 60; i++) {
      if (i % 10 !== 0) {
        const now = carPose(graph, other.car);
        other.car.speed = 0;
        const gap = halfLength(other.car) + redHatchback.length / 2 - 0.02;
        other.layer.collideCar(
          { x: now.x, z: now.z + gap, heading: Math.PI, speed: 0.8 },
          redHatchback,
          ONE,
        );
      } else other.layer.collideCar({ x: 500, z: 500, heading: 0, speed: 0 }, redHatchback, ONE);
      other.step();
    }
    expect(other.layer.stats.wrecks).toBe(0);
  });
});
