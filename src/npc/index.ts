// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * NPC traffic and pedestrians as one scene layer: one instanced mesh for all cars and one for
 * all people (2 draw calls, 4 with their shadows), and one for the speech bubbles while
 * someone shouts (REQ-031). Each thrown car (REQ-039, at most MAX_WRECKS = 6) is one more
 * mesh: one draw call, two with its shadow. The simulation is in simulation.ts.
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
  type BufferGeometry,
  type Camera,
  type Material,
} from "three";
import { keepRolling } from "../car/crush";
import { redHatchback } from "../car/spec";
import { uploadSlots } from "../uploadSlots";
import { createBubbles, type BubbleCanvas } from "./bubbles";
import { closingFor, keepSpeed, lossFor, type MovingCar } from "./collision";
import type { Body, FlightWorld } from "./flight";
import { parseRoadGraph, type Pose, type RoadGraph } from "./graph";
import { packInstances, writeTransform } from "./instances";
import { HIP_HEIGHT, SHOULDER_HEIGHT, createCarGeometry, createFigureGeometry } from "./look";
import { armRaise, pedestrianMoving, writePose, type Pedestrian } from "./pedestrians";
import {
  createNpcSimulation,
  type NpcOptions,
  type NpcView,
  type PlayerVehicle,
} from "./simulation";
import type { WreckEvent } from "./pileup";
import { CAR_RING, PEDESTRIAN_RING } from "./spawn";
import { createWrecks, type NpcCrash } from "./wrecks";

export type { RoadGraph } from "./graph";
export type { NpcEvent, NpcStates, NpcView } from "./simulation";
export type { LightState, TrafficLightState } from "./traffic";
export { lightsOff } from "./traffic";
export type { NpcCrash } from "./wrecks";
export type { WreckEvent } from "./pileup";

/**
 * REQ-039: what a thrown car does, for the effects: a throw or hit, a landing, a wall hit or a
 * scrape of its body (FlightEvent), a pane that shatters ("glass") or a panel that comes off.
 * `v` is the velocity of the wreck in m/s.
 */
export interface WreckFx {
  readonly kind: WreckEvent["kind"] | "glass" | "panel";
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** m/s: the closing, landing, wall or sliding speed (0 for glass). */
  readonly speed: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** Paint of the car as sRGB hex. */
  readonly paint: number;
  /** True for the throw or hit by the player's car itself: its crash is the sound of that hit. */
  readonly byPlayer: boolean;
}

