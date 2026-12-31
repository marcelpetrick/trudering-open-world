// SPDX-License-Identifier: GPL-3.0-or-later
import { redHatchback } from "../../../src/car/spec";
import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  ShaderLib,
  Vector3,
} from "three";
import type { BufferGeometry, Material, Object3D, WebGLProgramParametersWithUniforms } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CRASH_SPEED,
  createNpcLayer,
  loadRoadGraph,
  type NpcCrash,
  type WreckFx,
} from "../../../src/npc";
import { BUBBLE_LIFT, type BubbleCanvas } from "../../../src/npc/bubbles";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { fakeCanvas } from "../street/fakeCanvas";
import { CAR_DESIGNS, type CarDesign } from "../../../src/cars/carDesigns";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { carPose } from "../../../src/npc/traffic";
import { mostEnd } from "../../../src/cars/crunch";
import { MAX_DENT } from "../../../src/cars/wreck";
import type { SlotBuffer } from "../../../src/uploadSlots";
import { ONE, picture } from "./alone";
import { NEAR_CARS, town } from "./fixtures";

function compile(material: Material | undefined, base: "standard" | "depth") {
  const source = ShaderLib[base];
  const shader = {
    vertexShader: source.vertexShader,
    fragmentShader: source.fragmentShader,
    uniforms: {},
  } as unknown as WebGLProgramParametersWithUniforms;
  material?.onBeforeCompile(shader, {} as never);
  return shader.vertexShader;
}

/** The instanced meshes among the children of the layer, in order. */
function instanced(children: readonly Object3D[]) {
  return children.filter((child) => child instanceof InstancedMesh);
}

/** A camera high above the origin that sees the whole fixture town. */
function above() {
  const view = new PerspectiveCamera(60, 1, 0.1, 2000);
  view.position.set(0, 600, 0.01);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld();
  return view;
}

/** A camera that looks away from the town. */
function away() {
  const view = new PerspectiveCamera(60, 1, 0.1, 100);
  view.position.set(0, 10, 0);
  view.lookAt(0, 500, 0);
  view.updateMatrixWorld();
  return view;
}

/** Largest distance of a vertex from its place on the undamaged body, without the bumpers. */
function largestDent(mesh: Mesh, variant: number) {
  const { pieces, positions: rest } = carForm(variant, 0);
  const now = mesh.geometry.getAttribute("position").array;
  let largest = 0;
  for (let i = 0; i < rest.length; i += 3) {
    if ((pieces[i / 3] ?? 0) >= PIECE.bumper) continue;
    largest = Math.max(
      largest,
      Math.hypot(
        (now[i] ?? 0) - (rest[i] ?? 0),
        (now[i + 1] ?? 0) - (rest[i + 1] ?? 0),
        (now[i + 2] ?? 0) - (rest[i + 2] ?? 0),
      ),
    );
  }
  return largest;
}

/** The player's car `gap` m ahead of a car pose, facing it. */
function facing(pose: { x: number; z: number; heading: number }, gap: number, speed: number) {
  return {
    x: pose.x + gap * Math.sin(pose.heading),
    z: pose.z + gap * Math.cos(pose.heading),
    heading: pose.heading + Math.PI,
    speed,
  };
}

/** What the layer holds without a wreck: REQ-068 adds the loose parts, the skid marks and steam. */
const LAYER = [
  ...["NPC cars 0", "NPC cars 1", "NPC people"],
  ...["NPC loose parts", "NPC skid marks", "NPC steam"],
];
/** All instanced cars drawn, over the levels of detail. */
const countOf = (cars: readonly InstancedMesh[]) => cars.reduce((sum, { count }) => sum + count, 0);

function wreckOf({ object3d }: ReturnType<typeof createNpcLayer>) {
  return object3d.children.find(({ name }) => name === "NPC wreck") as Mesh;
}

