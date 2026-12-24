// SPDX-License-Identifier: GPL-3.0-or-later
import { InstancedBufferAttribute, InstancedMesh, Mesh, PerspectiveCamera, ShaderLib } from "three";
import type { BufferGeometry, Material, Object3D, WebGLProgramParametersWithUniforms } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CRASH_SPEED,
  createNpcLayer,
  loadRoadGraph,
  type NpcCrash,
  type WreckFx,
} from "../../../src/npc";
import { MAX_WRECKS } from "../../../src/npc/wrecks";
import { BUBBLE_LIFT } from "../../../src/npc/bubbles";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { fakeCanvas } from "../street/fakeCanvas";
import { HAZARD_ON, HAZARD_OFF, bumperPiece, createWreckGeometry } from "../../../src/npc/look";
import { carPose } from "../../../src/npc/traffic";
import { MAX_DENT } from "../../../src/npc/wreck";
import { town } from "./fixtures";

function compileBoth(material: Material | undefined, base: "standard" | "depth") {
  const source = ShaderLib[base];
  const shader = {
    vertexShader: source.vertexShader,
    fragmentShader: source.fragmentShader,
    uniforms: {},
  } as unknown as WebGLProgramParametersWithUniforms;
  material?.onBeforeCompile(shader, {} as never);
  return shader;
}

