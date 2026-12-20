// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * NPC cars hit by the player's car: each leaves the instanced batch and becomes its own mesh,
 * dented at the impact point, with blinking hazard lights. A wreck goes when it has been out
 * of view for a while (owner 2026-12-15).
 */
import { Mesh, MeshStandardMaterial, type BufferAttribute, type Object3D } from "three";
import type { Pose } from "./graph";
import { HAZARD_OFF, HAZARD_ON, createWreckGeometry, prepareWreckShapes } from "./look";
import type { TrafficCar } from "./traffic";
import { applyDent, dentDepth, hazardLit, toCarFrame, turnToCarFrame } from "./wreck";

/** A crash of the player's car into an NPC car, in the form of the player's damage model. */
export interface NpcCrash {
  readonly kind: "car";
  /** World [x, z] of the contact on the NPC car. */
  readonly point: readonly [number, number];
  /** Unit [x, z] from the NPC car towards the player's car. */
  readonly normal: readonly [number, number];
  /** Closing speed along the normal in m/s. */
  readonly impactSpeed: number;
}

/** At most this many wrecks at once: with the two batches, 4 draw calls. */
export const MAX_WRECKS = 2;
/** A wreck out of view this long (s) is taken off the road. */
export const UNSEEN_SECONDS = 1;
/** Height of the dent centre above the ground: bumper height. */
const DENT_HEIGHT = 0.55;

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

interface Wreck {
  readonly id: number;
  readonly mesh: Mesh;
  readonly rest: Float32Array;
  readonly offsets: Float32Array;
  readonly hazard: { readonly start: number; readonly count: number };
  readonly glass: Map<number, number>;
  time: number;
  unseen: number;
  lit: boolean;
}

function setLamps(wreck: Wreck, lit: boolean) {
  const colours = wreck.mesh.geometry.getAttribute("color") as BufferAttribute;
  const [r, g, b] = lit ? HAZARD_ON : HAZARD_OFF;
  for (let i = 0; i < wreck.hazard.count; i++) colours.setXYZ(wreck.hazard.start + i, r, g, b);
  colours.needsUpdate = true;
  wreck.lit = lit;
}

/**
 * Keeps the wrecks as children of `parent`. New wrecks copy the shadow settings and layers of
 * `template` (the batch of NPC cars).
 */
export function createWrecks(parent: Object3D, template: Object3D, max = MAX_WRECKS) {
  prepareWreckShapes();
  const material = createWreckMaterial();
  const wrecks = new Map<number, Wreck>();

  function create(car: TrafficCar, pose: Pose, y: number): Wreck {
    const { geometry, hazard } = createWreckGeometry(car.variant, car.paint);
    const mesh = new Mesh(geometry, material);
    mesh.name = "NPC wreck";
    mesh.position.set(pose.x, y, pose.z);
    mesh.rotation.y = pose.heading;
    mesh.castShadow = template.castShadow;
    mesh.receiveShadow = true;
    mesh.layers.mask = template.layers.mask;
    parent.add(mesh);
    const rest = Float32Array.from(geometry.getAttribute("position").array);
    const wreck: Wreck = {
      id: car.id,
      mesh,
      rest,
      offsets: new Float32Array(rest.length),
      hazard,
      glass: new Map(),
      time: 0,
      unseen: 0,
      lit: false,
    };
    setLamps(wreck, true);
    wrecks.set(car.id, wreck);
    car.stalled = Infinity;
    car.speed = 0;
    return wreck;
  }

  function dent(wreck: Wreck, pose: Pose, crash: NpcCrash) {
    const [x, z] = toCarFrame(pose, crash.point[0], crash.point[1]);
    const [dx, dz] = turnToCarFrame(pose.heading, -crash.normal[0], -crash.normal[1]);
    applyDent(wreck.rest, wreck.offsets, {
      x,
      y: DENT_HEIGHT,
      z,
      dx,
      dy: 0,
      dz,
      depth: dentDepth(crash.impactSpeed),
    });
    const geometry = wreck.mesh.geometry;
    const positions = geometry.getAttribute("position") as BufferAttribute;
    const array = positions.array as Float32Array;
    for (let i = 0; i < array.length; i++) {
      array[i] = (wreck.rest[i] ?? 0) + (wreck.offsets[i] ?? 0);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const kmh = crash.impactSpeed * 3.6;
    if (kmh < 15 - 1e-9) return;
    const pane = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 3 : 4) : dz < 0 ? 1 : 2;
    const previous = wreck.glass.get(pane) ?? 0;
    if (previous === 2) return;
    const state = kmh >= 35 - 1e-9 || previous === 1 ? 2 : 1;
    wreck.glass.set(pane, state);
    const panes = geometry.getAttribute("pane");
    if (state === 1) {
      const colours = geometry.getAttribute("color") as BufferAttribute;
      for (let i = 0; i < panes.count; i++) {
        if (panes.getX(i) === pane && i % 9 < 2) colours.setXYZ(i, 0.26, 0.33, 0.37);
      }
      colours.needsUpdate = true;
    } else {
      const indices: number[] = [];
      for (let i = 0; i < panes.count; i++) {
        if (wreck.glass.get(panes.getX(i)) !== 2) indices.push(i);
      }
      geometry.setIndex(indices);
    }
  }

  function remove(wreck: Wreck) {
    parent.remove(wreck.mesh);
    wreck.mesh.geometry.dispose();
    wrecks.delete(wreck.id);
  }

  return {
    get size() {
      return wrecks.size;
    },
    has(id: number) {
      return wrecks.has(id);
    },
    /**
     * Dents the car the player hit, turning it into a wreck first. When all `max` wrecks are
     * taken, the one out of view longest (the oldest of equals) goes, and its car ID is
     * returned so that the car can leave the road too.
     */
    hit(car: TrafficCar, pose: Pose, y: number, crash: NpcCrash): number | undefined {
      let wreck = wrecks.get(car.id);
      let evicted: number | undefined;
      if (!wreck) {
        if (wrecks.size >= max) {
          const old = [...wrecks.values()].reduce((a, b) => (b.unseen > a.unseen ? b : a));
          remove(old);
          evicted = old.id;
        }
        wreck = create(car, pose, y);
      }
      dent(wreck, pose, crash);
      return evicted;
    },
    /**
     * Blinks the hazard lights and drops wrecks whose car is gone or that were out of view for
     * UNSEEN_SECONDS. Returns the IDs of the cars whose wrecks went out of view.
     */
    update(
      seconds: number,
      visible: (mesh: Mesh) => boolean,
      alive: (id: number) => boolean,
    ): number[] {
      const unseen: number[] = [];
      for (const wreck of [...wrecks.values()]) {
        if (!alive(wreck.id)) {
          remove(wreck);
          continue;
        }
        wreck.time += seconds;
        wreck.unseen = visible(wreck.mesh) ? 0 : wreck.unseen + seconds;
        if (wreck.unseen > UNSEEN_SECONDS) {
          remove(wreck);
          unseen.push(wreck.id);
          continue;
        }
        const lit = hazardLit(wreck.time);
        if (lit !== wreck.lit) setLamps(wreck, lit);
      }
      return unseen;
    },
  };
}
