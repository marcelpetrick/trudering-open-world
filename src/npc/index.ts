// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * NPC traffic and pedestrians as one scene layer: the cars in two levels of detail (REQ-077, one
 * draw call each, in the meshes of the parked cars: carFleet.ts), one instanced mesh for all people,
 * and one for the speech bubbles while someone shouts (REQ-031). Each thrown car (REQ-039, at most
 * MAX_WRECKS = 8) is one more draw call, and so is each hit car that drives on (REQ-068, at most 4;
 * these are healed once both together are more than OWN_SHAPES = 8, REQ-082).
 * Parts on the road, skid marks and steam are one draw call each. The simulation is in
 * simulation.ts.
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
import type { FetchFile } from "../guard/worldFetch";
import { uploadSlots } from "../uploadSlots";
import { createBubbleLayout, type BubbleLayout } from "./bubbleLayout";
import { createBubbles, type BubbleCanvas } from "./bubbles";
import {
  OWN_SHAPES,
  STILL,
  createFleet,
  freeMesh,
  type CarHost,
  type Drawn,
} from "../cars/carFleet";
import { createCarMotion } from "./carMotion";
import { joinCutEnds } from "./cutEnds";
import { closingFor, wayOf, type Flying, type MovingCar } from "../cars/collision";
import { FLIGHT_STEP, type Body, type FlightWorld } from "../cars/flight";
import { parseRoadGraph, type Pose, type RoadGraph } from "./graph";
import type { Hit } from "../cars/impact";
import { packInstances, writeTransform } from "../cars/instances";
import {
  ELBOW_HEIGHT,
  FOLD_INWARDS,
  HIP_HEIGHT,
  SHOULDER_HEIGHT,
  createFigureGeometry,
} from "./look";
import { createBetween, createBodiesBetween } from "./between";
import { armRaise, legSwing, writePose } from "./pedestrians";
import type { Who } from "./share";
import {
  createNpcSimulation,
  type Guest,
  type NpcOptions,
  type NpcView,
  type PlayerVehicle,
} from "./simulation";
import type { CarDamage } from "../cars/crashDamage";
import { isMenuType } from "../cars/carShapes";
import { createMenuCars } from "../cars/menuCars";
import type { MenuForms } from "../cars/menuForm";
import { createMenuWrecks } from "../cars/menuWrecks";
import { MAX_WRECKS, type Wreck, type WreckEvent } from "../cars/pileup";
import type { BreakKind } from "../street/breakRules";
import type { PostKind } from "../street/posts";
import * as palette from "./palette";
import { PERSON_PLACES } from "./places";
import { createProtection } from "./protect";
import { CAR_RING, MOST_CARS, PEDESTRIAN_RING } from "./spawn";
import { DRIVER_LINES } from "./drivers";
import { createLooseParts, type Scatter } from "../cars/looseParts";
import { SHOUTS } from "./shout";
import { coverOf, splashPose, type Splash } from "./splash";
import { createSkidMarks } from "./skidMarks";
import { createSteam } from "./steam";
import { USUAL_HALF, carPose, type TrafficCar } from "./traffic";
import { createWrecks, type NpcCrash } from "../cars/wrecks";

export type { RoadGraph } from "./graph";
export type { Who } from "./share";
export type { CityPlayer, NpcEvent, NpcStates, NpcView } from "./simulation";
export type { LightState, TrafficLightState } from "./traffic";
export { lightsOff } from "./traffic";
export type { NpcCrash } from "../cars/wrecks";
export type { WreckEvent } from "../cars/pileup";

/**
 * REQ-039: what a thrown car does, for the effects: a throw or hit, a landing, a wall hit or a
 * scrape of its body (FlightEvent), or a pane that shatters ("glass").
 * `v` is the velocity of the wreck in m/s.
 */
export interface WreckFx {
  readonly kind: WreckEvent["kind"] | "glass";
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
  /** The player whose car threw or hit it: its crash is the sound of their hit (REQ-104). */
  readonly who: Who | undefined;
}

/** REQ-104: a crash with a car of the traffic names the player who drove. */
export interface PlayerCrash extends NpcCrash {
  readonly who: Who;
}

export interface NpcLayerOptions extends Omit<NpcOptions, "onWreck" | "groundAt"> {
  /** Ground height in the local frame (terrain, or the road surface once roads are wired). */
  readonly heightAt: (x: number, z: number) => number;
  /** REQ-077: the parked cars, who draw the traffic in their meshes; without them it has its own. */
  readonly carHost?: CarHost | undefined;
  /** Called when the car of a player hits an NPC car (kind "car": 5 % damage to the player). */
  readonly onCrash?: (crash: PlayerCrash) => void;
  /** A canvas for the speech bubble atlas (REQ-031); without it there are no bubbles. */
  readonly canvas?: BubbleCanvas;
  /** REQ-039: stops thrown cars at houses, walls and trunks (the car collision grid). */
  readonly wall?: FlightWorld["wall"];
  /** REQ-039: the effects of thrown cars (sparks, sounds and glass). */
  readonly onWreck?: (fx: WreckFx) => void;
}

