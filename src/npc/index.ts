// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * NPC traffic and pedestrians as one scene layer: one instanced mesh for all cars and one for
 * all people (2 draw calls, 4 with their shadows), and one for the speech bubbles while
 * someone shouts (REQ-031). The simulation is in simulation.ts.
 */
import {
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type Mesh,
} from "three";
import { createBubbles, type BubbleCanvas } from "./bubbles";
import type { MovingCar } from "./collision";
import { parseRoadGraph, type RoadGraph } from "./graph";
import { packInstances, writeTransform } from "./instances";
import { HIP_HEIGHT, SHOULDER_HEIGHT, createCarGeometry, createFigureGeometry } from "./look";
import { armRaise, pedestrianMoving, pedestrianPose } from "./pedestrians";
import { createNpcSimulation, type NpcOptions, type NpcView } from "./simulation";
import { CAR_RING, PEDESTRIAN_RING } from "./spawn";
import { carPose } from "./traffic";
import { createWrecks, type NpcCrash } from "./wrecks";

export type { RoadGraph } from "./graph";
export type { NpcEvent, NpcStates, NpcView } from "./simulation";
export type { LightState, TrafficLightState } from "./traffic";
export { lightsOff } from "./traffic";
export type { NpcCrash } from "./wrecks";

export interface NpcLayerOptions extends NpcOptions {
  /** Ground height in the local frame (terrain, or the road surface once roads are wired). */
  readonly heightAt: (x: number, z: number) => number;
  /** Called when the player's car hits an NPC car (kind "car": 5 % damage to the player). */
  readonly onCrash?: (crash: NpcCrash) => void;
  /** A canvas for the speech bubble atlas (REQ-031); without it there are no bubbles. */
  readonly canvas?: BubbleCanvas;
}

/** Cars and people further than this from the camera are not drawn. */
const DRAW_DISTANCE = 250;
/** Speech bubbles further than this from the camera are not drawn. */
const BUBBLE_DISTANCE = 90;
/** People further than this stand still in the picture (a cheap level of detail). */
const ANIMATE_DISTANCE = 120;
/** Leg swing in radians at walking pace. */
const SWING = 0.45;
/** Impacts below this speed (m/s) are touches, not crashes, as in the player's damage model. */
export const CRASH_SPEED = 5 / 3.6;
/** A contact with a car is a new crash only after this long (s) without contact with it. */
const REARM_SECONDS = 1;

const TOPS = [
  0x2b4c7e, 0xa33a3a, 0x3f6f4a, 0xd9cfc1, 0x4a4a4f, 0xc28d2c, 0x7b4f8c, 0x1f2a36, 0xe2e2df,
];
const LEGS = [0x2a3548, 0x3b3b3e, 0x6b5b45, 0x1d1f24, 0x56657a, 0x8a7f6e];
const SKINS = [0xf1c7a5, 0xe0ac86, 0xc68a62, 0x9a6440, 0x6e4529];
const HAIRS = [0x2b1d14, 0x5a3c22, 0x8c6a3e, 0xc9b27a, 0x9a9a96, 0x1a1a1a];

const CAR_HEADER = `
attribute float variant;
attribute float paint;
attribute float instanceVariant;
attribute vec3 instancePaint;
`;
const KEEP_VARIANT = "if (abs(variant - instanceVariant) > 0.5) transformed = vec3(0.0);";

const FIGURE_HEADER = `
attribute float limb;
attribute float part;
attribute vec3 instanceWalk;
attribute vec3 instanceTop;
attribute vec3 instanceLegs;
attribute vec3 instanceSkin;
attribute vec3 instanceHair;
float npcAngle() {
  float swing = sin(instanceWalk.x) * instanceWalk.y;
  if (limb > 0.5 && limb < 1.5) return swing;
  if (limb > 1.5 && limb < 2.5) return -swing;
  if (limb > 2.5 && limb < 3.5) return -0.8 * swing;
  if (limb > 3.5) return 0.8 * swing - instanceWalk.z;
  return 0.0;
}
vec3 npcSwing(vec3 p) {
  float pivot = limb > 2.5 ? ${SHOULDER_HEIGHT.toFixed(2)} : ${HIP_HEIGHT.toFixed(2)};
  float c = cos(npcAngle());
  float s = sin(npcAngle());
  float y = p.y - pivot;
  return vec3(p.x, pivot + y * c - p.z * s, y * s + p.z * c);
}
vec3 npcSwingNormal(vec3 n) {
  float c = cos(npcAngle());
  float s = sin(npcAngle());
  return vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
}
vec3 npcColour() {
  if (part < 0.5) return instanceSkin;
  if (part < 1.5) return instanceTop;
  if (part < 2.5) return instanceLegs;
  if (part < 3.5) return vec3(0.02, 0.018, 0.016);
  return instanceHair;
}
`;

