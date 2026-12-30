// SPDX-License-Identifier: GPL-3.0-or-later
// Street life: markings, lights, lamps, signs, bus stops, hedges, fences, bins and speed traps.
import {
  Camera,
  CanvasTexture,
  CircleGeometry,
  Color,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Sphere,
  SRGBColorSpace,
  Vector3,
} from "three";
import type { BufferAttribute, BufferGeometry, Material, Object3D } from "three";
import type { FetchFile } from "../guard/worldFetch";
import type { Wreck } from "../cars/pileup";
import { placesOf } from "../look/eyes";
import { cullRanges } from "../look/ranges";
import { dimWithLight } from "../look/unlit";
import type { LightState as NpcLightState } from "../npc/traffic";
import { patchShader, ROAD_MATERIALS } from "../roads/materials";
import { uploadSlots } from "../uploadSlots";
import { createBarrierMaterial } from "./barrierLook";
import { createBarrierMesh, reserveBoxes, uploadVertices } from "./barrierMesh";
import { barrierPieces, spareBoxes, type Stretch } from "./barriers";
import { buildFurniture, emptyStreetLife } from "./furniture";
import type { BusStopRecord, StreetLifeData } from "./furniture";
import { signalGroups } from "./approaches";
import { instanceFurniture } from "./instances";
import { createPacking, EVERYTHING, type Sight, type StreetVisibility } from "./packing";
import { instanceParkedCars } from "./parkedCars";
import { lensColor, lensMatrix, lightState, type LightState } from "./lights";
import { groundHeight, markingGeometry, markingMesh } from "./markings";
import type { StreetGround } from "./markings";
import { drawSignAtlas, SIGN_ATLAS_SIZE } from "./signFaces";
import type { Painter } from "./signFaces";
import type { PostKind } from "./posts";
import type { Knock } from "./shoved";
import { createShovedCars } from "./shovedCars";
import { pedAspect, type CarAspect, type PedAspect } from "./signals";
import { createSpeedTrapWatch, flashOpacity } from "./speedTrap";
import type { Point2, SpeedTrapHit } from "./speedTrap";

export type { StreetLifeData } from "./furniture";
export type { SpeedTrapHit } from "./speedTrap";
export type { RoadHeight, StreetGround } from "./markings";
export { createSpeedFlash } from "./overlay";

/** The posts of the street life that can be knocked over (REQ-041). */
export type StreetPostKind = Exclude<PostKind, "streetName">;

export interface CanvasLike {
  width: number;
  height: number;
  getContext(type: "2d"): Painter | null;
}

/** Each lens is a flat polygon with this many sides (and triangles). */
const LENS_SIDES = 6;
const VIEW_CELL = 16;
const PROP_VIEW_DISTANCE = 400;

/** What each light shows and when, worked out with the road graph (src/npc/lights.ts). */
export interface SignalTimes {
  readonly approaches: StreetLifeData["signalApproaches"];
  /** Seconds that the lights at a node are behind the clock. */
  readonly offsets: ReadonlyMap<number, number>;
  readonly signals: readonly { readonly group: number; readonly offset: number }[];
}

/** What is left out at bus stops of the world data, found by position (REQ-059, A-60). */
const STOP_REPAIRS: readonly Partial<BusStopRecord>[] = [
  // The survey has this shelter as a building, so all three would stand in its walls. The look
  // draws that building as a shelter (SHELTER in src/look/houseRules.ts).
  { x: -40.19, z: 400.75, shelter: false, bench: false, bin: false },
  // Its bin would stand on the carriageway.
  { x: 294.34, z: -709.52, bin: false },
  // Three of the stops in front of the Feldbergschule: the survey has their shelters too.
  { x: -1887.28, z: -562.27, shelter: false, bench: false },
  { x: -1892.95, z: -553.48, shelter: false, bench: false },
  { x: -1893.15, z: -580.9, shelter: false, bench: false },
];

/**
 * Fills missing lists, so an older or partial file still loads, and repairs five bus stops. The
 * stops keep their order, because names such as "stopBin:27" count on it. Without the fixed cameras
 * (hasFixedCameras) their meshes, posts and gates are all gone.
 */
