// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: one house, made when its door opens and freed when the player leaves. It has its own
 * scene in the frame of the house, so the world outside costs no draw call meanwhile.
 */
import {
  BackSide,
  type BufferGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  type Texture,
  type WebGLRenderer,
} from "three";
import { landings } from "../audio/bridge";
import { type Character, poseCharacter } from "../character";
import { raisePose } from "../character/pose";
import type { Orbit } from "../game/orbitCamera";
import { blendWalker, type MoveInput, spawnWalker, stepWalker } from "../game/walker";
import type { BubbleCanvas } from "../npc/bubbles";
import { createRng, mixSeed } from "../rng";
import { Brush, type Stuff } from "./brush";
import { createRoomCamera } from "./camera";
import { type HouseFacts, toHouse } from "./facts";
import { furnish } from "./furnish";
import { createLights } from "./light";
import { createPerson, whoIsHome } from "./people";
import { light } from "../look/light";
import { withoutLampMap } from "../night/lampMap";
import { createPlan, type Rect, type Room, STOREY } from "./plan";
import { drawShell } from "./shell";
import { createStyle } from "./style";
import { createTextures, TILE_METRES } from "./textures";
import { createWalk, START } from "./walk";

/** The brightness of the picture inside. */
export const EXPOSURE = 0.9;
/** The strength of the sun and of the light from everywhere by day. */
const SUN = 2.4;
const SKY = 2.95;
/** REQ-075: what is left of the view from the windows at night (linear). */
const NIGHT_VIEW = [0.03, 0.045, 0.1] as const;
/** The view from the windows: a cylinder of this size (m), with the lawn at height 0. */
const VIEW = { radius: 34, height: 50, ground: 0.345 } as const;

/**
 * The materials stay for the whole session, so their shaders are made once; only the pictures in
 * them change from house to house.
 */
const MATERIALS: Readonly<Record<Stuff | "view", MeshLambertMaterial | MeshBasicMaterial>> = {
  plain: new MeshLambertMaterial({ vertexColors: true }),
  wood: new MeshLambertMaterial({ vertexColors: true }),
  planks: new MeshLambertMaterial({ vertexColors: true }),
  tile: new MeshLambertMaterial({ vertexColors: true }),
  cloth: new MeshLambertMaterial({ vertexColors: true }),
  paper: new MeshLambertMaterial({ vertexColors: true }),
  art: new MeshLambertMaterial({ vertexColors: true }),
  leaf: new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
  glow: new MeshBasicMaterial({ vertexColors: true, color: 0xffffff }),
  shade: new MeshBasicMaterial({ transparent: true, depthWrite: false }),
  view: new MeshBasicMaterial({ side: BackSide, fog: false }),
};

export interface HouseOptions {
  readonly facts: HouseFacts;
  /** The figure of the player, which moves into the house. */
  readonly player: Character;
  /** A foot of the player has landed; the speed is in m/s. */
  readonly onStep: (speed: number) => void;
  readonly createCanvas: () => BubbleCanvas;
}

/** The size of what is freed at the end, for the test. */
export interface Freed {
  geometries: number;
  textures: number;
}

