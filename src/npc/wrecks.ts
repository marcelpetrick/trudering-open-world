// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars thrown by the player's car (REQ-039): each wreck leaves the instanced batch and
 * becomes its own mesh that follows its rigid body (pileup.ts), dented where it is hit or lands,
 * with broken glass and blinking hazard lights. The pile-up decides when a wreck goes.
 */
import { Mesh, MeshStandardMaterial, type BufferAttribute, type Object3D } from "three";
import { bodyHeading, fromBodyFrame, toBodyFrame, type Body } from "./flight";
import { newDamage, type CarDamage } from "./crashDamage";
import {
  BROKEN_LAMP,
  BUMPER_MIDDLE,
  HAZARD_OFF,
  HAZARD_ON,
  bumperPiece,
  createWreckGeometry,
  lampPiece,
  prepareWreckShapes,
} from "./look";
import { crushScale, type Wreck } from "./pileup";
import { applyDent, dentDepth, hazardLit } from "./wreck";

export { MAX_WRECKS } from "./pileup";

/** A crash of the player's car into an NPC car, in the form of the player's damage model. */
export interface NpcCrash {
  readonly kind: "car";
  /** The hit car; a thrown car keeps its id (REQ-051 counts each car once in a while). */
  readonly id: number;
  /** World [x, z] of the contact on the NPC car. */
  readonly point: readonly [number, number];
  /** Unit [x, z] from the NPC car towards the player's car. */
  readonly normal: readonly [number, number];
  /** Closing speed along the normal in m/s. */
  readonly impactSpeed: number;
}

/** A hit on a wreck: the world point, the unit world direction it pushes the body in, m/s. */
export interface WreckHit {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dent: readonly [number, number, number];
  readonly speed: number;
}

/** A pane cracks from this hit speed (km/h) and shatters from SHATTER_KMH (as REQ-036). */
const CRACK_KMH = 15;
const SHATTER_KMH = 35;
const PANES = { front: 1, rear: 2, lowX: 3, highX: 4 } as const;

/** Cracked glass: some corners of its splinters shine, at most this bright (linear). */
const CRAZE = 0.55;
const crazing = (corner: number) => ((Math.imul(corner + 1, 0x9e3779b1) >>> 16) / 65536) ** 4;

/** Vertex colours with a red channel of 2 or more glow (the hazard lamps). */
const GLOW = "totalEmissiveRadiance += step(2.0, vColor.r) * 0.1 * vColor.rgb;";
/** Scales lamp colours above 1 down to keep their hue in the lit surface colour. */
const CLAMP =
  "diffuseColor.rgb /= max(1.0, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));";