/** REQ-088: something that a player broke or knocked down. */
export interface Broken {
  readonly who: Who;
  readonly kind: BreakKind | PostKind;
  readonly x: number;
  readonly z: number;
  /** In a vehicle or on foot (the pogo stick). */
  readonly by: "vehicle" | "foot";
}

/** A step of the layer, for what hangs on it. */
export interface LayerStep {
  readonly seconds: number;
  readonly view: NpcView;
  /** Where the cameras are, and whether one of them sees a place. */
  readonly eyes: readonly Point[];
  readonly canSee: (x: number, z: number) => boolean;
}

/** One view of a picture, for what hangs on the layer. */
export interface LayerShow {
  readonly eye: Point;
  readonly frustum: Frustum;
  /** How far the picture is from the step before (0) to the last one (1). */
  readonly share: number;
  /** The places of all speech bubbles in this view. */
  readonly layout: Pick<BubbleLayout, "fitFor">;
  /** Nobody within so many metres of the eye is drawn (REQ-061). */
  readonly clear: number;
}

/** REQ-104: what `show` draws. */
export interface Shown extends Pick<LayerShow, "share"> {
  readonly camera: Camera;
  /** The time since the picture before (s). */
  readonly seconds: number;
  readonly clear?: number;
}

/** REQ-088: the part of the street life that loads late (src/npc/street). */
export interface LayerLife {
  /** After each step of the simulation. */
  readonly step: (now: LayerStep) => void;
  /** Before the people of each view. */
  readonly show: (now: LayerShow) => void;
  readonly harm: (broken: Broken) => void;
}

/** People further than this from the camera are not drawn. */
const DRAW_DISTANCE = 250;
/** REQ-026, A-341: nor are cars from here on. There a car is three pixels wide in a window of 720 lines. */
const CAR_DRAW_DISTANCE = 350;
/** REQ-103: half the length of the school bus (m) and a bit: it is in view when a part of it is. */
const MENU_RADIUS = 5.4;
/** The same for the other cars: the longest of them is the box van. */
const CAR_RADIUS = 4;
/** In the test of what may appear or go (REQ-026) no more than this, but for a longer vehicle. */
const USUAL_RADIUS = 3;
/** Speech bubbles further than this from the camera are not drawn. */
const BUBBLE_DISTANCE = 90;
/** People further than this stand still in the picture (a cheap level of detail). */
const ANIMATE_DISTANCE = 120;
/** Leg swing in radians of a driver or a guest of the bus who walks. */
const SWING = 0.45;
/** Impacts below this speed (m/s) are touches, not crashes, as in the player's damage model. */
export const CRASH_SPEED = 5 / 3.6;
/** A contact with a car is a new crash only after this long (s) without contact with it. */
const REARM_SECONDS = 1;
/** A vehicle that presses against a traffic car this long (s) pushes it off its lane (REQ-068). */
const PRESS_SECONDS = 0.3;

/** The colours of the people (palette.ts) in the working colour space, converted once. */
const working = (hexes: readonly number[]) => hexes.map((hex) => new Color(hex));
const [TOPS, LEGS, SKINS, HAIRS] = [
  working(palette.TOPS),
  working(palette.LEGS),
  working(palette.SKINS),
  working(palette.HAIRS),
];

