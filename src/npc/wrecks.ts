// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars thrown by the player's car (REQ-039): each wreck leaves the instanced batch and
 * becomes its own mesh that follows its rigid body (pileup.ts), dented where it is hit or lands,
 * with broken glass and blinking hazard lights. The pile-up decides when a wreck goes.
 */
import { Mesh, MeshStandardMaterial, type BufferAttribute, type Object3D } from "three";
import { fromBodyFrame, toBodyFrame, type Body } from "./flight";
import { HAZARD_OFF, HAZARD_ON, createWreckGeometry, prepareWreckShapes } from "./look";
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

interface Shown {
  readonly id: number;
  readonly mesh: Mesh;
  readonly rest: Float32Array;
  readonly offsets: Float32Array;
  readonly hazard: { readonly start: number; readonly count: number };
  readonly glass: Map<number, number>;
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
    const { geometry, hazard } = createWreckGeometry(wreck.variant, wreck.paint);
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
        if (panes.getX(i) === pane && i % 9 < 2) colours.setXYZ(i, 0.26, 0.33, 0.37);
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
      const geometry = item.mesh.geometry;
      const positions = geometry.getAttribute("position") as BufferAttribute;
      const array = positions.array as Float32Array;
      for (let i = 0; i < array.length; i++) {
        array[i] = (item.rest[i] ?? 0) + (item.offsets[i] ?? 0);
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      breakGlass(item, paneOf([dx, dy, dz], [x, y, z]), hit.speed * 3.6);
    },
    /** Blinks the hazard lights. */
    update(seconds: number) {
      for (const item of shown.values()) {
        item.time += seconds;
        const lit = hazardLit(item.time);
        if (lit !== item.lit) setLamps(item, lit);
      }
    },
  };
}