function createWreckMaterial() {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.05,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>\n${CLAMP}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${GLOW}`);
  };
  material.customProgramCacheKey = () => "NPC wreck";
  return material;
}

/** A hanging bumper turns down this far (rad) about the side that still holds, and swings out. */
const HANG = 0.17;
const SWING_OUT = 0.12;

/** Something that comes off a car: its place and heading in the world, and its length (m). */
export interface Loose {
  readonly kind: "bumper" | "cap" | "glass";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly length: number;
}

interface Shown {
  readonly id: number;
  readonly mesh: Mesh;
  readonly rest: Float32Array;
  readonly offsets: Float32Array;
  readonly hazard: { readonly start: number; readonly count: number };
  readonly glass: Map<number, number>;
  readonly pieces: Uint8Array;
  /** The damage as drawn (REQ-068). */
  damage: CarDamage;
  body: Body;
  time: number;
  lit: boolean;
}

function setLamps(wreck: Shown, lit: boolean) {
  const colours = wreck.mesh.geometry.getAttribute("color") as BufferAttribute;
  const [r, g, b] = lit ? HAZARD_ON : HAZARD_OFF;
  for (let i = 0; i < wreck.hazard.count; i++) colours.setXYZ(wreck.hazard.start + i, r, g, b);
  colours.needsUpdate = true;
  wreck.lit = lit;
}

/** The mesh stands on its bottom centre; the body turns about the centre of its box. */
function place(wreck: Shown, crushed: number) {
  const { body, mesh } = wreck;
  // It stands upright while a tank presses it down (REQ-058).
  mesh.scale.y = crushScale(crushed);
  const [x, y, z] = fromBodyFrame(body, 0, -body.halfHeight, 0);
  mesh.position.set(x, y, z);
  mesh.quaternion.set(body.qx, body.qy, body.qz, body.qw);
}

/** The pane a push hits, from its direction and place in the mesh frame; 0 for none. */
export function paneOf(direction: readonly number[], point: readonly number[]): number {
  const [dx = 0, dy = 0, dz = 0] = direction;
  if (Math.abs(dy) > Math.max(Math.abs(dx), Math.abs(dz))) {
    // From above (the roof pushed down) the front or rear window breaks; never from below.
    if (dy > 0) return 0;
    return (point[2] ?? 0) >= 0 ? PANES.front : PANES.rear;
  }
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? PANES.lowX : PANES.highX;
  return dz < 0 ? PANES.front : PANES.rear;
}

/**
 * Keeps the wrecks as children of `parent`. New wrecks copy the shadow settings and layers of
 * `template` (the batch of NPC cars). `onShatter` hears the world centre of each pane that
 * shatters, for the falling glass. Without `hazards` the lamps stay dark: nobody is in the car.
 */
export function createWrecks(
  parent: Object3D,
  template: Object3D,
  onShatter?: (at: { x: number; y: number; z: number }, body: Body, id: number) => void,
  hazards = true,
) {
  prepareWreckShapes();
  const material = createWreckMaterial();
  const shown = new Map<number, Shown>();

  function create(wreck: Wreck): Shown {
    const { geometry, hazard, pieces } = createWreckGeometry(wreck.variant, wreck.paint);
    const mesh = new Mesh(geometry, material);
    mesh.name = "NPC wreck";
    mesh.castShadow = template.castShadow;
    mesh.receiveShadow = true;
    mesh.layers.mask = template.layers.mask;
    parent.add(mesh);
    const rest = Float32Array.from(geometry.getAttribute("position").array);
    const item: Shown = {
      id: wreck.id,
      mesh,
      rest,
      offsets: new Float32Array(rest.length),
      hazard,
      glass: new Map(),
      pieces,
      damage: newDamage(),
      body: wreck.body,
      time: 0,
      lit: false,
    };
    setLamps(item, hazards);
    shown.set(wreck.id, item);
    return item;
  }

  function remove(item: Shown) {
    parent.remove(item.mesh);
    item.mesh.geometry.dispose();
    shown.delete(item.id);
  }

  /** The world centre of a pane of the wreck. */
  function paneCentre(item: Shown, pane: number) {
    const panes = item.mesh.geometry.getAttribute("pane");
    const sum = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < panes.count; i++) {
      if (panes.getX(i) !== pane) continue;
      for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (item.rest[i * 3 + k] ?? 0);
      count += 1;
    }
    const [x = 0, y = 0, z = 0] = sum.map((value) => value / Math.max(1, count));
    const [wx, wy, wz] = fromBodyFrame(item.body, x, y - item.body.halfHeight, z);
    return { x: wx, y: wy, z: wz };
  }

  function breakGlass(item: Shown, pane: number, kmh: number) {
    if (pane === 0 || kmh < CRACK_KMH - 1e-9) return;
    const previous = item.glass.get(pane) ?? 0;
    if (previous === 2) return;
    const state = kmh >= SHATTER_KMH - 1e-9 || previous === 1 ? 2 : 1;
    item.glass.set(pane, state);
    const geometry = item.mesh.geometry;
    const panes = geometry.getAttribute("pane");
    if (state === 1) {
      const colours = geometry.getAttribute("color") as BufferAttribute;
      for (let i = 0; i < panes.count; i++) {
        if (panes.getX(i) !== pane) continue;
        const bright = CRAZE * crazing(i);
        colours.setXYZ(i, 0.03 + bright, 0.04 + 1.15 * bright, 0.05 + 1.25 * bright);
      }
      colours.needsUpdate = true;
      return;
    }
    const indices: number[] = [];
    for (let i = 0; i < panes.count; i++) {
      if (item.glass.get(panes.getX(i)) !== 2) indices.push(i);
    }
    geometry.setIndex(indices);
    onShatter?.(paneCentre(item, pane), item.body, item.id);
  }

  /** Puts every vertex at its place: the dents first, then the bumpers that hang or are lost. */
  function reshape(item: Shown) {
    const { geometry } = item.mesh;
    const positions = geometry.getAttribute("position") as BufferAttribute;
    const array = positions.array as Float32Array;
    for (let i = 0; i < array.length; i++) {
      array[i] = (item.rest[i] ?? 0) + (item.offsets[i] ?? 0);
    }
    const { halfLength, halfWidth } = item.body;
    item.damage.bumpers.forEach((bumper, end) => {
      if (bumper === "on") return;
      const hinge = (item.damage.hinges[end] ?? 1) * halfWidth;
      const nose = (end === 0 ? 1 : -1) * halfLength;
      const drop = Math.sign(hinge) * HANG;
      const [cos, sin] = [Math.cos(drop), Math.sin(drop)];
      item.pieces.forEach((piece, i) => {
        if (piece !== bumperPiece(end)) return;
        const at = 3 * i;
        const [x = 0, y = 0, z = 0] = array.subarray(at, at + 3);
        // A lost one shrinks to a point inside the car.
        if (bumper === "lost") {
          array.set([0, 0.4, 0], at);
          return;
        }
        const [dx, dy] = [x - hinge, y - BUMPER_MIDDLE];
        const out = (Math.abs(dx) * SWING_OUT * nose) / halfLength;
        const turned = [hinge + dx * cos - dy * sin, BUMPER_MIDDLE + dx * sin + dy * cos];
        array.set([...turned, z + out], at);
      });
    });
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }

  /** A place of the car (its own frame, from the ground up) in the world. */
  function at({ body }: Shown, x: number, y: number, z: number) {
    const [wx, wy, wz] = fromBodyFrame(body, x, y - body.halfHeight, z);
    return { x: wx, y: wy, z: wz };
  }

  return {
    get size() {
      return shown.size;
    },
    has(id: number) {
      return shown.has(id);
    },
    /** One mesh per wreck, at the pose of its body; meshes of wrecks that went are dropped. */
    sync(wrecks: readonly Wreck[]) {
      for (const item of [...shown.values()]) {
        if (!wrecks.some(({ id }) => id === item.id)) remove(item);
      }
      for (const wreck of wrecks) {
        const item = shown.get(wreck.id) ?? create(wreck);
        item.body = wreck.body;
        place(item, wreck.crushed ?? 0);
      }
    },
    /** Dents the wreck at the hit and cracks or shatters the pane there. */
    dent(id: number, hit: WreckHit) {
      const item = shown.get(id);
      if (!item) return;
      const { body } = item;
      const [x, y, z] = toBodyFrame(body, hit.x, hit.y, hit.z);
      const [dx, dy, dz] = toBodyFrame(
        body,
        body.x + hit.dent[0],
        body.y + hit.dent[1],
        body.z + hit.dent[2],
      );
      const lift = body.halfHeight;
      applyDent(item.rest, item.offsets, {
        x,
        y: y + lift,
        z,
        dx,
        dy,
        dz,
        depth: dentDepth(hit.speed),
      });
      reshape(item);
      breakGlass(item, paneOf([dx, dy, dz], [x, y, z]), hit.speed * 3.6);
    },
    /**
     * REQ-068: shows the damage of a car: broken lamps, a bumper that hangs or is lost. Returns
     * what has come off since the last call.
     */
    wear(id: number, damage: CarDamage): Loose[] {
      const item = shown.get(id);
      if (!item) return [];
      const before = item.damage;
      item.damage = {
        ...damage,
        ...{ bumpers: [...damage.bumpers], hinges: [...damage.hinges] },
        ...{ lamps: [...damage.lamps], caps: [...damage.caps] },
      };
      const loose: Loose[] = [];
      const { halfLength, halfWidth } = item.body;
      const heading = bodyHeading(item.body);
      const colours = item.mesh.geometry.getAttribute("color") as BufferAttribute;
      const drop = (kind: Loose["kind"], corner: number, x: number, y: number, z: number) => {
        const [side, end] = [corner % 2 === 0 ? 1 : -1, corner < 2 ? 1 : -1];
        const length = kind === "bumper" ? 2 * halfWidth : 0;
        loose.push({ kind, ...at(item, side * x, y, end * z), heading, length });
      };
      for (let corner = 0; corner < 4; corner++) {
        if (damage.caps[corner] && !before.caps[corner])
          drop("cap", corner, halfWidth + 0.1, 0.31, halfLength - 0.78);
        if (!damage.lamps[corner] || before.lamps[corner]) continue;
        drop("glass", corner, halfWidth - 0.26, 0.6, halfLength + 0.1);
        item.pieces.forEach((piece, i) => {
          if (piece === lampPiece(corner)) colours.setXYZ(i, ...BROKEN_LAMP);
        });
        colours.needsUpdate = true;
      }
      damage.bumpers.forEach((bumper, end) => {
        if (bumper === "lost" && before.bumpers[end] !== "lost")
          drop("bumper", 2 * end, 0, BUMPER_MIDDLE, halfLength + 0.1);
      });
      if (damage.bumpers.some((bumper, end) => bumper !== before.bumpers[end])) reshape(item);
      return loose;
    },
    /** Blinks the hazard lights of the cars that nobody drives. */
    update(seconds: number, waits: (id: number) => boolean = () => hazards) {
      for (const item of shown.values()) {
        item.time += seconds;
        const lit = waits(item.id) && hazardLit(item.time);
        if (lit !== item.lit) setLamps(item, lit);
      }
    },
  };
}