const FIGURE_HEADER = `
attribute float limb;
attribute float part;
attribute vec4 instanceWalk;
attribute vec4 instanceBlotch;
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
// REQ-088: the right forearm folds up about the elbow, and a little inwards (handAt in look.ts).
const float ELBOW = ${ELBOW_HEIGHT.toFixed(2)};
float npcFold() { return limb > 4.5 ? instanceWalk.w : 0.0; }
vec3 npcFoldNormal(vec3 n) {
  float c = cos(npcFold());
  float s = sin(npcFold());
  return vec3(n.x, n.y * c + n.z * s, n.z * c - n.y * s);
}
vec3 npcElbow(vec3 p) {
  float y = p.y - ELBOW;
  vec3 turned = npcFoldNormal(vec3(p.x, y, p.z));
  return vec3(p.x - ${FOLD_INWARDS.toFixed(3)} * npcFold() * y, ELBOW + turned.y, turned.z);
}
vec3 npcSwing(vec3 rest) {
  vec3 p = npcElbow(rest);
  float pivot = limb > 2.5 ? ${SHOULDER_HEIGHT.toFixed(2)} : ${HIP_HEIGHT.toFixed(2)};
  float c = cos(npcAngle());
  float s = sin(npcAngle());
  float y = p.y - pivot;
  return vec3(p.x, pivot + y * c - p.z * s, y * s + p.z * c);
}
vec3 npcSwingNormal(vec3 rest) {
  vec3 n = npcFoldNormal(rest);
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

// REQ-096: paint or water on the top, front and back alike: a splat about the chest with an uneven
// edge. The rest of the clothes, and everybody without a mark, stay as they are.
const MARK_VARYINGS = `
varying vec4 vBlotch;
varying vec2 vChest;
`;
const MARK_FRAGMENT = `
${MARK_VARYINGS}
float npcBlotch() {
  if (vBlotch.a <= 0.0) return 0.0;
  float turn = atan(vChest.y, vChest.x);
  float uneven = 0.06 * sin(3.0 * turn + 1.0) + 0.04 * sin(7.0 * turn + 2.0);
  return step(length(vChest), vBlotch.a * (0.34 + uneven));
}
`;

function patch(
  header: string,
  steps: readonly [string, string][],
  fragment?: string,
): Material["onBeforeCompile"] {
  return (shader) => {
    let source = shader.vertexShader.replace("#include <common>", `#include <common>${header}`);
    for (const [chunk, code] of steps) source = source.replace(chunk, `${chunk}\n${code}`);
    shader.vertexShader = source;
    if (fragment === undefined) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${fragment}`)
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vBlotch.rgb, npcBlotch());",
      );
  };
}

const figureSteps: [string, string][] = [
  ["#include <beginnormal_vertex>", "objectNormal = npcSwingNormal(objectNormal);"],
  ["#include <begin_vertex>", "transformed = npcSwing(transformed);"],
  [
    "#include <color_vertex>",
    `vColor.rgb = npcColour();
