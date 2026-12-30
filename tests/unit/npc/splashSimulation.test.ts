// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: who is hit by a balloon that bursts, and how it looks: people, the drivers of hit
// cars and the guests of the bus. Police officers and people in houses are not there for it.
import { Color, InstancedMesh, ShaderLib, type Material } from "three";
import type { WebGLProgramParametersWithUniforms } from "three";
import { PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { createNpcLayer } from "../../../src/npc";
import type { Driver } from "../../../src/npc/drivers";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { SHOUTS } from "../../../src/npc/shout";
import { createNpcSimulation, type NpcEvent } from "../../../src/npc/simulation";
import { splashPose } from "../../../src/npc/splash";
import { carPose } from "../../../src/npc/traffic";
import { fakeCanvas } from "../street/fakeCanvas";
import { ONE, alone, picture, type ViewOfOne } from "./alone";
import { NEAR_CARS, hitAt, town } from "./fixtures";

const graph = town();
const DT = 1 / 30;
const RED = 0xe8352e;
const FEW = { min: 60, max: 180, despawn: 2000, target: 20 };
const view = (change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x: 0, z: 0, ...change });

function started() {
  const shouts: NpcEvent[] = [];
  const onShout = (event: NpcEvent) => shouts.push(event);
  const npc = createNpcSimulation(graph, { seed: 4, pedestrianRing: FEW, onShout });
  npc.step(DT, alone(view()));
  const run = (seconds: number, change: Partial<ViewOfOne> = {}) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) npc.step(DT, alone(view(change)));
  };
  const [person] = npc.pedestrians;
  if (!person) throw new Error("no people");
  const state = () => npc.states().pedestrians.find(({ id }) => id === person.id);
  return { npc, run, person, state, shouts, at: pedestrianPose(graph.walk, person) };
}

describe("a balloon that bursts among people (REQ-096)", () => {
  it("hits those within its reach, tells how many, and hurts nobody", () => {
    const { npc, at, person, state, run, shouts } = started();
    expect(npc.splash(at.x + 2.51, at.z, 2.5, "water", 0)).toBe(0);
    const reach = Math.hypot(1.5, 2);
    expect(npc.splash(at.x + 1.5, at.z + 2, reach, "water", 0)).toBeGreaterThanOrEqual(1);
    const near = npc.everybody().filter(({ x, z }) => Math.hypot(x - at.x, z - at.z) <= 1.5);
    expect(npc.splash(at.x, at.z, 1.5, "paint", RED)).toBe(near.length);
    expect(person.splash).toMatchObject({ load: "paint", colour: RED, react: 3 });
    run(DT);
    expect(state()?.state).toBe("splashed");
    // The bubble, the event and the shout have the same words.
    const heard = shouts.filter(({ id }) => id === person.id);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ kind: "splash", line: state()?.shout });
    expect(SHOUTS).toContain(heard[0]?.line);
    expect(npc.events).toContainEqual(heard[0]);
    run(3.1);
    expect(state()?.state).toMatch(/walk|cross|wait/);
  });

  it("leaves its mark for a minute, and a new hit begins anew", () => {
    const { npc, at, person, run } = started();
    npc.splash(at.x, at.z, 0.1, "paint", RED);
    run(50);
    expect(person.splash?.mark).toBeCloseTo(10, 3);
    const now = pedestrianPose(graph.walk, person);
    npc.splash(now.x, now.z, 0.1, "water", 0x8fd0ff);
    expect(person.splash).toMatchObject({ load: "water", mark: 60, react: 2.4, begun: false });
    run(59.5);
    expect(person.splash).toBeDefined();
    run(0.6);
    expect(person.splash).toBeUndefined();
  });

  it("draws no random number, so the traffic and the crowd go on as before", () => {
    const [one, two] = [started(), started()];
    one.npc.splash(one.at.x, one.at.z, 0.5, "paint", RED);
    for (const { run } of [one, two]) run(1);
    const cars = ({ npc }: typeof one) => npc.states().cars.map(({ x, z }) => [x, z]);
    expect(cars(one)).toEqual(cars(two));
    const others = ({ npc, person }: typeof one) =>
      npc.states().pedestrians.filter(({ id, x, z }) => {
        const { x: px, z: pz } = pedestrianPose(graph.walk, person);
        return id !== person.id && Math.hypot(x - px, z - pz) > 5;
      });
    expect(others(one).length).toBeGreaterThan(10);
    expect(others(one)).toEqual(others(two));
  });

  it("hits no officer and nobody in a house, who are not among the people outside", () => {
    const { npc } = started();
    const box = { heading: 0, halfLength: 0.3, halfWidth: 0.3, speed: 0 };
    npc.step(DT, alone(view({ police: [{ x: 300, z: 300, ...box }] })));
    expect(npc.splash(300, 300, 2.5, "paint", RED)).toBe(0);
  });
});