export function parseStreetLife(json: unknown, fixedCameras = true): StreetLifeData {
  if (typeof json !== "object" || json === null)
    throw new Error("streetlife.json must hold an object");
  const data = { ...emptyStreetLife(), ...(json as Partial<StreetLifeData>) };
  const busStops = data.busStops.map((stop) => ({
    ...stop,
    ...STOP_REPAIRS.find(({ x, z }) => x === stop.x && z === stop.z),
  }));
  return { ...data, busStops, speedTraps: fixedCameras ? data.speedTraps : [] };
}

/**
 * REQ-021: a lit lens of a traffic light gets larger from 35 m on, up to 2.5 times, so that its colour
 * can be seen from far away. In the picture it then keeps its size. The lit lenses are known by their
 * colour: a dark one has no strong part, and only the street lamps have much blue.
 */
function growFarSignals(shader: { vertexShader: string }) {
  shader.vertexShader = shader.vertexShader.replace(
    "#include <begin_vertex>",
    `#include <begin_vertex>
    if ( max( instanceColor.r, instanceColor.g ) > 0.5 && instanceColor.b < 0.55 ) {
      float away = length( ( modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz );
      transformed.xy *= clamp( away / 35.0, 1.0, 2.5 );
      transformed.z += 0.1;
    }`,
  );
}

/** What a view shows of the street, and from where it was chosen (REQ-104). */
function createSight() {
  const frustum = new Frustum();
  const projection = new Matrix4();
  const probe = new Sphere();
  let hadCamera = false;
  const sight = {
    ...{ x: Infinity, z: Infinity, reach: EVERYTHING.reach },
    sees: ((point, radius) =>
      !hadCamera || frustum.intersectsSphere(probe.set(point, radius))) as StreetVisibility,
    /** Goes to the cell round this place; true when it is another one. */
    goTo(eye: Point2) {
      const x = Math.round(eye.x / VIEW_CELL) * VIEW_CELL;
      const z = Math.round(eye.z / VIEW_CELL) * VIEW_CELL;
      if (x === sight.x && z === sight.z) return false;
      const reach: StreetVisibility = (point) =>
        Math.hypot(point.x - x, point.z - z) <= PROP_VIEW_DISTANCE;
      Object.assign(sight, { x, z, reach });
      return true;
    },
    /** Looks through this camera, or to all sides; true when that is not the same as before. */
    lookThrough(camera: Camera | undefined) {
      const same = Boolean(camera) === hadCamera;
      hadCamera = Boolean(camera);
      if (!camera) return !same;
      camera.updateMatrixWorld();
      VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (same && projection.equals(VIEW)) return false;
      frustum.setFromProjectionMatrix(projection.copy(VIEW));
      return true;
    },
  };
  return sight;
}
const VIEW = new Matrix4();
/** Who looks when nobody says it: the one view of the game or of a test. */
const ALONE = {};

function named(name: string, part: Mesh): Mesh {
  part.name = name;
  return part;
}

function mesh(
  name: string,
  geometry: BufferGeometry,
  material: Material,
  triangles: number,
): Mesh | null {
  return triangles === 0 ? null : named(name, new Mesh(geometry, material));
}

/**
 * Batches street life by material and repeated shape. `ground.road` is the drawn road surface
 * (the roads' RoadHeight), so markings sit on the asphalt; off the road `ground.terrain` counts.
 */