vBlotch = part > 0.5 && part < 1.5 ? instanceBlotch : vec4(0.0);
vChest = position.xy - vec2(0.03, 1.2);`,
  ],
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
  material.onBeforeCompile = patch(MARK_VARYINGS + header, steps, MARK_FRAGMENT);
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

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
const pointOf = ({ x, y, z }: Point): Point => ({ x, y, z });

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

/** A person as drawn: their pose, the ground under them, how they move and what they say. */
interface PersonItem extends Pose {
  /** Who it is, for the place of their bubble: people and drivers have numbers of their own. */
  key: number;
  y: number;
  phase: number;
  /** How far the legs swing (rad); 0 while they stand. */
  swing: number;
  arm: number;
  fold: number;
  look: number;
  /** The row of their line in the bubble atlas; -1 while they say nothing. */
  row: number;
  /** REQ-096: the water or paint on their clothes. */
  splash: Splash | undefined;
}

/** REQ-096: wet clothes have this share of the light of dry ones. */
const WET = 0.45;

/** What a player touches. */
interface Touch {
  /** Time of the last contact with each NPC car (s since the layer started). */
  readonly contacts: Map<number, number>;
  /** The traffic car that the player presses against, and for how long (s). */
  pressing: { readonly id: number; readonly seconds: number };
}

/** How a driver who complains waves an arm (rad), and how fast. */
const WAVE = [0.9, 0.5, 9] as const;
/** The look of the driver of a car: the same for each car. */
const driverLook = (id: number) => (Math.imul(id + 7, 0x9e3779b1) >>> 2) % 2 ** 30;

export function createNpcLayer(streets: RoadGraph, options: NpcLayerOptions) {
  const graph = joinCutEnds(streets);
  const simulation = createNpcSimulation(graph, {
    ...options,
    groundAt: options.heightAt,
    onWreck: (event) => onWreck(event),
  });
  // REQ-091: the traffic may grow while the game runs.
  const carCount = Math.max(MOST_CARS, (options.carRing ?? CAR_RING).target);

  const cars = createFleet("NPC cars", carCount, options.carHost);
  const motion = createCarMotion(graph.lanes);
  let drawnCars = 0;

  const figure = createFigureGeometry();
  const perPerson = (name: string, size: number) => instanced(figure, name, size, PERSON_PLACES);
  // Walk phase, leg swing, the raise of the right arm (a wave, REQ-028) and the fold of its elbow
  // (rad), which only a driver with a cigarette has (REQ-088).
  const walks = perPerson("instanceWalk", 4);
  // Paint or water on the top (REQ-096): its colour (for water a darker shade of the top) and how
  // much of the top it covers, 0 to 1. It is uploaded only while somebody has a mark.
  // It is the last one: with it a person has 15 of the 16 attributes that WebGL promises.
  const blotches = perPerson("instanceBlotch", 4);
  /** True while the graphics card has a mark of somebody. */
  let marked = false;
  const paint = new Color();
  const tops = perPerson("instanceTop", 3);
  const legs = perPerson("instanceLegs", 3);
  const skins = perPerson("instanceSkin", 3);
  const hairs = perPerson("instanceHair", 3);
  const people = createMesh(figure, FIGURE_HEADER, figureSteps, PERSON_PLACES, "NPC people");

  const personAttributes = [people.instanceMatrix, walks, tops, legs, skins, hairs];

  const object3d = new Group();
  object3d.name = "NPCs";
  object3d.add(...cars.meshes, people);
  const bubbles =
    options.canvas && createBubbles(options.canvas, PERSON_PLACES, [...SHOUTS, ...DRIVER_LINES]);
  if (bubbles) object3d.add(bubbles.mesh);
  /** REQ-104: each camera has the bubbles at places of its own. */
  const layouts = new WeakMap<Camera, BubbleLayout>();
  function layoutOf(camera: Camera): BubbleLayout {
    const layout = layouts.get(camera) ?? createBubbleLayout();
    layouts.set(camera, layout);
    return layout;
  }
  // REQ-068: what lies on the road after a crash, the marks of the tyres, and steam.
  const looseParts = createLooseParts(object3d, options.heightAt);
  const skidMarks = createSkidMarks(object3d, options.heightAt);
  const steam = createSteam(object3d);
  const shatter = (at: { x: number; y: number; z: number }, body: Body, id: number) => {
    looseParts.drop({ kind: "glass", ...at, heading: 0, length: 0 }, body, 0);
    forward({ kind: "glass", id, ...at, speed: 0 }, body);
  };
  const wrecks = createWrecks(object3d, people, shatter);
  // REQ-103: the red cars, the buggies and the school buses, also those that were hit.
  const menuCars = createMenuCars(object3d, carCount + MAX_WRECKS);
  const menuWrecks = createMenuWrecks(shatter);
  function syncWrecks(own: readonly Wreck[]) {
    wrecks.sync(own.filter(({ variant }) => !isMenuType(variant)));
    menuWrecks.sync(own.filter(({ variant }) => isMenuType(variant)));
  }
  /** REQ-088: whoever stands beside their car is not in it, too. */
  const isOutside = (car: number) => simulation.aftermath.drivers.some(({ id }) => id === car);
  /** The cars with a mesh of their own; a car that is hit again is a wreck again. */
  const ownMeshes = () => [...simulation.aftermath.battered.values(), ...simulation.wrecks];
  /** The player whose car throws or hits a car just now (its events are their hit). */
  let ramming: Who | undefined;

  function forward(fx: Omit<WreckFx, "vx" | "vy" | "vz" | "paint" | "who">, body: Body) {
    // Only a car that is a wreck now is hit or loses glass.
    const { paint } = simulation.wrecks.find(({ id }) => id === fx.id) as Wreck;
    const who = fx.kind === "thrown" || fx.kind === "hit" ? ramming : undefined;
    options.onWreck?.({ ...fx, vx: body.vx, vy: body.vy, vz: body.vz, paint, who });
  }

  function scatter({ parts, body, paint }: Scatter) {
    for (const loose of parts) looseParts.drop(loose, body, paint);
  }

  /** Dents the wreck where it is hit or lands, knocks lids off, and passes it on. */
  function onWreck(event: WreckEvent) {
    const wreck = simulation.wrecks.find(({ id }) => id === event.id) as Wreck;
    const { kind, id, x, y, z, speed } = event;
    const fx = { kind, id, x, y, z, speed };
    if (event.kind !== "scrape") {
      syncWrecks(ownMeshes());
      // Only one of the two knows this car.
      wrecks.dent(id, event);
      menuWrecks.dent(id, event);
      // The simulation has added this hit to the damage already.
      const damage = simulation.aftermath.damageOf(id) as CarDamage;
      scatter({ ...wreck, parts: wrecks.wear(id, damage) });
      scatter({ ...wreck, parts: menuWrecks.wear(id, damage) });
      scatter({ ...wreck, parts: wrecks.unlid(id, event) });
    }
    forward(fx, wreck.body);
  }
  const frustum = new Frustum();
  /** A sphere for the view test of a spawn or removal place: car-sized, or as large as the bus. */
  const probe = new Sphere();
  const projection = new Matrix4();
  const seenBy = ({ projectionMatrix, matrixWorldInverse }: Camera, target: Frustum) =>
    target.setFromProjectionMatrix(
      projection.multiplyMatrices(projectionMatrix, matrixWorldInverse),
    );
  /** What a player touches, by the number of the player. */
  const touches = new Map<number, Touch>();
  function touchOf({ id }: Who): Touch {
    const touch = touches.get(id) ?? { contacts: new Map(), pressing: { id: -1, seconds: 0 } };
    touches.set(id, touch);
    return touch;
  }
  /** Where everybody was before the last step. */
  const before = {
    ...{ cars: createBetween(), people: createBetween() },
    ...{ drivers: createBetween(), guests: createBetween(), bodies: createBodiesBetween() },
  };
  const spot = { x: 0, z: 0, heading: 0, phase: 0 };
  function keepPoses() {
    for (const kind of [before.cars, before.people, before.drivers, before.guests]) kind.begin();
    const { cars, pedestrians, aftermath, guests } = simulation;
    for (const car of cars) before.cars.keep(car.id, carPose(graph, car));
    for (const person of pedestrians) {
      writePose(graph.walk, person, spot);
      spot.phase = person.phase;
      before.people.keep(person.id, spot);
    }
    for (const driver of aftermath.drivers) before.drivers.keep(driver.id, driver);
    for (const guest of guests) before.guests.keep(guest.id, guest);
    before.bodies.keep(ownMeshes());
  }
  let time = 0;
  let begun = false;
  /** A step has come since the last `show`. */
  let stepped = false;
  let stepMs = 0;

  /** Used again in every frame, so that many people make no garbage. */
  const drawn: PersonItem[] = [];
  const itemAt = (i: number): PersonItem =>
    (drawn[i] ??= {
      ...{ key: 0, x: 0, y: 0, z: 0, heading: 0, phase: 0, swing: 0 },
      ...{ arm: 0, fold: 0, look: 0, row: -1, splash: undefined },
    });

  /** REQ-096: gives somebody their mark, and moves them while they shake it off or look at it. */
  function wear(item: PersonItem, splash: Splash | undefined) {
    item.splash = splash;
    const pose = splashPose(splash);
    if (!pose) return;
    item.heading += pose.turn;
    // An arm that waves goes on waving.
    if (item.arm !== 0) return;
    item.arm = pose.arm;
    item.fold = pose.fold;
  }

  function writeBlotch(slot: number, { splash, look }: PersonItem) {
    if (!splash) {
      blotches.setW(slot, 0);
      return;
    }
    if (splash.load === "paint") paint.setHex(splash.colour);
    else paint.copy(TOPS[look % TOPS.length] as Color).multiplyScalar(WET);
    blotches.setXYZW(slot, paint.r, paint.g, paint.b, coverOf(splash));
  }

  /** Uploads the marks of those in the picture, and wipes all once after the last one is gone. */
  function showBlotches(marks: boolean) {
    if (marks) uploadSlots(blotches, 0, people.count);
    else if (marked) {
      blotches.array.fill(0);
      uploadSlots(blotches, 0, PERSON_PLACES);
    }
    marked = marks;
  }

  /** Puts somebody between two steps on the ground, with their mark. */
  function stand(
    item: PersonItem,
    kind: ReturnType<typeof createBetween>,
    id: number,
    share: number,
    splash: Splash | undefined,
  ) {
    kind.blend(id, item, share);
    item.y = options.heightAt(item.x, item.z);
    wear(item, splash);
  }

  /** The people in the street, in the records that are used again. */
  function placePeople(share: number) {
    const { pedestrians, aftermath } = simulation;
    // The drivers who yell and the guests of the bus come before the crowd: when more people are in
    // view than there are places, the end of the list has none.
    const personItems = aftermath.drivers.map((driver, i) => {
      const { id, x, z, heading, phase, pace, shouting, waving, line } = driver;
      const [up, swing, rate] = WAVE;
      const item = itemAt(i);
      Object.assign(item, { x, z, heading, phase });
      item.key = -1 - id;
      item.swing = pace > 0 ? SWING : 0;
      item.arm = waving > 0 ? up + swing * Math.sin(rate * waving) : driver.raise;
      item.fold = driver.fold;
      item.look = driverLook(id);
      item.row = shouting > 0 ? SHOUTS.length + line : -1;
      stand(item, before.drivers, id, share, simulation.splashOf("driver", id));
      return item;
    });
    for (const { id, x, z, heading, phase, pace, arm, look } of simulation.guests) {
      const item = itemAt(personItems.length);
      const swing = pace > 0 ? SWING : 0;
      Object.assign(item, { x, z, heading, phase, arm, look, swing, fold: 0, row: -1 });
      stand(item, before.guests, id, share, simulation.splashOf("guest", id));
      personItems.push(item);
    }
    for (const person of pedestrians) {
      const item = itemAt(personItems.length);
      writePose(graph.walk, person, item);
      item.phase = person.phase;
      item.key = person.id;
      item.swing = legSwing(person);
      item.arm = armRaise(person);
      item.fold = 0;
      item.look = person.look;
      item.row = person.shouting > 0 ? person.line : -1;
      stand(item, before.people, person.id, share, person.splash);
      personItems.push(item);
    }
    return personItems;
  }

  /** The cars and the people where they are drawn, the same for all cameras. */
  function placeAll(share: number) {
    const carItems = simulation
      .carBoxes()
      .map((box, i) => {
        const car = simulation.cars[i] as TrafficCar;
        before.cars.blend(car.id, box, share);
        return { ...box, y: options.heightAt(box.x, box.z), car };
      })
      .filter(({ car }) => !simulation.aftermath.battered.has(car.id));
    const poseOf = (id: number) => {
      const driven = motion.of(id) ?? STILL;
      return isOutside(id) ? { ...driven, driver: 0 } : driven;
    };
    const kind = (ofMenu: boolean) =>
      carItems.filter(({ car }) => isMenuType(car.variant) === ofMenu);
    return {
      share,
      /** The cameras that have drawn it. */
      drawnBy: new Set<Camera>(),
      ...{ poseOf, others: kind(false), ofMenu: kind(true), persons: placePeople(share) },
    };
  }
  let placed: ReturnType<typeof placeAll> | undefined;

  /**
   * REQ-104: the heights and the ways between two steps are asked for once for each picture, however many
   * cameras it has. A camera that comes again, more time or a step begin the next picture.
   */
  function placedFor(camera: Camera, share: number) {
    if (stepped || placed?.share !== share || placed.drawnBy.has(camera)) placed = placeAll(share);
    placed.drawnBy.add(camera);
    return placed;
  }

  function draw(camera: Camera, layout: BubbleLayout, share: number, clear: number) {
    const eye = camera.position;
    const { poseOf, others, ofMenu, persons } = placedFor(camera, share);
    const away = ({ x, y, z }: Point) => Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    cars.begin();
    drawnCars = packInstances(others, eye, frustum, CAR_DRAW_DISTANCE, CAR_RADIUS, (item) => {
      cars.put(item.car, item, poseOf(item.car.id), away(item));
    });
    cars.end();
    menuCars.begin();
    const pack = <T extends Point>(items: readonly T[], write: (item: T) => void) =>
      packInstances(items, eye, frustum, CAR_DRAW_DISTANCE, MENU_RADIUS, write);
    drawnCars += pack(ofMenu, (item) => {
      menuCars.put(item.car, item, poseOf(item.car.id), away(item));
    });
    const hit = Array.from(menuWrecks.all(), (item) => ({ ...pointOf(item.body), item }));
    pack(hit, ({ item, ...point }) => {
      menuCars.put(item, item.place, item.pose, away(point), item.harm);
    });
    menuCars.end();
    const personMatrices = people.instanceMatrix.array as Float32Array;
    // REQ-061: whoever stands right before the camera of a scene would fill the picture.
    const seen = persons.filter(({ x, z }) => Math.hypot(x - eye.x, z - eye.z) >= clear);
    const marks = seen.some(({ splash }) => splash !== undefined);
    const writePerson = (item: PersonItem, slot: number) => {
      writeTransform(personMatrices, slot, item.x, item.y, item.z, item.heading);
      const near = Math.hypot(item.x - eye.x, item.z - eye.z) < ANIMATE_DISTANCE;
      walks.setXYZW(slot, item.phase, near ? item.swing : 0, item.arm, item.fold);
      setColour(tops, slot, TOPS, item.look);
      setColour(legs, slot, LEGS, item.look >>> 4);
      setColour(skins, slot, SKINS, item.look >>> 8);
      setColour(hairs, slot, HAIRS, item.look >>> 12);
      if (marks) writeBlotch(slot, item);
    };
    people.count = packInstances(
      seen,
      ...([eye, frustum, DRAW_DISTANCE, 1.2, writePerson, PERSON_PLACES] as const),
    );
    if (bubbles) {
      const shouting = seen.filter(({ row }) => row >= 0);
      const write = (item: PersonItem, slot: number) =>
        bubbles.write(slot, item.x, item.y, item.z, item.row, layout.fitFor(item.key));
      const most = PERSON_PLACES;
      bubbles.show(packInstances(shouting, eye, frustum, BUBBLE_DISTANCE, 1, write, most));
    }
    for (const attribute of personAttributes) uploadSlots(attribute, 0, people.count);
    showBlotches(marks);
  }

  let life: LayerLife | undefined;
  /** REQ-090: tells who of the bus is in the street now. */
  let guests: (() => readonly Guest[]) | undefined;

  function reportCrash(crash: PlayerCrash) {
    // People nearby stop and look (REQ-028).
    simulation.alarm(crash.point[0], crash.point[1]);
    options.onCrash?.(crash);
  }

  /** REQ-058: a tank keeps its place and most of its speed on top of a car. */
  function rollOver<T extends MovingCar & Flying>(car: T, vehicle: PlayerVehicle, who: Who): T {
    ramming = who;
    const crushed = simulation.crushCars(car, vehicle, who);
    ramming = undefined;
    let next = car;
    for (const { id, point, normal, closing } of crushed) {
      next = { ...next, speed: next.speed * keepRolling("parked", vehicle) };
      if (closing >= CRASH_SPEED)
        reportCrash({ kind: "car", id, point, normal, impactSpeed: closing, who });
    }
    return next;
  }

  return {
    object3d,
    simulation,
    /** REQ-026: who must stay when the crowd gets smaller. A new layer asks for the tests again. */
    protection: createProtection(),
    /** REQ-088: hangs the late part of the street life on the layer, or takes it off. */
    attach(next: LayerLife | undefined) {
      life = next;
    },
    /** REQ-090: draws the guests of the bus, whom `next` names in each step, or no more. */
    host(next: (() => readonly Guest[]) | undefined) {
      guests = next;
    },
    /** REQ-088: a player broke something; whoever saw it may say so. */
    harm(broken: Broken) {
      life?.harm(broken);
    },
    /** REQ-087: the fences and hedges of the dogs; undefined where nobody has a dog. */
    fenceBetween: options.fenceBetween,
    /** REQ-026: the most people at once. */
    most: (options.pedestrianRing ?? PEDESTRIAN_RING).target,
    /** The lanes on which the traffic drives, with the turns at the cut ends of the streets. */
    graph,
    /** REQ-103: how a vehicle of the menu looks in the traffic; `simulation.admit` lets it come. */
    dress(variant: number, forms: MenuForms) {
      menuCars.add(variant, forms);
    },
    /** REQ-073: draws each kind of car once unseen, until the returned function runs. */
    rehearse(): () => void {
      const undo = [cars.rehearse(), wrecks.rehearse()];
      return () => {
        for (const step of undo) step();
      };
    },
    /**
     * REQ-080: frees what the graphics card holds for the layer once it is out of the game. The
     * parked cars go on in their meshes.
     */
    dispose() {
      menuCars.dispose();
      cars.dispose();
      object3d.remove(...cars.meshes);
      wrecks.dispose();
      for (const child of object3d.children as unknown as Drawn[]) freeMesh(child);
    },
    /** False until the first step: before it the streets are empty. */
    get begun(): boolean {
      return begun;
    },
    /**
     * One fixed step of `seconds` around the players. The cameras are those of the last picture: nothing
     * new appears where one of them looks, and nothing there goes (REQ-026).
     */
    step(seconds: number, view: NpcView, cameras: readonly Camera[]) {
      const start = performance.now();
      begun = stepped = true;
      time += seconds;
      for (const { contacts } of touches.values())
        for (const [id, at] of contacts) if (time - at > REARM_SECONDS) contacts.delete(id);
      keepPoses();
      // REQ-026: nothing new appears in view, and nothing in view is removed.
      const eyes = cameras.map(({ position }) => position);
      const sights = cameras.map((camera) => seenBy(camera, new Frustum()));
      const seesUpTo =
        (distance: number) =>
        (x: number, z: number, halfLength = 0) =>
          eyes.some((eye, i) => {
            if (Math.hypot(x - eye.x, z - eye.z) > distance) return false;
            probe.radius = halfLength > USUAL_HALF ? MENU_RADIUS : USUAL_RADIUS;
            probe.center.set(x, options.heightAt(x, z) + 1, z);
            return (sights[i] as Frustum).intersectsSphere(probe);
          });
      const canSee = seesUpTo(DRAW_DISTANCE);
      const canSeeCar = seesUpTo(CAR_DRAW_DISTANCE);
      simulation.step(seconds, { ...view, guests: guests?.(), canSee, canSeeCar });
      stepMs = performance.now() - start;
      life?.step({ seconds, view, eyes, canSee });
      const { aftermath } = simulation;
      aftermath.heal(OWN_SHAPES - simulation.wrecks.length - (view.dentedPolice ?? 0), eyes);
      const own = ownMeshes();
      syncWrecks(own);
      // One who drives on can flash the headlights too (REQ-078). Mostly nobody asks: no car was hit.
      const driverOf = (id: number) =>
        isOutside(id) ? 0 : simulation.cars.some((car) => car.id === id && car.flash) ? 2 : 1;
      wrecks.update(seconds, aftermath.waits, driverOf);
      menuWrecks.update(seconds, aftermath.waits, driverOf);
      looseParts.step(seconds);
      skidMarks.step(seconds, simulation.wrecks);
      steam.step(
        seconds,
        own.map(({ id, body }) => ({ body, steam: (aftermath.damageOf(id) as CarDamage).steam })),
      );
      const { cars: now } = simulation;
      motion.step(
        seconds,
        now,
        now.map((car) => carPose(graph, car)),
      );
    },
    /**
     * REQ-104: puts everybody whom this camera sees where they are between the last two steps. Call it
     * for each view right before the view is drawn: all views share the same meshes.
     */
    show({ camera, seconds, share, clear = 0 }: Shown) {
      options.profile?.begin("npcDraw");
      seenBy(camera, frustum);
      const eye = camera.position;
      const layout = layoutOf(camera);
      // The long lines come first, so the shouts make way for them.
      layout.begin(camera, seconds);
      life?.show({ eye, frustum, share, layout, clear });
      const bodyOf = (id: number, body: Body) => before.bodies.at(id, body, share);
      wrecks.stand(bodyOf);
      menuWrecks.stand(bodyOf);
      // One new mesh for a hit in each picture is enough, however many cameras it has.
      if (stepped) wrecks.refresh();
      draw(camera, layout, share, clear);
      stepped = false;
      options.profile?.end("npcDraw");
    },
    /**
     * Frees the player's car from NPC cars and thrown cars. A crash (the start of a contact at
     * CRASH_SPEED or more) throws the hit traffic car off its lane (REQ-039) or pushes the hit
     * wreck again, and goes to onCrash once. The player's car keeps the part of its speed that
     * the push leaves; any touch of a wreck pushes it. A traffic car that the player only presses
     * against gives way too, after PRESS_SECONDS (REQ-068). A soft one (the bicycle) only stops
     * there. Call it once in each step for each player who drives.
     */
    collideCar<T extends MovingCar & Flying>(car: T, vehicle: PlayerVehicle, who: Who): T {
      if (vehicle.crushes) return rollOver(car, vehicle, who);
      const touch = touchOf(who);
      const { contacts, pressing } = touch;
      const result = simulation.collideCar(car, vehicle);
      const target = result.hit ?? result.wreck;
      const pressed = result.hit && result.impact > 0 && result.hit.id === pressing.id;
      const seconds = pressed ? pressing.seconds + FLIGHT_STEP : 0;
      touch.pressing = { id: result.hit?.id ?? -1, seconds };
      if (!target) return result.car;
      const last = contacts.get(target.id);
      contacts.set(target.id, time);
      const fresh = last === undefined || time - last >= REARM_SECONDS - 1e-9;
      const crashed = fresh && result.impact >= CRASH_SPEED;
      const [aside, ahead] = wayOf(car);
      const { point, normal, impact } = result;
      const [vx, vz] = [car.speed * aside, car.speed * ahead];
      // REQ-093: the bicycle moves nothing and hurts nobody; from 5 km/h the driver gets out.
      if (vehicle.soft) {
        if (fresh && result.hit) simulation.bump(result.hit, { point, vx, vz }, impact, who);
        return result.car;
      }
      const hit: Hit = { point, normal, mass: vehicle.mass, vx, vz };
      ramming = who;
      const struck = result.wreck
        ? simulation.pushWreck(result.wreck, hit, crashed, who)
        : result.hit && (crashed || seconds >= PRESS_SECONDS)
          ? simulation.throwCar(result.hit, result.hitSpeed, hit, crashed, who)
          : undefined;
      ramming = undefined;
      if (crashed) {
        reportCrash({ kind: "car", id: target.id, point, normal, impactSpeed: impact, who });
      }
      if (!struck) return result.car;
      const [kickX, kickZ] = struck.kick;
      return { ...result.car, speed: car.speed + kickX * aside + kickZ * ahead };
    },
    /**
     * REQ-067: the car of a player comes down on this car at `speed` m/s (stepCarSession), which is no
     * crash of its own for onCrash.
     */
    landOn(
      id: number,
      point: readonly [number, number],
      speed: number,
      { mass }: PlayerVehicle,
      who: Who,
    ) {
      touchOf(who).contacts.set(id, time);
      ramming = who;
      simulation.pressDown(id, point, closingFor(speed, mass), who);
      ramming = undefined;
      simulation.alarm(...point);
    },
    /** REQ-082: the tank rolls over these police cars, which have left their chase. */
    overrun(police: readonly (Pose & { readonly speed: number })[]) {
      for (const pose of police) simulation.takePolice(pose);
    },
    /** REQ-082: parts of a parked car fall on the road, as those of the traffic. */
    scatter,
    /** REQ-082: how many damaged cars have a shape of their own. */
    get ownShapes(): number {
      return wrecks.size;
    },
    get stats() {
      return {
        cars: simulation.cars.length,
        pedestrians: simulation.pedestrians.length,
        drawnCars,
        drawnPedestrians: people.count,
        drawnBubbles: bubbles?.mesh.count ?? 0,
        wrecks: simulation.wrecks.length,
        /** REQ-068: damaged cars in the traffic, parts on the road, skid marks and steam. */
        battered: simulation.aftermath.battered.size,
        looseParts: looseParts.count,
        skidMarks: skidMarks.count,
        steam: steam.count,
        stepMs,
        /** REQ-028: what each NPC does, and the latest reactions. */
        states: simulation.states(),
        events: [...simulation.events],
      };
    },
  };
}

/** Fetches and checks roadgraph.json. */
export async function loadRoadGraph(url: URL, fetchFile: FetchFile): Promise<RoadGraph> {
  return parseRoadGraph(await (await fetchFile(url)).json());
}