/** The driver of a hit car: what the simulation asks of them. */
function withDriver(change: Partial<Driver> = {}) {
  const all = started();
  const driver = {
    ...{ id: 900, x: 500, z: 500, stage: "look", pace: 0, fleeing: false, heading: 1 },
    ...change,
  } as Driver;
  const { aftermath } = all.npc;
  let out = [driver];
  vi.spyOn(aftermath, "drivers", "get").mockImplementation(() => out);
  vi.spyOn(aftermath, "driverOf").mockImplementation((id) => out.find((one) => one.id === id));
  // They stand where the test puts them.
  vi.spyOn(aftermath, "step").mockReturnValue([]);
  const mark = () => all.npc.splashOf("driver", 900);
  return { ...all, driver, mark, leave: () => (out = []) };
}

describe("the driver of a hit car (REQ-096)", () => {
  it("shakes it off and stays where they are", () => {
    const { npc, driver, mark, run } = withDriver();
    expect(npc.splash(501, 500, 2.5, "water", 0)).toBe(1);
    expect(mark()).toMatchObject({ load: "water", begun: false });
    run(1);
    expect(splashPose(mark())).toBeDefined();
    expect([driver.x, driver.z, driver.stage, driver.heading]).toEqual([500, 500, "look", 1]);
    run(2);
    expect([splashPose(mark()), mark()?.react]).toEqual([undefined, 0]);
    run(57.2);
    expect(mark()).toBeUndefined();
  });

  it("walks on first, and does nothing about it while they flee, smoke or sit in the car", () => {
    const walks = withDriver({ pace: 1.5 });
    walks.npc.splash(500, 500, 1, "paint", RED);
    walks.run(1);
    expect(walks.mark()).toMatchObject({ begun: false, react: 3 });
    walks.driver.pace = 0;
    walks.run(DT);
    expect(walks.mark()?.begun).toBe(true);
    const busy: Partial<Driver>[] = [
      { fleeing: true },
      { stage: "smoke" },
      { stage: "in" },
      { stage: "ready" },
    ];
    for (const change of busy) {
      const { npc, run, mark } = withDriver(change);
      npc.splash(500, 500, 1, "paint", RED);
      run(DT);
      expect(mark(), JSON.stringify(change)).toMatchObject({ begun: false, react: 0 });
    }
  });

  it("takes the mark away with them", () => {
    const { npc, run, mark, leave } = withDriver();
    npc.splash(500, 500, 1, "paint", RED);
    run(DT);
    expect(mark()).toBeDefined();
    leave();
    run(DT);
    expect(mark()).toBeUndefined();
  });
});

describe("the guests of the bus (REQ-090, REQ-096)", () => {
  it("get wet too, where they wait and where they walk", () => {
    const { npc, run } = started();
    const guests = [
      { id: 1, x: 400, z: 400, pace: 0 },
      { id: 2, x: 401, z: 400, pace: 1.5 },
      { id: 3, x: 410, z: 400, pace: 0 },
    ].map((one) => ({ ...one, heading: 0, phase: 0, look: 0, arm: 0 }));
    expect(npc.everybody()).toHaveLength(npc.pedestrians.length);
    run(DT, { guests });
    expect(npc.everybody()).toHaveLength(npc.pedestrians.length + 3);
    expect(npc.everybody().at(-1)).toEqual({ x: 410, z: 400 });
    expect(npc.splash(400, 400, 2.5, "water", 0)).toBe(2);
    run(DT, { guests });
    const reacts = (id: number) => npc.splashOf("guest", id)?.begun;
    expect([reacts(1), reacts(2), reacts(3)]).toEqual([true, false, undefined]);
    // A walker and a driver with the same number have nothing to do with it.
    expect(npc.splashOf("driver", 1)).toBeUndefined();
    // Once they are in the bus they are no guests outside any more.
    run(DT, { guests: guests.slice(1) });
    expect([reacts(1), reacts(2)]).toEqual([undefined, false]);
  });
});