function patch(header: string, steps: readonly [string, string][]): Material["onBeforeCompile"] {
  return (shader) => {
    let source = shader.vertexShader.replace("#include <common>", `#include <common>${header}`);
    for (const [chunk, code] of steps) source = source.replace(chunk, `${chunk}\n${code}`);
    shader.vertexShader = source;
  };
}

const carSteps: [string, string][] = [
  ["#include <begin_vertex>", KEEP_VARIANT],
  ["#include <color_vertex>", "vColor.rgb = mix(vColor.rgb, instancePaint, paint);"],
];
const figureSteps: [string, string][] = [
  ["#include <beginnormal_vertex>", "objectNormal = npcSwingNormal(objectNormal);"],
  ["#include <begin_vertex>", "transformed = npcSwing(transformed);"],
  ["#include <color_vertex>", "vColor.rgb = npcColour();"],
];

function instanced(geometry: BufferGeometry, name: string, size: number, count: number) {
  const attribute = new InstancedBufferAttribute(new Float32Array(size * count), size);
  attribute.setUsage(DynamicDrawUsage);
  geometry.setAttribute(name, attribute);
  return attribute;
}

function createMesh(
  geometry: BufferGeometry,
  header: string,
  steps: [string, string][],
  count: number,
  name: string,
) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.05,
  });
  material.onBeforeCompile = patch(header, steps);
  // three.js caches programs by onBeforeCompile.toString(), which is the same
  // for every patch() closure, so each material needs its own key.
  material.customProgramCacheKey = () => name;
  const depth = new MeshDepthMaterial();
  depth.onBeforeCompile = patch(
    header,
    steps.filter(([chunk]) => chunk === "#include <begin_vertex>"),
  );
  depth.customProgramCacheKey = () => `${name} depth`;
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.count = 0;
  // Instances are repacked every frame, so cached bounds would be stale.
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = depth;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return mesh;
}

const colour = new Color();
function setColour(
  target: InstancedBufferAttribute,
  slot: number,
  palette: readonly number[],
  pick: number,
) {
  colour.setHex(palette[pick % palette.length] ?? 0);
  target.setXYZ(slot, colour.r, colour.g, colour.b);
}