function camera() {
  const view = new PerspectiveCamera(60, 1, 0.1, 1000);
  view.position.set(0, 30, 200);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld();
  return view;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NPC layer", () => {
  it("draws the cars in one instanced mesh for each level and all people in another", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    const { children } = layer.object3d;
    expect(children.map(({ name }) => name)).toEqual(LAYER);
    const meshes = children.slice(0, 3);
    expect(meshes.every((mesh) => mesh instanceof InstancedMesh)).toBe(true);
    expect(children.every((mesh) => !mesh.castShadow && !mesh.frustumCulled)).toBe(true);
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera());
    const people = instanced(meshes)[2];
    const cars = instanced(meshes).slice(0, 2) as InstancedMesh[];
    expect(countOf(cars)).toBeGreaterThan(0);
    expect(people?.count).toBeGreaterThan(0);
    expect(layer.stats.cars).toBe(10);
    expect(layer.stats.pedestrians).toBe(100);
    expect(layer.stats.drawnCars).toBe(countOf(cars));
    expect(layer.stats.stepMs).toBeGreaterThanOrEqual(0);
    // Instances stand on the ground from heightAt.
    expect(cars.find(({ count }) => count > 0)?.instanceMatrix.array[13]).toBe(1);
  });

  it("uploads only the cars and people that are drawn, and nothing in an empty view (REQ-073)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    const meshes = instanced(layer.object3d.children.slice(0, 3)) as InstancedMesh[];
    // A car has one buffer for its numbers, a person one for each attribute.
    const buffersOf = ({ instanceMatrix, geometry }: InstancedMesh) => {
      const own = Object.values(geometry.attributes).flatMap((attribute): SlotBuffer[] => {
        if (attribute instanceof InstancedBufferAttribute) return [attribute];
        return attribute instanceof InterleavedBufferAttribute ? [attribute.data] : [];
      });
      return [...new Set<SlotBuffer>([instanceMatrix, ...own])];
    };
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera());
    for (const mesh of meshes) {
      const buffers = buffersOf(mesh);
      expect(buffers).toHaveLength(mesh === meshes[2] ? 7 : 2);
      for (const buffer of buffers) {
        const size = "stride" in buffer ? buffer.stride : buffer.itemSize;
        const range = { start: 0, count: mesh.count * size };
        // Nobody has a blotch yet, so its numbers never change.
        const still = buffer === mesh.geometry.getAttribute("instanceBlotch");
        expect(buffer.updateRanges).toEqual(mesh.count > 0 && !still ? [range] : []);
      }
    }
    const versions = () => meshes.flatMap((mesh) => buffersOf(mesh).map(({ version }) => version));
    const before = versions();
    picture(layer, 1 / 60, { x: 0, z: 0 }, away());
    expect(meshes.map(({ count }) => count)).toEqual([0, 0, 0]);
    expect(versions()).toEqual(before);
  });

  it("gives the people a program of their own, with the walk swing", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0 });
    const people = instanced(layer.object3d.children)[2];
    const material = people?.material as Material;
    expect(material.customProgramCacheKey()).toBe("NPC people");
    expect(people?.customDepthMaterial?.customProgramCacheKey()).toBe("NPC people depth");
    const person = compile(material, "standard");
    expect(person).toContain("attribute vec4 instanceWalk;");
    // REQ-028: the right arm rises for a wave.
    expect(person).toContain("if (limb > 3.5) return 0.8 * swing - instanceWalk.z;");
    expect(person).toContain("transformed = npcSwing(transformed);");
    expect(person).toContain("objectNormal = npcSwingNormal(objectNormal);");
    expect(person).toContain("vColor.rgb = npcColour();");
    expect(compile(people?.customDepthMaterial, "depth")).toContain(
      "transformed = npcSwing(transformed);",
    );
  });

  it("turns the wheels of the cars that drive, and puts a driver in each (REQ-077)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    picture(layer, 0.1, { x: 0, z: 0 }, above());
    // From 600 m above all cars are far away.
    const cars = instanced(layer.object3d.children).slice(0, 2) as InstancedMesh[];
    expect(cars.map(({ count }) => count)).toEqual([0, layer.stats.drawnCars]);
    const far = cars[1]?.geometry;
    const first = layer.simulation.cars[0];
    const { wheel } = CAR_DESIGNS[first?.variant ?? 0] as CarDesign;
    expect(far?.getAttribute("instancePose").getX(0)).toBeCloseTo(
      ((first?.speed ?? 0) * 0.1) / wheel,
      6,
    );
    expect(far?.getAttribute("instanceLamps").getW(0)).toBe(1);
    // A layer that has not moved yet draws them standing.
    const still = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    picture(still, 0, { x: 0, z: 0 }, above());
    const poses = (still.object3d.children[1] as InstancedMesh).geometry;
    expect(poses.getAttribute("instancePose").getX(0)).toBe(0);
  });

  it("reports crashes of the player's car and blocks the walker", () => {
    const onCrash = vi.fn<(crash: NpcCrash) => void>();
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4, onCrash });
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera());
    const [box] = layer.simulation.carBoxes();
    const id = layer.simulation.cars[0]?.id;
    if (!box) throw new Error("no car");
    const x = box.x + 3.5 * Math.sin(box.heading);
    const z = box.z + 3.5 * Math.cos(box.heading);
    const car = layer.collideCar(
      { x, z, heading: box.heading + Math.PI, speed: 8, steerAngle: 0 },
      redHatchback,
      ONE,
    );
    expect(car.steerAngle).toBe(0);
    expect(onCrash).toHaveBeenCalledTimes(1);
    const crash = onCrash.mock.calls[0]?.[0];
    if (!crash) throw new Error("no crash");
    expect(crash.kind).toBe("car");
    // The hit car by its id, for the hits of REQ-051.
    expect(id).toBeGreaterThan(0);
    expect(crash.id).toBe(id);
    expect(crash.impactSpeed).toBeGreaterThan(8);
    expect(crash.normal[0]).toBeCloseTo(Math.sin(box.heading), 9);
    expect(crash.normal[1]).toBeCloseTo(Math.cos(box.heading), 9);
    expect(crash.point[0]).toBeCloseTo(box.x + box.halfLength * Math.sin(box.heading), 9);
    expect(crash.point[1]).toBeCloseTo(box.z + box.halfLength * Math.cos(box.heading), 9);
    layer.collideCar({ x: 9999, z: 9999, heading: 0, speed: 8 }, redHatchback, ONE);
    expect(onCrash).toHaveBeenCalledTimes(1);
    // A touch below the crash speed is no crash.
    const [, other] = layer.simulation.carBoxes();
    const standing = layer.simulation.cars[1];
    if (!other || !standing) throw new Error("no second car");
    standing.speed = 0;
    layer.collideCar(
      {
        x: other.x + 3.5 * Math.sin(other.heading),
        z: other.z + 3.5 * Math.cos(other.heading),
        heading: other.heading + Math.PI,
        speed: 0.3,
      },
      redHatchback,
      ONE,
    );
    expect(onCrash).toHaveBeenCalledTimes(1);
    // Below the 5 km/h contact threshold, there is no crash either.
    expect(CRASH_SPEED).toBe(5 / 3.6);
    const [, , third] = layer.simulation.carBoxes();
    const slow = layer.simulation.cars[2];
    if (!third || !slow) throw new Error("no third car");
    slow.speed = 0;
    layer.collideCar(
      {
        x: third.x + 3.5 * Math.sin(third.heading),
        z: third.z + 3.5 * Math.cos(third.heading),
        heading: third.heading + Math.PI,
        speed: 1.38,
      },
      redHatchback,
      ONE,
    );
    expect(onCrash).toHaveBeenCalledTimes(1);
    expect(layer.stats.wrecks).toBe(1);
    // Without a crash hook a crash is still resolved.
    const quiet = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    picture(quiet, 1 / 60, { x: 0, z: 0 }, camera());
    expect(
      quiet.collideCar({ x, z, heading: box.heading + Math.PI, speed: 8 }, redHatchback, ONE).speed,
    ).toBeLessThan(8);
  });

  it("shows the NPC states and events, and raises the alarm after a crash (REQ-028)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera());
    expect(layer.stats.states.cars).toHaveLength(layer.stats.cars);
    expect(layer.stats.states.pedestrians).toHaveLength(layer.stats.pedestrians);
    expect(layer.stats.events).toEqual([]);
    const alarm = vi.spyOn(layer.simulation, "alarm");
    const [box] = layer.simulation.carBoxes();
    if (!box) throw new Error("no car");
    const x = box.x + 3.5 * Math.sin(box.heading);
    const z = box.z + 3.5 * Math.cos(box.heading);
    layer.collideCar({ x, z, heading: box.heading + Math.PI, speed: 8 }, redHatchback, ONE);
    expect(alarm).toHaveBeenCalledTimes(1);
    const [ax, az] = alarm.mock.calls[0] ?? [];
    expect(Math.hypot((ax ?? 0) - x, (az ?? 0) - z)).toBeLessThan(5);
    // A touch is no crash and raises no alarm.
    layer.collideCar({ x: 9999, z: 9999, heading: 0, speed: 8 }, redHatchback, ONE);
    expect(alarm).toHaveBeenCalledTimes(1);
  });

  it("raises the right arm of a person who greets the walker (REQ-028)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const view = above();
    picture(layer, 1 / 60, { x: 0, z: 0 }, view);
    const people = layer.object3d.children[2] as InstancedMesh;
    const walks = people.geometry.getAttribute("instanceWalk");
    const raised = () => Array.from({ length: people.count }, (_, i) => walks.getZ(i));
    expect(Math.max(...raised())).toBe(0);
    const person = layer.simulation.states().pedestrians[0];
    if (!person) throw new Error("no person");
    const walker = { x: person.x + 1, z: person.z };
    for (let i = 0; i < 20; i++) picture(layer, 1 / 30, { x: 0, z: 0, walker }, view);
    expect(Math.max(...raised())).toBeGreaterThan(0.5);
    // While greeting, the legs stand still.
    const index = raised().findIndex((value) => value > 0.5);
    expect(walks.getY(index)).toBe(0);
  });

  it("reports one crash per contact and a new one after 1 s without contact", () => {
    const onCrash = vi.fn();
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4, onCrash });
    const camera = above();
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera);
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    target.speed = 0;
    const pose = carPose(town(), target);
    // A touch below CRASH_SPEED is no crash: the car stays in its lane and the player keeps
    // the speed the contact leaves.
    const touch = layer.collideCar(facing(pose, 3.5, CRASH_SPEED - 0.1), redHatchback, ONE);
    expect(onCrash).not.toHaveBeenCalled();
    expect(layer.simulation.cars).toContain(target);
    expect(touch.speed).toBeCloseTo(0, 6);
    picture(layer, 1, { x: 0, z: 0 }, camera);
    // The first crash throws the car; later contacts hit it where it lies now.
    const ram = () =>
      layer.collideCar(facing(layer.simulation.wreckBoxes()[0] ?? pose, 3.5, 8), redHatchback, ONE);
    ram();
    expect(layer.simulation.wrecks).toHaveLength(1);
    // Two contact checks in one frame, and a contact again 0.5 s later: one crash.
    ram();
    picture(layer, 0.5, { x: 0, z: 0 }, camera);
    ram();
    expect(onCrash).toHaveBeenCalledTimes(1);
    // 0.9 s since the last contact: still the same contact.
    picture(layer, 0.9, { x: 0, z: 0 }, camera);
    ram();
    expect(onCrash).toHaveBeenCalledTimes(1);
    // 1 s clear: a new crash.
    picture(layer, 1, { x: 0, z: 0 }, camera);
    ram();
    expect(onCrash).toHaveBeenCalledTimes(2);
  });

  it("throws a hit car off its lane as a dented wreck with blinking hazard lights (REQ-039)", () => {
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const wall = vi.fn(() => undefined);
    const layer = createNpcLayer(town(), {
      ...{ heightAt: () => 2, seed: 4, carRing: NEAR_CARS, onWreck, wall },
    });
    const camera = above();
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera);
    const drawn = layer.stats.drawnCars;
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    // Standing, so that the impact speed is the player's speed alone.
    target.speed = 0;
    const pose = carPose(town(), target);
    const after = layer.collideCar(facing(pose, 3.5, 6), redHatchback, ONE);
    // A head-on push through the middle: of 6 m/s the red car (1250 kg) loses 1.15 times the share
    // of the mass of the hit car (REQ-068).
    const { mass } = CAR_SHAPES[target.variant] as (typeof CAR_SHAPES)[number];
    expect(after.speed).toBeCloseTo(6 * (1 - (1.15 * mass) / (1250 + mass)), 6);
    expect(layer.simulation.cars).not.toContain(target);
    expect(onWreck.mock.calls[0]?.[0]).toMatchObject({
      kind: "thrown",
      id: target.id,
      speed: 6,
      paint: target.paint,
      // Its crash is the sound of the hit of this player (one crash per hit).
      who: ONE,
    });
    const thrown = Math.hypot(
      onWreck.mock.calls[0]?.[0].vx ?? 0,
      onWreck.mock.calls[0]?.[0].vz ?? 0,
    );
    expect(thrown).toBeCloseTo((1.15 * 6 * 1250) / (1250 + mass), 6);
    picture(layer, 0.01, { x: 0, z: 0 }, camera);
    // The thrown car left the instanced batch and is its own mesh.
    expect(layer.stats).toMatchObject({ wrecks: 1, drawnCars: drawn - 1 });
    const wreck = wreckOf(layer);
    expect(wreck.name).toBe("NPC wreck");
    expect(wreck.position.y).toBeCloseTo(2, 2);
    // Dented by 6 m/s x 0.025 m per m/s = 0.15 m at the impact point.
    const first = largestDent(wreck, target.variant);
    expect(first).toBeGreaterThan(0.12);
    expect(first).toBeLessThanOrEqual(0.15 + 1e-6);
    // The hazard lamps blink.
    const lamps = wreck.geometry.getAttribute("instanceLamps");
    expect([lamps.getY(0), lamps.getZ(0)]).toEqual([1, 1]);
    picture(layer, 0.4, { x: 0, z: 0 }, camera);
    expect([lamps.getY(0), lamps.getZ(0)]).toEqual([0, 0]);
    picture(layer, 0.35, { x: 0, z: 0 }, camera);
    expect([lamps.getY(0), lamps.getZ(0)]).toEqual([1, 1]);
    // It slid away from the player's car, backwards along its lane, and rests.
    for (let i = 0; i < 30; i++) picture(layer, 0.1, { x: 0, z: 0 }, camera);
    const rest = layer.simulation.wrecks[0]?.body;
    if (!rest) throw new Error("no wreck");
    expect(rest.resting).toBe(true);
    expect(wall).toHaveBeenCalled();
    const moved =
      (pose.x - rest.x) * Math.sin(pose.heading) + (pose.z - rest.z) * Math.cos(pose.heading);
    // The way grows with the square of the speed: a heavy van slides less far than a small car.
    expect(moved).toBeGreaterThan(0.1 * thrown ** 2);
    expect([wreck.position.x, wreck.position.z]).toEqual([rest.x, rest.z]);
    // A new crash once it rests again: the dent grows, up to the cap. Hits from 40 km/h
    // knock off the lid at that end, which is there only once, and break the glass.
    const lids = () => {
      const mesh = layer.object3d.getObjectByName("NPC loose parts") as InstancedMesh;
      const long = 0.78 * (CAR_SHAPES[target.variant]?.width ?? 0);
      const [matrix, size, colour] = [new Matrix4(), new Vector3(), new Color()];
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, matrix);
        mesh.getColorAt(i, colour);
        size.setFromMatrixScale(matrix);
        return Math.abs(size.y - long) < 1e-3 && colour.getHex() === target.paint;
      }).filter(Boolean).length;
    };
    const crashAgain = (speed: number) => {
      for (let i = 0; i < 25; i++) picture(layer, 0.1, { x: 0, z: 0 }, camera);
      const box = layer.simulation.wreckBoxes()[0];
      if (!box) throw new Error("no wreck");
      layer.collideCar(facing(box, 3.5, speed), redHatchback, ONE);
      // The next picture shows the dent.
      picture(layer, 0.01, { x: 0, z: 0 }, camera);
    };
    crashAgain(6);
    const second = largestDent(wreck, target.variant);
    expect(second).toBeGreaterThan(first + 0.1);
    expect(lids()).toBe(0);
    for (let i = 0; i < 5; i++) crashAgain(12);
    // The dent, and the end that is crumpled as far as it goes (REQ-082).
    const [shape, design] = [CAR_SHAPES[target.variant], CAR_DESIGNS[target.variant]];
    if (!shape || !design) throw new Error("no type");
    const most = MAX_DENT + mostEnd(shape, design, 0);
    expect(largestDent(wreck, target.variant)).toBeGreaterThan(most - 0.1);
    expect(largestDent(wreck, target.variant)).toBeLessThan(most + 0.1);
    const kinds = onWreck.mock.calls.map(([fx]) => fx.kind);
    expect(lids()).toBe(1);
    expect(kinds.filter((kind) => kind === "hit").length).toBeGreaterThanOrEqual(6);
    expect(kinds).toContain("glass");
    expect(
      onWreck.mock.calls.every(([fx]) => fx.paint === target.paint && fx.id === target.id),
    ).toBe(true);
    // Only the throw and the hits are the player's hit; its glass and panels sound on their own.
    expect(
      onWreck.mock.calls.every(
        ([fx]) => (fx.who === ONE) === (fx.kind === "thrown" || fx.kind === "hit"),
      ),
    ).toBe(true);
    expect(layer.stats.wrecks).toBe(1);
    // At rest and out of view for more than a second: the wreck is gone.
    for (let i = 0; i < 40; i++) picture(layer, 0.1, { x: 0, z: 0 }, camera);
    picture(layer, 0.6, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(1);
    picture(layer, 0.6, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(0);
    expect(layer.object3d.children.map(({ name }) => name)).toEqual(LAYER);
  });

  it("the parts of a parked car lie on the road with those of the traffic (REQ-082)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const bumper = { kind: "bumper", x: 1, y: 1, z: 1, heading: 0, length: 1.7 } as const;
    layer.scatter({ parts: [bumper], body: { vx: 0, vz: 0 }, paint: 0x2d5a96 });
    // Its middle and its two ends.
    expect(layer.stats.looseParts).toBe(3);
  });

  it("forwards a sliding wreck's scrape without denting its mesh", () => {
    const graph = town();
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const layer = createNpcLayer(graph, { heightAt: () => 0, seed: 4, onWreck });
    const camera = above();
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera);
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    const { x, z } = carPose(graph, target);
    const thrown = layer.simulation.throwCar(
      target,
      0,
      {
        ...{ point: [x, z], normal: [-1, 0] },
        ...{ mass: 1250, vx: 0, vz: 0 },
      },
      true,
      ONE,
    );
    if (!thrown) throw new Error("no wreck");
    const { body } = thrown.wreck;
    Object.assign(body, { qx: 0, qy: 0, qz: 1, qw: 0, y: body.halfHeight, vx: 12, vz: 0 });

    picture(layer, 1 / 60, { x: 0, z: 0 }, camera);

    expect(onWreck.mock.calls.map(([fx]) => fx.kind)).toEqual(["thrown", "scrape"]);
    expect(onWreck.mock.calls[1]?.[0]).toMatchObject({
      id: target.id,
      paint: target.paint,
      who: undefined,
    });
    const wreck = wreckOf(layer);
    expect(largestDent(wreck, target.variant)).toBe(0);
  });

  it("pushes a thrown car on a slow touch without a crash (REQ-039)", () => {
    const onCrash = vi.fn();
    const layer = createNpcLayer(town(), {
      heightAt: () => 0,
      seed: 4,
      carRing: NEAR_CARS,
      onCrash,
    });
    const camera = above();
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera);
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    target.speed = 0;
    layer.collideCar(facing(carPose(town(), target), 3.5, 6), redHatchback, ONE);
    for (let i = 0; i < 30; i++) picture(layer, 0.1, { x: 0, z: 0 }, camera);
    const [wreck] = layer.simulation.wrecks;
    const box = layer.simulation.wreckBoxes()[0];
    if (!wreck || !box) throw new Error("no wreck");
    expect(wreck.body.resting).toBe(true);
    const after = layer.collideCar(facing(box, 3.5, 1), redHatchback, ONE);
    expect(onCrash).toHaveBeenCalledTimes(1);
    expect(wreck.body.resting).toBe(false);
    // Up to 1 m/s nothing bounces: both go on at one speed (REQ-068).
    const { mass } = CAR_SHAPES[wreck.variant] as (typeof CAR_SHAPES)[number];
    expect(Math.hypot(wreck.body.vx, wreck.body.vz)).toBeCloseTo(1250 / (1250 + mass), 6);
    expect(after.speed).toBeCloseTo(1250 / (1250 + mass), 6);
  });

  it("throws a car too many only once a wreck rests out of view (REQ-039, REQ-088)", () => {
    const maxWrecks = 6;
    const layer = createNpcLayer(town(), {
      ...{ heightAt: () => 0, seed: 4, carRing: NEAR_CARS, maxWrecks },
      // No driver gets out: a wreck with a driver beside it stays.
      insideFootprint: () => true,
    });
    const camera = above();
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera);
    const hits = layer.simulation.cars.slice(0, maxWrecks + 1);
    /** The red car meets this car, however short it is. */
    const ram = (car: (typeof hits)[number]) => {
      const { length } = CAR_SHAPES[car.variant] as (typeof CAR_SHAPES)[number];
      layer.collideCar(facing(carPose(town(), car), length / 2 + 1.25, 8), redHatchback, ONE);
    };
    for (const car of hits) {
      car.speed = 0;
      ram(car);
    }
    // No room for the seventh thrown car while all others fly: it stops in its lane for 3 s.
    expect(layer.stats.wrecks).toBe(maxWrecks);
    const last = hits[maxWrecks];
    if (!last) throw new Error("no car");
    expect(layer.simulation.cars).toEqual(expect.arrayContaining([last]));
    expect([last.stalled, last.speed]).toEqual([3, 0]);
    // The shadow settings of the batch carry over to new wrecks.
    const batch = instanced(layer.object3d.children)[2];
    expect(layer.object3d.children.slice(4).every((mesh) => !mesh.castShadow)).toBe(true);
    batch?.layers.enable(3);
    if (batch) batch.castShadow = true;
    // The others rest, but in view none of them disappears: it only stalls again.
    for (let i = 0; i < 30; i++) picture(layer, 0.1, { x: 0, z: 0 }, camera);
    ram(last);
    expect(layer.simulation.cars).toContain(last);
    // Nobody looks for a moment: a new crash throws it and drops one of them.
    for (let i = 0; i < 12; i++) picture(layer, 0.1, { x: 0, z: 0 }, camera);
    picture(layer, 0.1, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(maxWrecks);
    ram(last);
    expect(layer.stats.wrecks).toBe(maxWrecks);
    expect(layer.simulation.cars).not.toContain(last);
    picture(layer, 0.01, { x: 0, z: 0 }, camera);
    const thrown = layer.object3d.children.find(
      (mesh) => mesh.name === "NPC wreck" && mesh.castShadow,
    ) as Mesh;
    expect(thrown.receiveShadow).toBe(true);
    expect(thrown.layers.isEnabled(3)).toBe(true);
    // Far away and out of view, the resting wrecks go.
    for (let i = 0; i < 30; i++) picture(layer, 0.1, { x: 5000, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(0);
  });

  it("keeps the bubbles in the picture and off each other (CR-08)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4, canvas: fakeCanvas() });
    const view = camera();
    picture(layer, 1 / 60, { x: 0, z: 0 }, view);
    const [first] = layer.simulation.pedestrians;
    if (!first) throw new Error("no people");
    const people = [1, 2].map((id) => ({ ...first, id, shouting: 1, line: id }));
    vi.spyOn(layer.simulation, "pedestrians", "get").mockReturnValue(people);
    const { x, z } = pedestrianPose(town().walk, first);
    /** The camera looks past them, so they stand near the right edge. */
    view.position.set(x, 3, z + 10);
    view.lookAt(x - 5.2, 3, z);
    view.updateMatrixWorld();
    picture(layer, 0, { x: 0, z: 0 }, view);
    const mesh = layer.object3d.getObjectByName("Speech bubbles") as InstancedMesh;
    expect(mesh.count).toBe(2);
    const [low, high] = [12, 28].map((at) =>
      new Vector3().fromArray(mesh.instanceMatrix.array, at).applyMatrix4(view.matrixWorldInverse),
    ) as [Vector3, Vector3];
    const across = view.projectionMatrix.elements[0];
    const person = new Vector3(x, 1 + BUBBLE_LIFT, z).applyMatrix4(view.matrixWorldInverse);
    // Half of the bubble would be outside at the place of the person.
    expect(((person.x + 0.8) * across) / -person.z).toBeGreaterThan(1);
    for (const one of [low, high]) expect(((one.x + 0.8) * across) / -one.z).toBeCloseTo(0.98, 5);
    // A bubble is 0.6 m high; the second one stands right above the first.
    expect(high.y - low.y).toBeGreaterThan(0.6);
    expect(high.y - low.y).toBeLessThan(0.8);
  });

  it("shows a speech bubble above each person who shouts, in one mesh (REQ-031)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4, canvas: fakeCanvas() });
    const bubbles = layer.object3d.children.find(
      ({ name }) => name === "Speech bubbles",
    ) as InstancedMesh;
    expect(bubbles.name).toBe("Speech bubbles");
    picture(layer, 1 / 60, { x: 0, z: 0 }, above());
    expect([bubbles.count, bubbles.visible, layer.stats.drawnBubbles]).toEqual([0, false, 0]);
    const [person] = layer.simulation.pedestrians;
    if (!person) throw new Error("no people");
    const there = pedestrianPose(town().walk, person);
    const car = { x: there.x, z: there.z - 6, heading: 0, speed: 30 / 3.6 };
    // A camera 20 m from the person, looking at them.
    const near = new PerspectiveCamera(60, 1, 0.1, 500);
    near.position.set(there.x + 20, 8, there.z);
    near.lookAt(there.x, 1, there.z);
    near.updateMatrixWorld();
    picture(layer, 1 / 30, { x: car.x, z: car.z, car }, near);
    expect([bubbles.count, bubbles.visible, layer.stats.drawnBubbles]).toEqual([1, true, 1]);
    const pose = pedestrianPose(town().walk, person);
    const matrix = bubbles.instanceMatrix.array;
    expect([matrix[12], matrix[14]]).toEqual([Math.fround(pose.x), Math.fround(pose.z)]);
    expect(matrix[13]).toBeCloseTo(1 + BUBBLE_LIFT, 6);
    expect(bubbles.geometry.getAttribute("bubbleRow").getX(0)).toBe(person.line);
    // Out of view, no bubble is drawn.
    picture(layer, 1 / 30, { x: car.x, z: car.z }, away());
    expect(layer.stats.drawnBubbles).toBe(0);
    // Without a canvas there are no bubbles.
    const plain = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    picture(plain, 1 / 30, { x: car.x, z: car.z, car }, near);
    expect(plain.object3d.children.map(({ name }) => name)).toEqual(LAYER);
    expect(plain.stats.drawnBubbles).toBe(0);
  });

  it("draws its cars and a hit car once unseen while the game loads (REQ-073)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    const names = () => layer.object3d.children.map(({ name }) => name);
    const cars = instanced(layer.object3d.children).slice(0, 2);
    const before = names();
    expect(countOf(cars)).toBe(0);
    const undo = layer.rehearse();
    expect(cars.map(({ count, visible }) => [count, visible])).toEqual([
      [1, true],
      [1, true],
    ]);
    expect(names()).toEqual([...before, "NPC wreck"]);
    undo();
    expect([countOf(cars), names()]).toEqual([0, before]);
  });

  it("goes without a trace when it broke, and a new one takes over (REQ-080)", () => {
    const life = createStreetLife(
      parseStreetLife({ parkedCars: [[0, 0, 0]] }),
      { terrain: () => 0 },
      fakeCanvas(),
    );
    const parked = life.carHost?.meshes.map(({ mesh }) => mesh) ?? [];
    const heightAt = () => 0;
    const freed: string[] = [];
    const watch = ({ name, geometry, material }: Mesh<BufferGeometry, Material>) => {
      geometry.addEventListener("dispose", () => freed.push(name));
      material.addEventListener("dispose", () => freed.push(name));
    };
    const drawn = () => countOf(parked);
    const options = { heightAt, seed: 4, canvas: fakeCanvas() as unknown as BubbleCanvas };
    const layer = createNpcLayer(town(), { ...options, carHost: life.carHost });
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera());
    expect(drawn()).toBeGreaterThan(1);
    const meshes = [...layer.object3d.children, ...parked] as Mesh<BufferGeometry, Material>[];
    const names = layer.object3d.children.map(({ name }) => name);
    meshes.forEach(watch);
    layer.dispose();
    life.updateView({ x: 0, z: 0 });
    // The parked car is drawn as before, and its meshes stay.
    expect(drawn()).toBe(1);
    expect(names).toContain("Speech bubbles");
    expect(freed.sort()).toEqual([...names, ...names].sort());
    const next = createNpcLayer(town(), { ...options, carHost: life.carHost });
    picture(next, 1 / 60, { x: 0, z: 0 }, camera());
    expect(drawn()).toBeGreaterThan(1);
  });

  it("loads the road graph next to the page", async () => {
    const body = {
      format: 1,
      unit: 0.1,
      nodes: { id: [], xz: [] },
      lanes: [],
      walk: { xz: [], e: [] },
    };
    const fetchFile = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body))));
    const url = new URL("https://example.org/world/roadgraph.json");
    const graph = await loadRoadGraph(url, fetchFile);
    expect(graph.lanes).toEqual([]);
    expect(fetchFile).toHaveBeenCalledWith(url);
    const gone = () => Promise.reject(new Error("HTTP 404"));
    await expect(loadRoadGraph(url, gone)).rejects.toThrow("HTTP 404");
  });
});

it("draws a pedestrian with a stale clothing index using the black fallback", () => {
  const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
  const view = { x: 0, z: 0 };
  const camera = above();
  picture(layer, 1 / 60, view, camera);
  const person = layer.simulation.pedestrians[0];
  if (!person) throw new Error("Missing pedestrian");
  vi.spyOn(layer.simulation, "pedestrians", "get").mockReturnValue([
    { ...person, look: -1 },
    ...layer.simulation.pedestrians.slice(1),
  ]);
  picture(layer, 1 / 60, view, camera);
  const people = instanced(layer.object3d.children)[2];
  expect(people?.count).toBe(100);
  const geometry = people?.geometry as BufferGeometry | undefined;
  const tops = geometry?.getAttribute("instanceTop");
  expect([tops?.getX(0), tops?.getY(0), tops?.getZ(0)]).toEqual([0, 0, 0]);
});
