// SPDX-License-Identifier: GPL-3.0-or-later
import { InstancedMesh, Mesh, PerspectiveCamera, ShaderLib } from "three";
import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CRASH_SPEED, createNpcLayer, loadRoadGraph } from "../../../src/npc";
import { BUBBLE_LIFT } from "../../../src/npc/bubbles";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { fakeCanvas } from "../street/fakeCanvas";
import { HAZARD_ON, HAZARD_OFF, createWreckGeometry } from "../../../src/npc/look";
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
  material?.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

function compile(material: Material | undefined, base: "standard" | "depth") {
  return compileBoth(material, base).vertexShader;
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

/** Largest distance of a vertex from its place on the undamaged body. */
function largestDent(mesh: Mesh, variant: number, paint: number) {
  const rest = createWreckGeometry(variant, paint).geometry.getAttribute("position").array;
  const now = mesh.geometry.getAttribute("position").array;
  let largest = 0;
  for (let i = 0; i < rest.length; i += 3) {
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
    const meshes = layer.object3d.children;
    expect(meshes).toHaveLength(2);
    expect(meshes.every((mesh) => mesh instanceof InstancedMesh)).toBe(true);
    expect(meshes.map(({ name }) => name)).toEqual(["NPC cars", "NPC people"]);
    expect(meshes.every((mesh) => !mesh.castShadow && !mesh.frustumCulled)).toBe(true);
    layer.update(1 / 60, { x: 0, z: 0 }, camera());
    const [cars, people] = meshes as InstancedMesh[];
    expect(cars?.count).toBeGreaterThan(0);
    expect(people?.count).toBeGreaterThan(0);
    expect(layer.stats.cars).toBe(10);
    expect(layer.stats.pedestrians).toBe(16);
    expect(layer.stats.drawnCars).toBe(cars?.count);
    expect(layer.stats.stepMs).toBeGreaterThanOrEqual(0);
    // Instances stand on the ground from heightAt.
    expect(cars?.instanceMatrix.array[13]).toBe(1);
  });

  it("gives each patched material its own shader program", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0 });
    const [cars, people] = layer.object3d.children as InstancedMesh[];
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
    const [cars, people] = layer.object3d.children as InstancedMesh[];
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
    const onCrash = vi.fn();
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4, onCrash });
    layer.update(1 / 60, { x: 0, z: 0 }, camera());
    const [box] = layer.simulation.carBoxes();
    if (!box) throw new Error("no car");
    const x = box.x + 3.5 * Math.sin(box.heading);
    const z = box.z + 3.5 * Math.cos(box.heading);
    const car = layer.collideCar({ x, z, heading: box.heading + Math.PI, speed: 8, steerAngle: 0 });
    expect(car.steerAngle).toBe(0);
    expect(onCrash).toHaveBeenCalledTimes(1);
    const crash = onCrash.mock.calls[0]?.[0];
    expect(crash.kind).toBe("car");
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
    // Below the 2 m/s the player's damage model counts, there is no crash either.
    expect(CRASH_SPEED).toBe(2);
    const [, , third] = layer.simulation.carBoxes();
    const slow = layer.simulation.cars[2];
    if (!third || !slow) throw new Error("no third car");
    slow.speed = 0;
    layer.collideCar({
      x: third.x + 3.5 * Math.sin(third.heading),
      z: third.z + 3.5 * Math.cos(third.heading),
      heading: third.heading + Math.PI,
      speed: 1.9,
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
    const ram = () =>
      layer.collideCar({
        x: pose.x + 3.5 * Math.sin(pose.heading),
        z: pose.z + 3.5 * Math.cos(pose.heading),
        heading: pose.heading + Math.PI,
        speed: 8,
      });
    ram();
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

  it("turns a hit car into a dented wreck with blinking hazard lights", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 2, seed: 4 });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const drawn = layer.stats.drawnCars;
    const target = layer.simulation.cars[0];
    if (!target) throw new Error("no car");
    // Standing, so that the impact speed is the player's speed alone.
    target.speed = 0;
    const pose = carPose(town(), target);
    const front = (gap: number, speed: number) => ({
      x: pose.x + gap * Math.sin(pose.heading),
      z: pose.z + gap * Math.cos(pose.heading),
      heading: pose.heading + Math.PI,
      speed,
    });
    layer.collideCar(front(3.5, 6));
    expect(target.stalled).toBe(Infinity);
    layer.update(0.01, { x: 0, z: 0 }, camera);
    // The hit car left the instanced batch and is its own mesh, where the car stands.
    expect(layer.stats).toMatchObject({ wrecks: 1, drawnCars: drawn - 1 });
    const wreck = layer.object3d.children[2] as Mesh;
    expect(wreck.name).toBe("NPC wreck");
    expect(wreck.position.toArray()).toEqual([pose.x, 2, pose.z]);
    expect(wreck.rotation.y).toBeCloseTo(pose.heading, 6);
    // Dented by 6 m/s x 0.025 m per m/s = 0.15 m at the impact point.
    const first = largestDent(wreck, target.variant, target.paint);
    expect(first).toBeGreaterThan(0.12);
    expect(first).toBeLessThanOrEqual(0.15 + 1e-6);
    // The wreck stays put with its hazard lamps blinking.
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
    expect(carPose(town(), target)).toEqual(pose);
    // A new crash after 1 s without contact: the dent grows, up to the cap.
    const crashAgain = (speed: number) => {
      layer.update(1, { x: 0, z: 0 }, camera);
      layer.collideCar(front(3.5, speed));
    };
    crashAgain(6);
    const second = largestDent(wreck, target.variant, target.paint);
    expect(second).toBeGreaterThan(first + 0.1);
    for (let i = 0; i < 5; i++) crashAgain(12);
    expect(largestDent(wreck, target.variant, target.paint)).toBeCloseTo(MAX_DENT, 5);
    expect(layer.stats.wrecks).toBe(1);
    expect(carPose(town(), target)).toEqual(pose);
    // Out of view for more than a second: the wreck and its car are gone.
    layer.update(0.6, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(1);
    layer.update(0.6, { x: 0, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(0);
    expect(layer.object3d.children).toHaveLength(2);
    expect(layer.simulation.cars).not.toContain(target);
  });

  it("keeps at most two wrecks and drops a wreck whose car left the ring", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const camera = above();
    layer.update(1 / 60, { x: 0, z: 0 }, camera);
    const hits = layer.simulation.cars.slice(0, 3);
    for (const car of hits) {
      const pose = carPose(town(), car);
      layer.collideCar({
        x: pose.x + 3.5 * Math.sin(pose.heading),
        z: pose.z + 3.5 * Math.cos(pose.heading),
        heading: pose.heading + Math.PI,
        speed: 8,
      });
    }
    // The third crash takes the oldest wreck (all are in view) and its car off the road.
    expect(layer.stats.wrecks).toBe(2);
    expect(hits.map((car) => car.stalled)).toEqual([Infinity, Infinity, Infinity]);
    expect(layer.simulation.cars).not.toContain(hits[0]);
    expect(layer.simulation.cars).toContain(hits[1]);
    expect(layer.simulation.cars).toContain(hits[2]);
    // The shadow settings of the batch carry over to new wrecks.
    const [batch] = layer.object3d.children as InstancedMesh[];
    expect(layer.object3d.children.slice(2).every((mesh) => !mesh.castShadow)).toBe(true);
    batch?.layers.enable(3);
    if (batch) batch.castShadow = true;
    // The player drives far away and the camera no longer sees the town: the ring drops
    // the cars, so their wrecks go too.
    layer.update(0.3, { x: 5000, z: 0 }, away());
    expect(layer.stats.wrecks).toBe(0);
    layer.update(0.3, { x: 0, z: 0 }, camera);
    const [next] = layer.simulation.cars;
    if (!next) throw new Error("no car");
    const pose = carPose(town(), next);
    layer.collideCar({
      x: pose.x + 3.5 * Math.sin(pose.heading),
      z: pose.z + 3.5 * Math.cos(pose.heading),
      heading: pose.heading + Math.PI,
      speed: 8,
    });
    const wreck = layer.object3d.children[2] as Mesh;
    expect(wreck.castShadow).toBe(true);
    expect(wreck.receiveShadow).toBe(true);
    expect(wreck.layers.isEnabled(3)).toBe(true);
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
    const wreck = layer.object3d.children[2] as Mesh;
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
    const bubbles = layer.object3d.children[2] as InstancedMesh;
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
    expect(plain.object3d.children).toHaveLength(2);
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
    const fetch = vi.fn(async () => new Response(JSON.stringify(body)));
    vi.stubGlobal("fetch", fetch);
    const graph = await loadRoadGraph(new URL("https://example.org/world/roadgraph.json"));
    expect(graph.lanes).toEqual([]);
    expect(fetch).toHaveBeenCalledWith(new URL("https://example.org/world/roadgraph.json"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404 })),
    );
    await expect(loadRoadGraph(new URL("https://example.org/x.json"))).rejects.toThrow(
      "Could not load /x.json (HTTP 404).",
    );
  });
});