export function createNpcLayer(graph: RoadGraph, options: NpcLayerOptions) {
  const simulation = createNpcSimulation(graph, options);
  const carCount = (options.carRing ?? CAR_RING).target;
  const personCount = (options.pedestrianRing ?? PEDESTRIAN_RING).target;

  const carGeometry = createCarGeometry();
  const variants = instanced(carGeometry, "instanceVariant", 1, carCount);
  const paints = instanced(carGeometry, "instancePaint", 3, carCount);
  const cars = createMesh(carGeometry, CAR_HEADER, carSteps, carCount, "NPC cars");

  const figure = createFigureGeometry();
  // Walk phase, leg swing and the raise of the right arm (a wave, REQ-028).
  const walks = instanced(figure, "instanceWalk", 3, personCount);
  const tops = instanced(figure, "instanceTop", 3, personCount);
  const legs = instanced(figure, "instanceLegs", 3, personCount);
  const skins = instanced(figure, "instanceSkin", 3, personCount);
  const hairs = instanced(figure, "instanceHair", 3, personCount);
  const people = createMesh(figure, FIGURE_HEADER, figureSteps, personCount, "NPC people");

  const object3d = new Group();
  object3d.name = "NPCs";
  object3d.add(cars, people);
  const bubbles = options.canvas && createBubbles(options.canvas, personCount);
  if (bubbles) object3d.add(bubbles.mesh);
  const wrecks = createWrecks(object3d, cars);
  const frustum = new Frustum();
  /** A car-sized sphere for the view test of a spawn or removal place. */
  const probe = new Sphere(undefined, 3);
  const projection = new Matrix4();
  const bounds = new Sphere();
  /** Time of the last contact with each NPC car (s since the layer started). */
  const contacts = new Map<number, number>();
  let time = 0;
  let stepMs = 0;

  /** True when the mesh is within the draw distance of the eye and in the camera's view. */
  function inView(mesh: Mesh, eye: Vector3) {
    const { x, z } = mesh.position;
    if (Math.hypot(x - eye.x, z - eye.z) > DRAW_DISTANCE) return false;
    bounds.set(mesh.position, 3);
    return frustum.intersectsSphere(bounds);
  }

  function draw(camera: Camera) {
    const eye = camera.position;
    const carMatrices = cars.instanceMatrix.array as Float32Array;
    const carItems = simulation
      .carBoxes()
      .map((box, i) => ({ ...box, y: options.heightAt(box.x, box.z), car: simulation.cars[i] }))
      .filter((item) => !wrecks.has(item.car?.id ?? -1));
    cars.count = packInstances(carItems, eye, frustum, DRAW_DISTANCE, 3, (item, slot) => {
      writeTransform(carMatrices, slot, item.x, item.y, item.z, item.heading);
      variants.setX(slot, item.car?.variant ?? 0);
      colour.setHex(item.car?.paint ?? 0);
      paints.setXYZ(slot, colour.r, colour.g, colour.b);
    });
    const personMatrices = people.instanceMatrix.array as Float32Array;
    const personItems = simulation.pedestrians.map((person) => {
      const { x, z, heading } = pedestrianPose(graph.walk, person);
      return { x, y: options.heightAt(x, z), z, heading, person };
    });
    people.count = packInstances(personItems, eye, frustum, DRAW_DISTANCE, 1.2, (item, slot) => {
      const { person } = item;
      writeTransform(personMatrices, slot, item.x, item.y, item.z, item.heading);
      const near = Math.hypot(item.x - eye.x, item.z - eye.z) < ANIMATE_DISTANCE;
      walks.setXYZ(
        slot,
        person.phase,
        near && pedestrianMoving(person) ? SWING : 0,
        armRaise(person),
      );
      setColour(tops, slot, TOPS, person.look);
      setColour(legs, slot, LEGS, person.look >>> 4);
      setColour(skins, slot, SKINS, person.look >>> 8);
      setColour(hairs, slot, HAIRS, person.look >>> 12);
    });
    if (bubbles) {
      const shouting = personItems.filter(({ person }) => person.shouting > 0);
      const count = packInstances(shouting, eye, frustum, BUBBLE_DISTANCE, 1, (item, slot) =>
        bubbles.write(slot, item.x, item.y, item.z, item.person.line),
      );
      bubbles.show(count);
    }
    for (const attribute of [
      cars.instanceMatrix,
      people.instanceMatrix,
      variants,
      paints,
      walks,
      tops,
      legs,
      skins,
      hairs,
    ]) {
      attribute.needsUpdate = true;
    }
  }

  return {
    object3d,
    simulation,
    /** Steps the simulation by `seconds` around the player and draws what the camera sees. */
    update(seconds: number, view: NpcView, camera: Camera) {
      const start = performance.now();
      time += seconds;
      for (const [id, at] of contacts) if (time - at > REARM_SECONDS) contacts.delete(id);
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      // REQ-026: nothing new appears in view, and nothing in view is removed.
      const eye = camera.position;
      const canSee = (x: number, z: number) => {
        if (Math.hypot(x - eye.x, z - eye.z) > DRAW_DISTANCE) return false;
        probe.center.set(x, options.heightAt(x, z) + 1, z);
        return frustum.intersectsSphere(probe);
      };
      simulation.step(seconds, { ...view, canSee });
      stepMs = performance.now() - start;
      const gone = wrecks.update(
        seconds,
        (mesh) => inView(mesh, camera.position),
        (id) => simulation.cars.some((car) => car.id === id),
      );
      for (const id of gone) simulation.removeCar(id);
      draw(camera);
    },
    /**
     * Frees the player's car from NPC cars. A crash (the start of a contact at CRASH_SPEED or
     * more) dents the hit car, which becomes a wreck, and goes to onCrash once.
     */
    collideCar<T extends MovingCar>(car: T): T {
      const result = simulation.collideCar(car);
      if (!result.hit) return result.car;
      const last = contacts.get(result.hit.id);
      contacts.set(result.hit.id, time);
      const fresh = last === undefined || time - last >= REARM_SECONDS - 1e-9;
      if (fresh && result.impact >= CRASH_SPEED) {
        const crash: NpcCrash = {
          kind: "car",
          point: result.point,
          normal: result.normal,
          impactSpeed: result.impact,
        };
        const pose = carPose(graph, result.hit);
        const evicted = wrecks.hit(result.hit, pose, options.heightAt(pose.x, pose.z), crash);
        if (evicted !== undefined) simulation.removeCar(evicted);
        // People nearby stop and look (REQ-028).
        simulation.alarm(crash.point[0], crash.point[1]);
        options.onCrash?.(crash);
      }
      return result.car;
    },
    blockWalker: simulation.blockWalker,
    get stats() {
      return {
        cars: simulation.cars.length,
        pedestrians: simulation.pedestrians.length,
        drawnCars: cars.count,
        drawnPedestrians: people.count,
        drawnBubbles: bubbles?.mesh.count ?? 0,
        wrecks: wrecks.size,
        stepMs,
        /** REQ-028: what each NPC does, and the latest reactions. */
        states: simulation.states(),
        events: [...simulation.events],
      };
    },
  };
}

/** Fetches and checks roadgraph.json. */
export async function loadRoadGraph(url: URL): Promise<RoadGraph> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status}).`);
  return parseRoadGraph(await response.json());
}