describe("how it looks (REQ-096)", () => {
  function scene() {
    const canvas = fakeCanvas();
    const layer = createNpcLayer(graph, {
      ...{ heightAt: () => 0, seed: 4, carRing: NEAR_CARS, canvas },
    });
    const people = layer.object3d.getObjectByName("NPC people") as InstancedMesh;
    const camera = new PerspectiveCamera(60, 1, 0.1, 2000);
    camera.position.set(0, 240, 0.01);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const update = (seconds: number, change: Partial<ViewOfOne> = {}) => {
      picture(layer, seconds, view(change), camera);
    };
    update(DT);
    const blotch = people.geometry.getAttribute("instanceBlotch");
    const walks = people.geometry.getAttribute("instanceWalk");
    /** The slot of whoever stands at this place, and their numbers there. */
    const slotAt = ({ x, z }: { x: number; z: number }) =>
      Array.from({ length: people.count }, (_, slot) => slot).find((slot) => {
        const [mx = 0, mz = 0] = [12, 14].map((i) => people.instanceMatrix.array[slot * 16 + i]);
        return Math.hypot(mx - x, mz - z) < 0.01;
      }) ?? -1;
    const markAt = (slot: number) => [0, 1, 2, 3].map((i) => blotch.getComponent(slot, i));
    const { simulation } = layer;
    const seen = simulation.pedestrians.find((one) => slotAt(pedestrianPose(graph.walk, one)) >= 0);
    if (!seen) throw new Error("nobody is in view");
    return { layer, people, update, blotch, walks, slotAt, markAt, simulation, seen };
  }
  const poseOf = (one: Parameters<typeof pedestrianPose>[1]) => pedestrianPose(graph.walk, one);

  it("puts the paint on the clothes of this person only, in its colour", () => {
    const { update, blotch, slotAt, markAt, simulation, seen, people } = scene();
    const { version } = blotch as unknown as { version: number };
    const { x, z } = poseOf(seen);
    simulation.splash(x, z, 0.1, "paint", RED);
    update(0);
    const slot = slotAt(poseOf(seen));
    const { r, g, b } = new Color(RED);
    expect(markAt(slot)).toEqual([r, g, b, 0.6].map(Math.fround));
    const others = Array.from({ length: people.count }, (_, i) => i).filter((i) => i !== slot);
    expect(others.length).toBeGreaterThan(5);
    for (const other of others) expect(markAt(other)[3]).toBe(0);
    expect((blotch as unknown as { version: number }).version).toBe(version + 1);
  });

  it("makes wet clothes a darker shade of their own colour", () => {
    const { update, people, slotAt, markAt, simulation, seen } = scene();
    const { x, z } = poseOf(seen);
    simulation.splash(x, z, 0.1, "water", 0x8fd0ff);
    update(0);
    const slot = slotAt(poseOf(seen));
    const top = people.geometry.getAttribute("instanceTop");
    const [r, g, b, cover] = markAt(slot);
    expect(cover).toBe(1);
    expect(r).toBeCloseTo(0.45 * top.getX(slot), 6);
    expect(g).toBeCloseTo(0.45 * top.getY(slot), 6);
    expect(b).toBeCloseTo(0.45 * top.getZ(slot), 6);
  });

  it("is sent to the graphics card only while somebody has a mark, and is wiped off after it", () => {
    const { update, blotch, simulation, seen } = scene();
    const count = () => (blotch as unknown as { version: number }).version;
    const { x, z } = poseOf(seen);
    const before = count();
    update(DT);
    expect(count()).toBe(before);
    simulation.splash(x, z, 0.1, "paint", RED);
    update(0);
    update(0);
    expect(count()).toBe(before + 2);
    expect(blotch.array.some((value) => value !== 0)).toBe(true);
    seen.splash = undefined;
    update(0);
    expect(blotch.array.every((value) => value === 0)).toBe(true);
    expect(count()).toBe(before + 3);
    update(0);
    expect(count()).toBe(before + 3);
  });

  it("shakes the wet, and brings the hand of the painted to the chest", () => {
    const { update, people, walks, slotAt, simulation, seen } = scene();
    const { x, z } = poseOf(seen);
    simulation.splash(x, z, 0.1, "water", 0);
    for (let i = 0; i < 34; i++) update(DT);
    const slot = slotAt(poseOf(seen));
    const pose = splashPose(seen.splash);
    if (!pose) throw new Error("they do not react");
    expect(walks.getZ(slot)).toBeCloseTo(pose.arm, 6);
    expect(walks.getZ(slot)).toBeGreaterThan(0.7);
    expect(Math.abs(pose.turn)).toBeGreaterThan(0.1);
    expect(people.instanceMatrix.array[slot * 16]).toBeCloseTo(
      Math.cos(poseOf(seen).heading + pose.turn),
      6,
    );
    const now = poseOf(seen);
    simulation.splash(now.x, now.z, 0.1, "paint", RED);
    for (let i = 0; i < 30; i++) update(DT);
    const painted = slotAt(poseOf(seen));
    expect([walks.getZ(painted), walks.getW(painted)]).toEqual([-0.35, 2.35].map(Math.fround));
  });

  it("shows on a driver, too, who goes on waving", () => {
    const { layer, update, walks, simulation, markAt } = scene();
    const [car] = simulation.cars;
    if (!car) throw new Error("no cars");
    const { x, z } = carPose(graph, car);
    simulation.throwCar(car, 0, hitAt([x, z + 2], [0, 1], 20), true, ONE);
    for (let i = 0; i < 300 && simulation.aftermath.drivers.length === 0; i++) update(DT);
    const [driver] = simulation.aftermath.drivers;
    if (!driver) throw new Error("no driver");
    Object.assign(driver, { waving: 0, pace: 0, fleeing: false, raise: 0 });
    const people = simulation.splash(driver.x, driver.z, 0.1, "water", 0);
    expect(people).toBe(1);
    const mark = simulation.splashOf("driver", driver.id);
    if (!mark) throw new Error("no mark");
    Object.assign(mark, { begun: true, react: 1.25 });
    update(0);
    const arm = splashPose(mark)?.arm ?? 0;
    expect(arm).toBeGreaterThan(0.5);
    // Drivers come first in the picture.
    expect(layer.stats.drawnPedestrians).toBeGreaterThan(0);
    expect([walks.getZ(0), markAt(0)[3]]).toEqual([Math.fround(arm), 1]);
    driver.waving = 1;
    update(0);
    expect(walks.getZ(0)).toBeCloseTo(0.9 + 0.5 * Math.sin(9), 6);
  });

  it("is drawn on the top alone, and changes nobody without a mark", () => {
    const { people } = scene();
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const compile = (material: Material) => {
      const shader = { vertexShader, fragmentShader, uniforms: {} };
      material.onBeforeCompile(
        shader as unknown as WebGLProgramParametersWithUniforms,
        {} as never,
      );
      return shader;
    };
    const shader = compile(people.material as Material);
    expect(shader.vertexShader).toContain(
      "vBlotch = part > 0.5 && part < 1.5 ? instanceBlotch : vec4(0.0);",
    );
    expect(shader.fragmentShader).toContain("varying vec4 vBlotch;");
    expect(shader.fragmentShader).toContain(
      "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vBlotch.rgb, npcBlotch());",
    );
    expect(shader.fragmentShader).toContain("if (vBlotch.a <= 0.0) return 0.0;");
    // The shadow needs none of it.
    const depth = compile(people.customDepthMaterial as Material);
    expect(depth.vertexShader).not.toContain("vBlotch");
    expect(depth.fragmentShader).toBe(fragmentShader);
  });
});