export function createHouse({ facts, player: figure, createCanvas, onStep }: HouseOptions) {
  const player = figure.group;
  const plan = createPlan(facts);
  const style = createStyle(plan);
  const { placed, stays } = furnish(plan);
  const lights = createLights(plan);
  const stay = whoIsHome(plan, stays);

  const brush = new Brush();
  drawShell(brush, plan, style, lights, placed);
  for (const [i, { thing, room, x, z, heading, box, solids }] of placed.entries()) {
    const floor = room.level * STOREY;
    brush.lit(lights.get(room)).at(x, floor, z, heading);
    thing.draw(brush, style.look, createRng(mixSeed(facts.seed, 6, i)));
    if (solids.length === 0) continue;
    // A soft shade on the floor all round.
    brush.lit().at(0, floor + 0.019, 0);
    for (const { x0, x1, z0, z1 } of thing.solids ? solids : [box]) {
      const m = 0.13;
      const rect: Rect = {
        x0: Math.max(room.x0, x0 - m),
        x1: Math.min(room.x1, x1 + m),
        z0: Math.max(room.z0, z0 - m),
        z1: Math.min(room.z1, z1 + m),
      };
      brush.face(
        [
          [rect.x0, 0, rect.z1],
          [rect.x1, 0, rect.z1],
          [rect.x1, 0, rect.z0],
          [rect.x0, 0, rect.z0],
        ],
        0xffffff,
        {
          stuff: "shade",
          uv: [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        },
      );
    }
  }

  const pictures = createTextures(facts.seed, style.pattern);
  const textures = new Set<Texture>(Object.values(pictures));
  for (const [name, metres] of Object.entries(TILE_METRES))
    pictures[name as keyof typeof TILE_METRES].repeat.setScalar(1 / metres);
  for (const [name, picture] of Object.entries(pictures))
    MATERIALS[name as keyof typeof pictures].map = picture;

  const scene = new Scene();
  const geometries = new Set<BufferGeometry>();
  for (const [stuff, geometry] of brush.build()) {
    const mesh = new Mesh(geometry, MATERIALS[stuff]);
    mesh.name = `inside ${stuff}`;
    mesh.castShadow = stuff !== "shade" && stuff !== "glow";
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    geometries.add(geometry);
    scene.add(mesh);
  }
  const outside = new CylinderGeometry(VIEW.radius, VIEW.radius, VIEW.height, 48, 1, true);
  geometries.add(outside);
  const view = new Mesh(outside, MATERIALS.view);
  view.name = "inside view";
  view.position.y = VIEW.height * (0.5 - VIEW.ground);
  scene.add(view);
  // The lawn below the windows, in the green of the picture. The material shows back sides.
  const lawn = new PlaneGeometry(2 * VIEW.radius, 2 * VIEW.radius);
  const places = lawn.getAttribute("uv");
  for (let i = 0; i < places.count; i++) places.setY(i, places.getY(i) * 0.3);
  geometries.add(lawn);
  const ground = new Mesh(lawn, MATERIALS.view);
  ground.name = "inside view";
  ground.rotation.x = Math.PI / 2;
  ground.position.y = -0.4;
  scene.add(ground);

  // The corners carry the light of the room; these add a little shape and the spots of the sun.
  const sky = new HemisphereLight(0xffffff, 0xf2ebe0);
  const fill = new DirectionalLight(0xfff4e4, 0.3);
  fill.position.set(3, 6, -4);
  const sun = new DirectionalLight(0xffe2b8);
  const [hall] = plan.rooms as [Room, ...Room[]];
  const [low, high] = [
    Math.min(...plan.rooms.map(({ x0 }) => x0)),
    Math.max(...plan.rooms.map(({ x1 }) => x1)),
  ];
  const middle = { x: (low + high) / 2, z: hall.z1 / 2 };
  const size = Math.hypot(high - low, hall.z1) / 2 + 3;
  sun.target.position.set(middle.x, STOREY / 2, middle.z);
  let shone = -1;
  /** The light of the world outside falls in (REQ-079). At night the lamps of the room burn (REQ-075). */
  function shine() {
    const { now, version } = light;
    if (version === shone) return;
    shone = version;
    const { x, y, z } = now.toSun;
    const { x: sx, z: sz } = toHouse({ x: 0, z: 0, heading: facts.heading }, x, z);
    sun.position.set(middle.x + sx / 4, STOREY / 2 + y / 4, middle.z + sz / 4);
    const lamps = now.lamps;
    const between = (day: number, night: number) => day + (night - day) * lamps;
    sun.intensity = SUN * between(now.sun, 0);
    sky.intensity = SKY * between(now.sky, 1);
    const [red, green, blue] = NIGHT_VIEW;
    MATERIALS.view.color.setRGB(between(1, red), between(1, green), between(1, blue));
  }
  shine();
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -size,
    right: size,
    top: size,
    bottom: -size,
    near: 1,
    far: 90,
  });
  // The figure of the player is on the layer of the things that move.
  sun.shadow.camera.layers.enableAll();
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.01;
  scene.add(sky, fill, sun, sun.target);

  const person = stay && createPerson(plan, stay, createCanvas);
  if (person) scene.add(person.figure, person.bubble);
  const walk = createWalk(plan, placed, stay?.seat === 0 ? [{ x: stay.x, z: stay.z }] : []);
  let walker = spawnWalker(START.x, START.z, START.heading, walk.world);
  let previous = walker;
  const frame = blendWalker(walker, walker, 0);
  const camera = new PerspectiveCamera(66, 1, 0.06, 120);
  camera.layers.enableAll();
  const eye = createRoomCamera(walk.airAt);
  const home = player.parent;
  scene.add(player);

  return {
    facts,
    plan,
    placed,
    scene,
    camera,
    frame,
    /** What the person says now. */
    says: () => person?.says,
    walker: () => walker,
    level: walk.level,
    roomAt: walk.roomAt,
    /** One step of 60 Hz; the yaw of the camera is that of the house. */
    step(input: MoveInput, yaw: number) {
      previous = walker;
      walker = stepWalker(walker, input, yaw, walk.world);
      landings(previous.stride, walker.stride, walker).forEach(() => onStep(walker.speed));
    },
    /** True when the player can open the door to go out. */
    atDoor: () => walk.atDoor(walker.x, walker.z, walker.heading),
    /** One picture: the player between two steps, the person and the camera. */
    update(orbit: Orbit, rest: number, seconds: number) {
      blendWalker(previous, walker, rest, frame);
      // The gait stands the figure on its own smoothed ground, as outside.
      player.position.set(frame.x, frame.y, frame.z);
      player.rotation.y = frame.heading;
      poseCharacter(figure, raisePose(frame.pose, frame.figureY - frame.y));
      person?.update(seconds, { x: walker.x, z: walker.z, room: walk.roomAt(walker.x, walker.z) });
      const { x, y, z, look, hidden } = eye.place(orbit, frame, seconds);
      camera.position.set(x, y, z);
      if (hidden) {
        // From the eyes of the player.
        const flat = Math.cos(orbit.pitch);
        camera.lookAt(
          x + Math.sin(orbit.yaw) * flat,
          y - Math.sin(orbit.pitch),
          z + Math.cos(orbit.yaw) * flat,
        );
      } else camera.lookAt(look.x, look.y, look.z);
      person?.bubble.quaternion.copy(camera.quaternion);
      player.visible = !hidden;
    },
    /** Draws the picture; the brightness of the world outside stays as it was. */
    draw(renderer: Pick<WebGLRenderer, "info" | "render" | "toneMappingExposure">, aspect: number) {
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      shine();
      const outside = renderer.toneMappingExposure;
      renderer.toneMappingExposure = EXPOSURE;
      try {
        renderer.info.reset();
        withoutLampMap(() => {
          renderer.render(scene, camera);
        });
      } finally {
        renderer.toneMappingExposure = outside;
      }
    },
    /** What the tests in the browser read. */
    state() {
      const { x, z, heading } = walker;
      const { stairs, passages, rooms } = plan;
      const level = walk.level();
      const at = walk.roomAt(x, z);
      return {
        kind: facts.kind,
        level,
        stairs,
        passages,
        player: { x, y: frame.y, z, heading },
        camera: camera.position.toArray(),
        room: at && rooms.indexOf(at),
        rooms,
        says: person?.says,
      };
    },
    /** Puts the player at a place of a storey (tests and pictures). */
    place(x: number, z: number, heading: number, level: 0 | 1) {
      walk.setLevel(level);
      walker = previous = spawnWalker(x, z, heading, walk.world);
    },
    /** Frees all that this house has made, and gives the figure of the player back. */
    dispose(): Freed {
      home?.add(player);
      player.visible = true;
      person?.dispose();
      for (const thing of [...geometries, ...textures]) thing.dispose();
      for (const name of Object.keys(pictures)) MATERIALS[name as keyof typeof pictures].map = null;
      sun.shadow.dispose();
      scene.clear();
      return { geometries: geometries.size, textures: textures.size };
    },
  };
}
export type House = ReturnType<typeof createHouse>;