function compile(material: Material | undefined, base: "standard" | "depth") {
  return compileBoth(material, base).vertexShader;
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
function largestDent(mesh: Mesh, variant: number, paint: number) {
  const { geometry, pieces } = createWreckGeometry(variant, paint);
  const rest = geometry.getAttribute("position").array;
  const now = mesh.geometry.getAttribute("position").array;
  let largest = 0;
  for (let i = 0; i < rest.length; i += 3) {
    if ((pieces[i / 3] ?? 0) >= bumperPiece(0)) continue;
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
const LAYER = ["NPC cars", "NPC people", "NPC loose parts", "NPC skid marks", "NPC steam"];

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
  it("draws all cars in one instanced mesh and all people in another", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    const { children } = layer.object3d;
    expect(children.map(({ name }) => name)).toEqual(LAYER);
    const meshes = children.slice(0, 2);
    expect(meshes.every((mesh) => mesh instanceof InstancedMesh)).toBe(true);
    expect(children.every((mesh) => !mesh.castShadow && !mesh.frustumCulled)).toBe(true);
    layer.update(1 / 60, { x: 0, z: 0 }, camera());
    const [cars, people] = instanced(meshes);
    expect(cars?.count).toBeGreaterThan(0);
    expect(people?.count).toBeGreaterThan(0);
    expect(layer.stats.cars).toBe(10);
    expect(layer.stats.pedestrians).toBe(100);
    expect(layer.stats.drawnCars).toBe(cars?.count);
    expect(layer.stats.stepMs).toBeGreaterThanOrEqual(0);
    // Instances stand on the ground from heightAt.
    expect(cars?.instanceMatrix.array[13]).toBe(1);
  });

  it("uploads only the cars and people that are drawn, and nothing in an empty view (REQ-073)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    const meshes = instanced(layer.object3d.children.slice(0, 2)) as InstancedMesh[];
    const attributesOf = (mesh: InstancedMesh) => [
      mesh.instanceMatrix,
      ...Object.values(mesh.geometry.attributes).filter(
        (attribute) => attribute instanceof InstancedBufferAttribute,
      ),
    ];
    layer.update(1 / 60, { x: 0, z: 0 }, camera());
    for (const mesh of meshes) {
      expect(attributesOf(mesh).length).toBeGreaterThan(2);
      for (const { itemSize, updateRanges } of attributesOf(mesh)) {
        expect(updateRanges).toEqual([{ start: 0, count: mesh.count * itemSize }]);
      }
    }
    const versions = () => meshes.flatMap((mesh) => attributesOf(mesh).map((a) => a.version));
    const before = versions();
    layer.update(1 / 60, { x: 0, z: 0 }, away());
    expect(meshes.map(({ count }) => count)).toEqual([0, 0]);
    expect(versions()).toEqual(before);
  });

  it("gives each patched material its own shader program", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0 });
    const [cars, people] = instanced(layer.object3d.children);
    const keys = [
      (cars?.material as Material).customProgramCacheKey(),
      cars?.customDepthMaterial?.customProgramCacheKey(),
      (people?.material as Material).customProgramCacheKey(),
      people?.customDepthMaterial?.customProgramCacheKey(),
    ];
    expect(keys).toEqual(["NPC cars", "NPC cars depth", "NPC people", "NPC people depth"]);
  });

  it("patches the shaders to pick the body shape, the paint and the walk swing", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0 });
    const [cars, people] = instanced(layer.object3d.children);
    const car = compile(cars?.material as Material, "standard");
    expect(car).toContain("attribute float instanceVariant;");
    expect(car).toContain("vColor.rgb = mix(vColor.rgb, instancePaint, paint);");
    expect(car).toContain("if (abs(variant - instanceVariant) > 0.5) transformed = vec3(0.0);");
    const carDepth = compile(cars?.customDepthMaterial, "depth");
    expect(carDepth).toContain(
      "if (abs(variant - instanceVariant) > 0.5) transformed = vec3(0.0);",
    );
    const person = compile(people?.material as Material, "standard");
    expect(person).toContain("attribute vec3 instanceWalk;");
    // REQ-028: the right arm rises for a wave.
    expect(person).toContain("if (limb > 3.5) return 0.8 * swing - instanceWalk.z;");
    expect(person).toContain("transformed = npcSwing(transformed);");
    expect(person).toContain("objectNormal = npcSwingNormal(objectNormal);");
    expect(person).toContain("vColor.rgb = npcColour();");
    expect(compile(people?.customDepthMaterial, "depth")).toContain(
      "transformed = npcSwing(transformed);",
    );
  });

  it("reports crashes of the player's car and blocks the walker", () => {
    const onCrash = vi.fn<(crash: NpcCrash) => void>();
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4, onCrash });
    layer.update(1 / 60, { x: 0, z: 0 }, camera());
    const [box] = layer.simulation.carBoxes();
    const id = layer.simulation.cars[0]?.id;
    if (!box) throw new Error("no car");
    const x = box.x + 3.5 * Math.sin(box.heading);
    const z = box.z + 3.5 * Math.cos(box.heading);
    const car = layer.collideCar({ x, z, heading: box.heading + Math.PI, speed: 8, steerAngle: 0 });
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
    layer.collideCar({ x: 9999, z: 9999, heading: 0, speed: 8 });
    expect(onCrash).toHaveBeenCalledTimes(1);
    // A touch below the crash speed is no crash.
    const [, other] = layer.simulation.carBoxes();
    const standing = layer.simulation.cars[1];
    if (!other || !standing) throw new Error("no second car");
    standing.speed = 0;
    layer.collideCar({
      x: other.x + 3.5 * Math.sin(other.heading),
      z: other.z + 3.5 * Math.cos(other.heading),
      heading: other.heading + Math.PI,
      speed: 0.3,
    });
    expect(onCrash).toHaveBeenCalledTimes(1);
    // Below the 5 km/h contact threshold, there is no crash either.
    expect(CRASH_SPEED).toBe(5 / 3.6);
    const [, , third] = layer.simulation.carBoxes();
    const slow = layer.simulation.cars[2];
    if (!third || !slow) throw new Error("no third car");
    slow.speed = 0;
    layer.collideCar({
      x: third.x + 3.5 * Math.sin(third.heading),
      z: third.z + 3.5 * Math.cos(third.heading),
      heading: third.heading + Math.PI,
      speed: 1.38,
    });
    expect(onCrash).toHaveBeenCalledTimes(1);
    expect(layer.stats.wrecks).toBe(1);
    expect(layer.blockWalker(box.x, box.z, 0.3)).not.toEqual({ x: box.x, z: box.z });
    // Without a crash hook a crash is still resolved.
    const quiet = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    quiet.update(1 / 60, { x: 0, z: 0 }, camera());
    expect(quiet.collideCar({ x, z, heading: box.heading + Math.PI, speed: 8 }).speed).toBeLessThan(
      8,
    );
  });

  it("shows the NPC states and events, and raises the alarm after a crash (REQ-028)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    layer.update(1 / 60, { x: 0, z: 0 }, camera());
    expect(layer.stats.states.cars).toHaveLength(layer.stats.cars);
    expect(layer.stats.states.pedestrians).toHaveLength(layer.stats.pedestrians);
    expect(layer.stats.events).toEqual([]);
    const alarm = vi.spyOn(layer.simulation, "alarm");
    const [box] = layer.simulation.carBoxes();
    if (!box) throw new Error("no car");
    const x = box.x + 3.5 * Math.sin(box.heading);
    const z = box.z + 3.5 * Math.cos(box.heading);
    layer.collideCar({ x, z, heading: box.heading + Math.PI, speed: 8 });
    expect(alarm).toHaveBeenCalledTimes(1);
    const [ax, az] = alarm.mock.calls[0] ?? [];
    expect(Math.hypot((ax ?? 0) - x, (az ?? 0) - z)).toBeLessThan(5);
    // A touch is no crash and raises no alarm.
    layer.collideCar({ x: 9999, z: 9999, heading: 0, speed: 8 });
    expect(alarm).toHaveBeenCalledTimes(1);
  });

  it("raises the right arm of a person who greets the walker (REQ-028)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const view = above();
    layer.update(1 / 60, { x: 0, z: 0 }, view);
    const people = layer.object3d.children[1] as InstancedMesh;
    const walks = people.geometry.getAttribute("instanceWalk");
    const raised = () => Array.from({ length: people.count }, (_, i) => walks.getZ(i));
    expect(Math.max(...raised())).toBe(0);
    const person = layer.simulation.states().pedestrians[0];
    if (!person) throw new Error("no person");
    const walker = { x: person.x + 1, z: person.z };
    for (let i = 0; i < 20; i++) layer.update(1 / 30, { x: 0, z: 0, walker }, view);
    expect(Math.max(...raised())).toBeGreaterThan(0.5);
    // While greeting, the legs stand still.
    const index = raised().findIndex((value) => value > 0.5);
    expect(walks.getY(index)).toBe(0);
  });

  it("reports one crash per contact and a new one after 1 s without contact", () => {
    const onCrash = vi.fn();
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4, onCrash });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    target.speed = 0;
    const pose = carPose(town(), target);
    // A touch below CRASH_SPEED is no crash: the car stays in its lane and the player keeps
    // the speed the contact leaves.
    const touch = layer.collideCar(facing(pose, 3.5, CRASH_SPEED - 0.1));
    expect(onCrash).not.toHaveBeenCalled();
    expect(layer.simulation.cars).toContain(target);
    expect(touch.speed).toBeCloseTo(0, 6);
    layer.update(1, { x: 0, z: 0 }, camera);
    // The first crash throws the car; later contacts hit it where it lies now.
    const ram = () => layer.collideCar(facing(layer.simulation.wreckBoxes()[0] ?? pose, 3.5, 8));
    ram();
    expect(layer.simulation.wrecks).toHaveLength(1);
    // Two contact checks in one frame, and a contact again 0.5 s later: one crash.
    ram();
    layer.update(0.5, { x: 0, z: 0 }, camera);
    ram();
    expect(onCrash).toHaveBeenCalledTimes(1);
    // 0.9 s since the last contact: still the same contact.
    layer.update(0.9, { x: 0, z: 0 }, camera);
    ram();
    expect(onCrash).toHaveBeenCalledTimes(1);
    // 1 s clear: a new crash.
    layer.update(1, { x: 0, z: 0 }, camera);
    ram();
    expect(onCrash).toHaveBeenCalledTimes(2);
  });

  it("throws a hit car off its lane as a dented wreck with blinking hazard lights (REQ-039)", () => {
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const wall = vi.fn(() => undefined);
    const layer = createNpcLayer(town(), { heightAt: () => 2, seed: 4, onWreck, wall });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const drawn = layer.stats.drawnCars;
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    // Standing, so that the impact speed is the player's speed alone.
    target.speed = 0;
    const pose = carPose(town(), target);
    const after = layer.collideCar(facing(pose, 3.5, 6));
    // A head-on push through the middle: of 6 m/s the red car (1250 kg) loses 1.15 times the share
    // of the mass of the hit car (1200 kg), so it keeps 2.62 m/s (REQ-068).
    expect(after.speed).toBeCloseTo(6 * (1 - (1.15 * 1200) / 2450), 6);
    expect(layer.simulation.cars).not.toContain(target);
    expect(onWreck.mock.calls[0]?.[0]).toMatchObject({
      kind: "thrown",
      id: target.id,
      speed: 6,
      paint: target.paint,
      // Its crash is the sound of the player's hit (one crash per hit).
      byPlayer: true,
    });
    expect(
      Math.hypot(onWreck.mock.calls[0]?.[0].vx ?? 0, onWreck.mock.calls[0]?.[0].vz ?? 0),
    ).toBeCloseTo((1.15 * 6 * 1250) / 2450, 6);
    layer.update(0.01, { x: 0, z: 0 }, camera);
    // The thrown car left the instanced batch and is its own mesh.
    expect(layer.stats).toMatchObject({ wrecks: 1, drawnCars: drawn - 1 });
    const wreck = wreckOf(layer);
    expect(wreck.name).toBe("NPC wreck");
    expect(wreck.position.y).toBeCloseTo(2, 2);
    // Dented by 6 m/s x 0.025 m per m/s = 0.15 m at the impact point.
    const first = largestDent(wreck, target.variant, target.paint);
    expect(first).toBeGreaterThan(0.12);
    expect(first).toBeLessThanOrEqual(0.15 + 1e-6);
    // The hazard lamps blink.
    const lamps = createWreckGeometry(target.variant, target.paint).hazard;
    const lamp = () =>
      Array.from(
        wreck.geometry.getAttribute("color").array.slice(lamps.start * 3, lamps.start * 3 + 3),
      );
    expect(lamp()).toEqual(HAZARD_ON.map(Math.fround));
    layer.update(0.4, { x: 0, z: 0 }, camera);
    expect(lamp()).toEqual(HAZARD_OFF.map(Math.fround));
    layer.update(0.35, { x: 0, z: 0 }, camera);
    expect(lamp()).toEqual(HAZARD_ON.map(Math.fround));
    // It slid away from the player's car, backwards along its lane, and rests.
    for (let i = 0; i < 30; i++) layer.update(0.1, { x: 0, z: 0 }, camera);
    const rest = layer.simulation.wrecks[0]?.body;
    if (!rest) throw new Error("no wreck");
    expect(rest.resting).toBe(true);
    expect(wall).toHaveBeenCalled();
    const moved =
      (pose.x - rest.x) * Math.sin(pose.heading) + (pose.z - rest.z) * Math.cos(pose.heading);
    expect(moved).toBeGreaterThan(1);
    expect([wreck.position.x, wreck.position.z]).toEqual([rest.x, rest.z]);
    // A new crash once it rests again: the dent grows, up to the cap. Hits from 40 km/h
    // knock off at most two panels and break the glass.
    const crashAgain = (speed: number) => {
      for (let i = 0; i < 25; i++) layer.update(0.1, { x: 0, z: 0 }, camera);
      const box = layer.simulation.wreckBoxes()[0];
      if (!box) throw new Error("no wreck");
      layer.collideCar(facing(box, 3.5, speed));
    };
    crashAgain(6);
    const second = largestDent(wreck, target.variant, target.paint);
    expect(second).toBeGreaterThan(first + 0.1);
    expect(onWreck.mock.calls.map(([fx]) => fx.kind)).not.toContain("panel");
    for (let i = 0; i < 5; i++) crashAgain(12);
    expect(largestDent(wreck, target.variant, target.paint)).toBeCloseTo(MAX_DENT, 5);
    const kinds = onWreck.mock.calls.map(([fx]) => fx.kind);
    expect(kinds.filter((kind) => kind === "panel")).toHaveLength(2);
    expect(kinds.filter((kind) => kind === "hit").length).toBeGreaterThanOrEqual(6);
    expect(kinds).toContain("glass");
    expect(
      onWreck.mock.calls.every(([fx]) => fx.paint === target.paint && fx.id === target.id),
    ).toBe(true);
    // Only the throw and the hits are the player's hit; its glass and panels sound on their own.
    expect(
      onWreck.mock.calls.every(
        ([fx]) => fx.byPlayer === (fx.kind === "thrown" || fx.kind === "hit"),
      ),
    ).toBe(true);
    expect(layer.stats.wrecks).toBe(1);
    // At rest and out of view for more than a second: the wreck is gone.
    for (let i = 0; i < 40; i++) layer.update(0.1, { x: 0, z: 0 }, camera);
    layer.update(0.6, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(1);
    layer.update(0.6, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(0);
    expect(layer.object3d.children.map(({ name }) => name)).toEqual(LAYER);
  });

  it("forwards a sliding wreck's scrape without denting its mesh", () => {
    const graph = town();
    const onWreck = vi.fn<(fx: WreckFx) => void>();
    const layer = createNpcLayer(graph, { heightAt: () => 0, seed: 4, onWreck });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    const { x, z } = carPose(graph, target);
    const thrown = layer.simulation.throwCar(target, 0, {
      ...{ point: [x, z], normal: [-1, 0] },
      ...{ mass: 1250, vx: 0, vz: 0 },
    });
    if (!thrown) throw new Error("no wreck");
    const { body } = thrown.wreck;
    Object.assign(body, { qx: 0, qy: 0, qz: 1, qw: 0, y: body.halfHeight, vx: 12, vz: 0 });

    layer.update(1 / 60, { x: 0, z: 0 }, camera);

    expect(onWreck.mock.calls.map(([fx]) => fx.kind)).toEqual(["thrown", "scrape"]);
    expect(onWreck.mock.calls[1]?.[0]).toMatchObject({
      id: target.id,
      paint: target.paint,
      byPlayer: false,
    });
    const wreck = wreckOf(layer);
    expect(largestDent(wreck, target.variant, target.paint)).toBe(0);
  });

  it("pushes a thrown car on a slow touch without a crash (REQ-039)", () => {
    const onCrash = vi.fn();
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4, onCrash });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    target.speed = 0;
    layer.collideCar(facing(carPose(town(), target), 3.5, 6));
    for (let i = 0; i < 30; i++) layer.update(0.1, { x: 0, z: 0 }, camera);
    const [wreck] = layer.simulation.wrecks;
    const box = layer.simulation.wreckBoxes()[0];
    if (!wreck || !box) throw new Error("no wreck");
    expect(wreck.body.resting).toBe(true);
    const after = layer.collideCar(facing(box, 3.5, 1));
    expect(onCrash).toHaveBeenCalledTimes(1);
    expect(wreck.body.resting).toBe(false);
    // Up to 1 m/s nothing bounces: both go on at one speed (REQ-068).
    expect(Math.hypot(wreck.body.vx, wreck.body.vz)).toBeCloseTo(1250 / 2450, 6);
    expect(after.speed).toBeCloseTo(1250 / 2450, 6);
  });

  it("keeps at most MAX_WRECKS thrown cars and makes room once one rests (REQ-039)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const hits = layer.simulation.cars.slice(0, MAX_WRECKS + 1);
    for (const car of hits) {
      car.speed = 0;
      layer.collideCar(facing(carPose(town(), car), 3.5, 8));
    }
    // No room for the seventh thrown car while all others fly: it stops in its lane for 3 s.
    expect(layer.stats.wrecks).toBe(MAX_WRECKS);
    const last = hits[MAX_WRECKS];
    if (!last) throw new Error("no car");
    expect(layer.simulation.cars).toEqual(expect.arrayContaining([last]));
    expect([last.stalled, last.speed]).toEqual([3, 0]);
    // The shadow settings of the batch carry over to new wrecks.
    const [batch] = instanced(layer.object3d.children);
    expect(layer.object3d.children.slice(2).every((mesh) => !mesh.castShadow)).toBe(true);
    batch?.layers.enable(3);
    if (batch) batch.castShadow = true;
    // Once the others rest, a new crash throws it and drops a resting wreck.
    for (let i = 0; i < 30; i++) layer.update(0.1, { x: 0, z: 0 }, camera);
    layer.collideCar(facing(carPose(town(), last), 3.5, 8));
    expect(layer.stats.wrecks).toBe(MAX_WRECKS);
    expect(layer.simulation.cars).not.toContain(last);
    layer.update(0.01, { x: 0, z: 0 }, camera);
    const thrown = layer.object3d.children.find(
      (mesh) => mesh.name === "NPC wreck" && mesh.castShadow,
    ) as Mesh;
    expect(thrown.receiveShadow).toBe(true);
    expect(thrown.layers.isEnabled(3)).toBe(true);
    // Far away and out of view, the resting wrecks go.
    for (let i = 0; i < 30; i++) layer.update(0.1, { x: 5000, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(0);
  });

  it("lets hazard lamps glow through the wreck material", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    layer.update(1 / 60, { x: 0, z: 0 }, above());
    const [box] = layer.simulation.carBoxes();
    if (!box) throw new Error("no car");
    layer.collideCar({
      x: box.x + 3.5 * Math.sin(box.heading),
      z: box.z + 3.5 * Math.cos(box.heading),
      heading: box.heading + Math.PI,
      speed: 8,
    });
    const wreck = wreckOf(layer);
    const material = wreck.material as Material;
    expect(material.customProgramCacheKey()).toBe("NPC wreck");
    const { fragmentShader } = compileBoth(material, "standard");
    // Lamp colours above 1 keep their amber hue in the diffuse part and glow.
    expect(fragmentShader).toContain(
      "diffuseColor.rgb /= max(1.0, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));",
    );
    expect(fragmentShader).toContain(
      "totalEmissiveRadiance += step(2.0, vColor.r) * 0.1 * vColor.rgb;",
    );
  });

  it("shows a speech bubble above each person who shouts, in one mesh (REQ-031)", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4, canvas: fakeCanvas() });
    const bubbles = layer.object3d.children.find(
      ({ name }) => name === "Speech bubbles",
    ) as InstancedMesh;
    expect(bubbles.name).toBe("Speech bubbles");
    layer.update(1 / 60, { x: 0, z: 0 }, above());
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
    layer.update(1 / 30, { x: car.x, z: car.z, car }, near);
    expect([bubbles.count, bubbles.visible, layer.stats.drawnBubbles]).toEqual([1, true, 1]);
    const pose = pedestrianPose(town().walk, person);
    const matrix = bubbles.instanceMatrix.array;
    expect([matrix[12], matrix[14]]).toEqual([Math.fround(pose.x), Math.fround(pose.z)]);
    expect(matrix[13]).toBeCloseTo(1 + BUBBLE_LIFT, 6);
    expect(bubbles.geometry.getAttribute("bubbleRow").getX(0)).toBe(person.line);
    // Out of view, no bubble is drawn.
    layer.update(1 / 30, { x: car.x, z: car.z }, away());
    expect(layer.stats.drawnBubbles).toBe(0);
    // Without a canvas there are no bubbles.
    const plain = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
    plain.update(1 / 30, { x: car.x, z: car.z, car }, near);
    expect(plain.object3d.children.map(({ name }) => name)).toEqual(LAYER);
    expect(plain.stats.drawnBubbles).toBe(0);
  });

  it("loads the road graph next to the page", async () => {
    const body = {
      format: 1,
      unit: 0.1,
      nodes: { id: [], xz: [] },
      lanes: [],
      walk: { xz: [], e: [] },
    };
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body))));
    vi.stubGlobal("fetch", fetch);
    const graph = await loadRoadGraph(new URL("https://example.org/world/roadgraph.json"));
    expect(graph.lanes).toEqual([]);
    expect(fetch).toHaveBeenCalledWith(new URL("https://example.org/world/roadgraph.json"));
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("", { status: 404 }))),
    );
    await expect(loadRoadGraph(new URL("https://example.org/x.json"))).rejects.toThrow(
      "Could not load /x.json (HTTP 404).",
    );
  });
});