export function createStreetLife(data: StreetLifeData, ground: StreetGround, canvas: CanvasLike) {
  const heightAt = groundHeight(ground);
  canvas.width = SIGN_ATLAS_SIZE.width;
  canvas.height = SIGN_ATLAS_SIZE.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Street life needs a 2D canvas.");
  drawSignAtlas(context);
  const atlas = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  atlas.colorSpace = SRGBColorSpace;

  const solidMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const furniture = buildFurniture(
    { ...emptyStreetLife(), signs: data.signs, hedges: data.hedges, fences: data.fences },
    heightAt,
  );
  const props = instanceFurniture(data, heightAt, solidMaterial);
  const group = new Group();
  group.name = "Street life";
  const parked = instanceParkedCars(data.parkedCars, heightAt);
  const shoved = parked && createShovedCars(group, parked);
  /** Where the views of the last picture were from. */
  let viewers = placesOf(0, 0);
  // REQ-059: spare boxes for the rests of torn fences and hedges.
  const pieces = barrierPieces(data);
  const spares = spareBoxes(pieces);
  const solidTriangles = furniture.solid.triangles;
  reserveBoxes(furniture.solid, spares);
  const solidGeometry = furniture.solid.geometry();
  const barriers = createBarrierMesh(solidGeometry, pieces, spares, heightAt);
  const faceGeometry = furniture.faces.geometry();
  const lines = markingGeometry(data.markings, data.manholes, heightAt);
  const lineTriangles = (lines.getIndex() as BufferAttribute).count / 3;
  const paint = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    // Blended into the photo of the ground far away, as the streets are.
    transparent: true,
  });
  paint.onBeforeCompile = (shader) => patchShader(shader, ROAD_MATERIALS.paint, true);
  const solid = mesh("Street furniture", solidGeometry, createBarrierMaterial(), solidTriangles);
  if (solid) cullRanges(solid, barriers.ranges);
  const parts: (Object3D | null)[] = [
    lineTriangles === 0 ? null : named("Road markings", markingMesh(lines, paint)),
    solid,
    furniture.faces.triangles === 0
      ? null
      : named(
          "Traffic signs",
          dimWithLight(
            new Mesh(faceGeometry, new MeshBasicMaterial({ map: atlas, alphaTest: 0.5 })),
          ),
        ),
  ];

  // `matrix` is where the lens is drawn: `base` moved with its post (REQ-041).
  const lenses = props.lenses.map((lens) => ({
    lens,
    base: lensMatrix(lens),
    matrix: lensMatrix(lens),
    center: new Vector3().setFromMatrixPosition(lensMatrix(lens)),
    radius: lens.radius,
  }));
  type Lens = (typeof lenses)[number];
  const dark = new Set<string>();
  const lamps = lenses.filter(({ lens }) => lens.kind === "lamp");
  const glow = new MeshBasicMaterial({ toneMapped: false });
  glow.onBeforeCompile = growFarSignals;
  const lights = new InstancedMesh(new CircleGeometry(1, LENS_SIDES), glow, lenses.length);
  lights.name = "Lights";
  lights.frustumCulled = false;
  const colors = new InstancedBufferAttribute(new Float32Array(lenses.length * 3), 3);
  lights.instanceColor = colors;
  if (lenses.length) parts.push(lights);
  parts.push(...props.meshes);

  for (const part of parts) if (part) group.add(part);
  if (parked) group.add(parked.mesh);

  const watch = createSpeedTrapWatch(data.speedTraps);
  let groupOf = signalGroups(data.signalApproaches);
  /** Without a road graph all lights follow the clock itself. */
  let times: SignalTimes = { approaches: [], offsets: new Map(), signals: [] };
  const flashedAt = data.speedTraps.map(() => -Infinity);
  const color = new Color();
  const flashes = (now: number) => flashedAt.map((time) => flashOpacity(now - time));
  let clock = 0;
  let states = new Map([[0, lightState(0, flashes(0))]]);
  /** What the junctions that are `offset` seconds behind the clock show. */
  const stateAt = (offset = 0) => states.get(offset) as LightState;
  /** One for each view, as long as its camera is there. */
  const sights = new WeakMap<object, ReturnType<typeof createSight>>();
  /** What the buffers hold now, and the number of that view: none is after the first of a picture. */
  let shown: Sight | undefined;
  let shownAt = Infinity;

  const paintLens = ({ lens }: Lens, slot: number) => {
    const isDark = lens.post !== undefined && dark.has(lens.post);
    lights.setColorAt(slot, color.setRGB(...lensColor(lens, stateAt(lens.offset), isDark)));
  };
  const lensPacking = createPacking(
    lights,
    lenses,
    [lights.instanceMatrix, colors],
    (entry, slot) => {
      lights.setMatrixAt(slot, entry.matrix);
      paintLens(entry, slot);
    },
  );
  lensPacking.update(EVERYTHING);
  function recolor() {
    lensPacking.slots.forEach(paintLens);
    uploadSlots(colors, 0, lensPacking.slots.length);
  }

  // The vertices of each moved traffic sign as built, so every pose starts from them.
  const builtSigns = new Map<string, { position: Float32Array; normal: Float32Array }>();
  const point = new Vector3();
  const turn = new Matrix3();
  function moveSign(ref: number, pose: Matrix4) {
    const range = furniture.signRanges[ref];
    if (!range) return;
    turn.getNormalMatrix(pose);
    for (const [geometry, [first, end], key] of [
      [solidGeometry, range.solid, `solid:${ref}`],
      [faceGeometry, range.faces, `faces:${ref}`],
    ] as const) {
      const position = geometry.getAttribute("position") as BufferAttribute;
      const normal = geometry.getAttribute("normal") as BufferAttribute;
      const built = builtSigns.get(key) ?? {
        position: (position.array as Float32Array).slice(first * 3, end * 3),
        normal: (normal.array as Float32Array).slice(first * 3, end * 3),
      };
      builtSigns.set(key, built);
      for (let i = first; i < end; i++) {
        point.fromArray(built.position, (i - first) * 3).applyMatrix4(pose);
        point.toArray(position.array, i * 3);
        point
          .fromArray(built.normal, (i - first) * 3)
          .applyMatrix3(turn)
          .normalize();
        point.toArray(normal.array, i * 3);
      }
      uploadVertices(geometry, ["position", "normal"], first, end - first);
    }
  }

  /** Moves the instance `name` and its lenses by `pose`; dark lenses are unlit. */
  function moveNamed(name: string, pose: Matrix4, isDark: boolean) {
    props.setPose(name, pose);
    if (isDark) dark.add(name);
    else dark.delete(name);
    const moved = lenses.filter(({ lens }) => lens.post === name);
    for (const { center, matrix, base } of moved) {
      center.setFromMatrixPosition(matrix.multiplyMatrices(pose, base));
    }
    lensPacking.refresh(moved);
  }

  return {
    group,
    carHost: parked?.host,
    drawCalls: group.children.length,
    triangles:
      lineTriangles +
      solidTriangles +
      furniture.faces.triangles +
      props.triangles +
      (parked?.triangles ?? 0) +
      lenses.length * LENS_SIDES,
    /** REQ-075: the place of the glass of each street lamp that shines; a bent or broken one is dark. */
    eachLamp(visit: (x: number, y: number, z: number) => void) {
      for (const { lens, center } of lamps)
        if (!dark.has(lens.post as string)) visit(center.x, center.y, center.z);
    },
    /** The car aspect of signal group 0 and group 1 where the lights follow the clock itself. */
    get aspect() {
      return stateAt().car;
    },
    /** REQ-021: gives each junction its main road and its place in the cycle. */
    followTimes(next: SignalTimes) {
      times = next;
      groupOf = signalGroups(next.approaches);
      const phases = new Map(next.signals.map((phase, i) => [`signal:${i}`, phase]));
      for (const { lens } of lenses) Object.assign(lens, phases.get(lens.post as string));
      const offsets = new Set([
        0,
        ...next.offsets.values(),
        ...next.signals.map((one) => one.offset),
      ]);
      states = new Map([...offsets].map((offset) => [offset, lightState(clock - offset, [])]));
      recolor();
    },
    /** What the signal for people with this place in the list shows (REQ-026). */
    walkLight(signal: number): PedAspect {
      const { group, offset } = times.signals[signal] ?? { group: 0, offset: 0 };
      return pedAspect(clock - offset, group);
    },
    /** The light for a traffic lane that ends at `node` with `heading` (REQ-026). */
    trafficLightState(node: number, heading: number): NpcLightState {
      const group = groupOf(node, heading);
      if (group === undefined) return "off";
      const aspect = stateAt(times.offsets.get(node)).car[group] as CarAspect;
      return aspect === "redAmber" ? "red" : aspect;
    },
    /** Runs the light cycle (`seconds` of game time) and the camera flashes (`now` in ms). */
    update(seconds: number, now: number) {
      clock = seconds;
      let changed = false;
      for (const [offset, state] of states) {
        const next = lightState(seconds - offset, flashes(now));
        if (next.key === state.key) continue;
        states.set(offset, next);
        changed = true;
      }
      if (changed) recolor();
    },
    /**
     * Pack the nearby instances that can be seen, including when the view turns in place. So many
     * `ownShapes` of damaged cars are in use outside the street (REQ-082). REQ-104: `cameras` are
     * those of all views, in the order in which a picture draws them, and `view` is one of them.
     * Without them there is one view, whatever its camera is.
     */
    updateView(view: Point2 | Camera, ownShapes = 0, cameras: readonly Camera[] = []) {
      const camera = view instanceof Camera ? view : undefined;
      const eye = view instanceof Camera ? view.position : view;
      const at = Math.max(0, cameras.indexOf(view as Camera));
      // The damaged cars are the same for all views, so they come once for each picture.
      if (at <= shownAt) {
        const others = cameras.filter((one) => one !== view);
        viewers = placesOf(eye.x, eye.z, others);
        shoved?.view(viewers, ownShapes);
      }
      shownAt = at;
      const owner = cameras.length > 0 ? view : ALONE;
      const sight = sights.get(owner) ?? createSight();
      sights.set(owner, sight);
      const moved = sight.goTo(eye);
      const turned = sight.lookThrough(camera);
      if (!moved && !turned && sight === shown) {
        parked?.follow();
        return;
      }
      shown = sight;
      props.update(sight);
      parked?.update(sight, eye);
      lensPacking.update(sight);
    },
    /**
     * Moves a bent or fallen post (REQ-041) by `pose` from where it stands: its instance, or
     * its vertices for a traffic sign, and its lenses. A dark post shows its lenses unlit.
     */
    setPostPose(kind: StreetPostKind, ref: number, pose: Matrix4, isDark: boolean) {
      if (kind === "sign") {
        moveSign(ref, pose);
        return;
      }
      moveNamed(`${kind}:${ref}`, pose, isDark);
    },
    /** Moves a broken piece of furniture (REQ-059) by `pose`, named as in things.ts. */
    setThingPose(name: string, pose: Matrix4) {
      moveNamed(name, pose, true);
    },
    /** Shows only the stretches of a fence or hedge piece that stand (REQ-059, barriers.ts). */
    setBarrier: (ref: number, standing: readonly Stretch[]) => barriers.set(ref, standing),
    /** REQ-073: draws each kind of parked car once unseen, until the returned function runs. */
    rehearse(): () => void {
      const undo = [parked?.rehearse(), shoved?.rehearse()];
      return () => {
        for (const step of undo) step?.();
      };
    },
    /** REQ-098: a parked car that nobody has touched has left its place for good. */
    hideParked(row: number) {
      parked?.take([row]);
    },
    /** REQ-059: draws the parked cars that were shoved away or pressed where they are now. */
    showShoved(cars: readonly Wreck[], ownShapes = 0) {
      shoved?.show(cars, viewers, ownShapes);
    },
    /** REQ-059: dents a shoved car where it was hit. Returns what falls off it (REQ-082). */
    dentShoved: (knock: Knock) => shoved?.dent(knock),
    /** Checks one car tick against the cameras that stand; returns the hit to show in the HUD. */
    observeCar(
      previous: Point2,
      next: Point2,
      beforeSpeed: number,
      now: number,
      afterSpeed = beforeSpeed,
    ): SpeedTrapHit | null {
      const hit = watch.observe(previous, next, beforeSpeed, now, afterSpeed);
      // A camera that was knocked over takes no pictures (REQ-059).
      if (!hit || dark.has(`camera:${hit.index}`)) return null;
      flashedAt[hit.index] = now;
      return hit;
    },
    /** Opacity of the red full-screen flash at `now` (ms). */
    flashOpacity(now: number): number {
      return Math.max(0, ...flashes(now));
    },
  };
}

export type StreetLife = ReturnType<typeof createStreetLife>;

export async function loadStreetLife(
  url: URL,
  fetchFile: FetchFile,
  ground: StreetGround,
  canvas: CanvasLike,
  fixedCameras = true,
) {
  const json: unknown = await (await fetchFile(url)).json();
  return createStreetLife(parseStreetLife(json, fixedCameras), ground, canvas);
}