export interface NpcLayerOptions extends Omit<NpcOptions, "onWreck" | "groundAt"> {
  /** Ground height in the local frame (terrain, or the road surface once roads are wired). */
  readonly heightAt: (x: number, z: number) => number;
  /** Called when the player's car hits an NPC car (kind "car": 5 % damage to the player). */
  readonly onCrash?: (crash: NpcCrash) => void;
  /** A canvas for the speech bubble atlas (REQ-031); without it there are no bubbles. */
  readonly canvas?: BubbleCanvas;
  /** REQ-039: stops thrown cars at houses, walls and trunks (the car collision grid). */
  readonly wall?: FlightWorld["wall"];
  /** REQ-039: the effects of thrown cars (sparks, sounds, glass and panels). */
  readonly onWreck?: (fx: WreckFx) => void;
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
/** A hit this fast (m/s, 40 km/h as A-33) knocks a panel off a wreck, at most PANELS per car. */
const PANEL_SPEED = 40 / 3.6;
const PANELS = 2;

/** Colours in the working colour space, converted once. */
const palette = (...hexes: number[]) => hexes.map((hex) => new Color(hex));
const TOPS = palette(
  ...[0x2b4c7e, 0xa33a3a, 0x3f6f4a, 0xd9cfc1, 0x4a4a4f, 0xc28d2c, 0x7b4f8c, 0x1f2a36, 0xe2e2df],
);
const LEGS = palette(0x2a3548, 0x3b3b3e, 0x6b5b45, 0x1d1f24, 0x56657a, 0x8a7f6e);
const SKINS = palette(0xf1c7a5, 0xe0ac86, 0xc68a62, 0x9a6440, 0x6e4529);
const HAIRS = palette(0x2b1d14, 0x5a3c22, 0x8c6a3e, 0xc9b27a, 0x9a9a96, 0x1a1a1a);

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
const BLACK = new Color(0);
function setColour(
  target: InstancedBufferAttribute,
  slot: number,
  palette: readonly Color[],
  pick: number,
) {
  const { r, g, b } = palette[pick % palette.length] ?? BLACK;
  target.setXYZ(slot, r, g, b);
}

/** A person as drawn: their pose and the ground under them. */
interface PersonItem extends Pose {
  y: number;
  person: Pedestrian;
}

export function createNpcLayer(graph: RoadGraph, options: NpcLayerOptions) {
  const simulation = createNpcSimulation(graph, {
    ...options,
    groundAt: options.heightAt,
    onWreck: (event) => onWreck(event),
  });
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

  const carAttributes = [cars.instanceMatrix, variants, paints];
  const personAttributes = [people.instanceMatrix, walks, tops, legs, skins, hairs];

  const object3d = new Group();
  object3d.name = "NPCs";
  object3d.add(cars, people);
  const bubbles = options.canvas && createBubbles(options.canvas, personCount);
  if (bubbles) object3d.add(bubbles.mesh);
  const wrecks = createWrecks(object3d, cars, (at, body, id) =>
    forward({ kind: "glass", id, ...at, speed: 0 }, body),
  );
  /** Panels knocked off each wreck so far. */
  const panels = new Map<number, number>();
  /** True while the player's car throws or hits a car (its events are the player's hit). */
  let ramming = false;

  function forward(fx: Omit<WreckFx, "vx" | "vy" | "vz" | "paint" | "byPlayer">, body: Body) {
    const paint = simulation.wrecks.find(({ id }) => id === fx.id)?.paint ?? 0;
    const byPlayer = ramming && (fx.kind === "thrown" || fx.kind === "hit");
    options.onWreck?.({ ...fx, vx: body.vx, vy: body.vy, vz: body.vz, paint, byPlayer });
  }

  /** Dents the wreck where it is hit or lands, knocks panels off, and passes it on. */
  function onWreck(event: WreckEvent) {
    const wreck = simulation.wrecks.find(({ id }) => id === event.id);
    if (!wreck) return;
    const { kind, id, x, y, z, speed } = event;
    const fx = { kind, id, x, y, z, speed };
    if (event.kind !== "scrape") {
      wrecks.sync(simulation.wrecks);
      wrecks.dent(event.id, event);
    }
    forward(fx, wreck.body);
    const knocked = panels.get(event.id) ?? 0;
    if (event.kind !== "scrape" && event.speed >= PANEL_SPEED - 1e-9 && knocked < PANELS) {
      panels.set(event.id, knocked + 1);
      forward({ ...fx, kind: "panel" }, wreck.body);
    }
  }
  const frustum = new Frustum();
  /** A car-sized sphere for the view test of a spawn or removal place. */
  const probe = new Sphere(undefined, 3);
  const projection = new Matrix4();
  /** Time of the last contact with each NPC car (s since the layer started). */
  const contacts = new Map<number, number>();
  let time = 0;
  let stepMs = 0;

  /** Used again in every frame, so that many people make no garbage. */
  const drawn: PersonItem[] = [];

  function draw(camera: Camera) {
    const eye = camera.position;
    const carMatrices = cars.instanceMatrix.array as Float32Array;
    const carItems = simulation
      .carBoxes()
      .map((box, i) => ({ ...box, y: options.heightAt(box.x, box.z), car: simulation.cars[i] }));
    cars.count = packInstances(carItems, eye, frustum, DRAW_DISTANCE, 3, (item, slot) => {
      writeTransform(carMatrices, slot, item.x, item.y, item.z, item.heading);
      variants.setX(slot, item.car?.variant ?? 0);
      colour.setHex(item.car?.paint ?? 0);
      paints.setXYZ(slot, colour.r, colour.g, colour.b);
    });
    const personMatrices = people.instanceMatrix.array as Float32Array;
    const personItems = simulation.pedestrians.map((person, i) => {
      const item = (drawn[i] ??= { x: 0, y: 0, z: 0, heading: 0, person });
      writePose(graph.walk, person, item);
      item.y = options.heightAt(item.x, item.z);
      item.person = person;
      return item;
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
    for (const attribute of carAttributes) uploadSlots(attribute, 0, cars.count);
    for (const attribute of personAttributes) uploadSlots(attribute, 0, people.count);
  }

  function reportCrash(crash: NpcCrash) {
    // People nearby stop and look (REQ-028).
    simulation.alarm(crash.point[0], crash.point[1]);
    options.onCrash?.(crash);
  }

  /** REQ-058: a tank keeps its place and most of its speed on top of a car. */
  function rollOver<T extends MovingCar>(car: T, vehicle: PlayerVehicle): T {
    ramming = true;
    const crushed = simulation.crushCars(car, vehicle);
    ramming = false;
    let next = car;
    for (const { id, point, normal, closing } of crushed) {
      next = { ...next, speed: next.speed * keepRolling("parked", vehicle) };
      if (closing >= CRASH_SPEED)
        reportCrash({ kind: "car", id, point, normal, impactSpeed: closing });
    }
    return next;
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
      wrecks.sync(simulation.wrecks);
      for (const id of panels.keys()) if (!wrecks.has(id)) panels.delete(id);
      wrecks.update(seconds);
      options.profile?.begin("npcDraw");
      draw(camera);
      options.profile?.end("npcDraw");
    },
    /**
     * Frees the player's car from NPC cars and thrown cars. A crash (the start of a contact at
     * CRASH_SPEED or more) throws the hit traffic car off its lane (REQ-039) or pushes the hit
     * wreck again, and goes to onCrash once. The player's car keeps the part of its speed that
     * the push leaves; any touch of a wreck pushes it.
     */
    collideCar<T extends MovingCar>(car: T, vehicle: PlayerVehicle = redHatchback): T {
      if (vehicle.crushes) return rollOver(car, vehicle);
      const result = simulation.collideCar(car, vehicle);
      const target = result.hit ?? result.wreck;
      if (!target) return result.car;
      const last = contacts.get(target.id);
      contacts.set(target.id, time);
      const fresh = last === undefined || time - last >= REARM_SECONDS - 1e-9;
      const crashed = fresh && result.impact >= CRASH_SPEED;
      // The rules of a hit are for two cars of one mass (A-36); a heavier vehicle pushes harder
      // and loses less.
      const closing = closingFor(result.impact, vehicle.mass);
      const push = { point: result.point, normal: result.normal, closing };
      let impulse: number | undefined;
      ramming = true;
      if (result.wreck) impulse = simulation.pushWreck(result.wreck, push, crashed);
      else if (crashed && result.hit) {
        impulse = simulation.throwCar(result.hit, result.hitSpeed, push)?.impulse;
      }
      ramming = false;
      if (crashed) {
        const { point, normal, impact } = result;
        reportCrash({ kind: "car", id: target.id, point, normal, impactSpeed: impact });
      }
      if (impulse === undefined) return result.car;
      const lost = lossFor(impulse, vehicle.mass);
      return { ...result.car, speed: keepSpeed(car, result.normal, lost) };
    },
    blockWalker: (x: number, z: number, radius: number) => simulation.blockWalker(x, z, radius),
    get stats() {
      return {
        cars: simulation.cars.length,
        pedestrians: simulation.pedestrians.length,
        drawnCars: cars.count,
        drawnPedestrians: people.count,
        drawnBubbles: bubbles?.mesh.count ?? 0,
        wrecks: simulation.wrecks.length,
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