it("draws an unchanged car footprint in black if its car record has already gone", () => {
  const layer = createNpcLayer(town(), {
    heightAt: () => 1,
    seed: 4,
    carRing: { min: 10000, max: 10001, despawn: 10002, target: 1 },
  });
  // A draw can consume a snapshot of boxes independently of the current list of traffic cars.
  vi.spyOn(layer.simulation, "carBoxes").mockReturnValue([
    { x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1, speed: 0 },
  ]);
  layer.update(0, { x: 0, z: 0 }, above());
  const [cars] = instanced(layer.object3d.children);
  expect(cars?.count).toBe(1);
  const geometry = cars?.geometry as BufferGeometry | undefined;
  expect(geometry?.getAttribute("instanceVariant").getX(0)).toBe(0);
  const paints = geometry?.getAttribute("instancePaint");
  expect([paints?.getX(0), paints?.getY(0), paints?.getZ(0)]).toEqual([0, 0, 0]);
});

it("draws a pedestrian with a stale clothing index using the black fallback", () => {
  const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4 });
  const view = { x: 0, z: 0 };
  const camera = above();
  layer.update(1 / 60, view, camera);
  const person = layer.simulation.pedestrians[0];
  if (!person) throw new Error("Missing pedestrian");
  vi.spyOn(layer.simulation, "pedestrians", "get").mockReturnValue([
    { ...person, look: -1 },
    ...layer.simulation.pedestrians.slice(1),
  ]);
  layer.update(1 / 60, view, camera);
  const [, people] = instanced(layer.object3d.children);
  expect(people?.count).toBe(100);
  const geometry = people?.geometry as BufferGeometry | undefined;
  const tops = geometry?.getAttribute("instanceTop");
  expect([tops?.getX(0), tops?.getY(0), tops?.getZ(0)]).toEqual([0, 0, 0]);
});
