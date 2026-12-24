// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-066: the marks of sliding tyres: dark rubber on the street, brown earth elsewhere. One draw
 * call while any mark is left. The pieces lie in a ring buffer: the oldest one makes room, and each
 * one fades away.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
} from "three";
import type { GroundHeight } from "./debris";

export const MAX_TYRE_MARKS = 1200;
/** A mark is gone after this time (s). */
export const MARK_SECONDS = 24;
/** A new piece once the wheel has moved this far (m); a longer jump starts a new strip. */
const PIECE = 0.35;
const JUMP = 3;
const WIDTH = 0.2;
const LIFT = 0.014;
const OPACITY = 0.62;
/** The colours fade in steps of this time (s). */
const FADE_STEP = 0.25;
const RUBBER = [0.012, 0.012, 0.014] as const;
const EARTH = [0.12, 0.075, 0.04] as const;

/** A wheel on the ground: its number, its place, its slide 0 to 1, and soft ground under it. */
export interface MarkWheel {
  readonly wheel: number;
  readonly x: number;
  readonly z: number;
  readonly strength: number;
  readonly soft: boolean;
}

type Edge = readonly [x: number, y: number, z: number][];
interface Strip {
  readonly x: number;
  readonly z: number;
  /** The end of the last piece, for the start of the next one. */
  readonly edge?: Edge;
}

export function createTyreMarks(parent: Object3D, groundAt: GroundHeight) {
  const geometry = new BufferGeometry();
  const dynamic = (name: string, size: number) => {
    const attribute = new BufferAttribute(new Float32Array(MAX_TYRE_MARKS * 4 * size), size);
    attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const position = dynamic("position", 3);
  const color = dynamic("color", 4);
  geometry.setIndex(
    Array.from({ length: MAX_TYRE_MARKS }, (_, i) =>
      [0, 2, 1, 1, 2, 3].map((k) => i * 4 + k),
    ).flat(),
  );
  const mesh = new Mesh(
    geometry,
    new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.name = "tyre marks";
  mesh.frustumCulled = false;
  mesh.visible = false;
  parent.add(mesh);

  const strips = new Map<number, Strip>();
  /** Birth time and opacity of the piece in each slot. */
  const born = new Float64Array(MAX_TYRE_MARKS);
  const opacity = new Float32Array(MAX_TYRE_MARKS);
  /** The pieces first to next - 1 are alive; a piece n lies in the slot n % MAX_TYRE_MARKS. */
  let first = 0;
  let next = 0;
  let clock = 0;
  let faded = 0;

  function edgeAt(x: number, z: number, dx: number, dz: number): Edge {
    const half = WIDTH / 2 / Math.hypot(dx, dz);
    return [-1, 1].map((side) => {
      const [px, pz] = [x + side * dz * half, z - side * dx * half];
      return [px, groundAt(px, pz) + LIFT, pz];
    });
  }

  function addPiece(from: Strip, to: MarkWheel): Edge {
    const [dx, dz] = [to.x - from.x, to.z - from.z];
    const end = edgeAt(to.x, to.z, dx, dz);
    const slot = next % MAX_TYRE_MARKS;
    const corners = [...(from.edge ?? edgeAt(from.x, from.z, dx, dz)), ...end];
    const tone = to.soft ? EARTH : RUBBER;
    opacity[slot] = OPACITY * to.strength;
    born[slot] = clock;
    corners.forEach(([x, y, z], corner) => {
      position.setXYZ(slot * 4 + corner, x, y, z);
      color.setXYZW(slot * 4 + corner, tone[0], tone[1], tone[2], OPACITY * to.strength);
    });
    for (const attribute of [position, color]) {
      attribute.addUpdateRange(slot * 4 * attribute.itemSize, 4 * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    next += 1;
    first = Math.max(first, next - MAX_TYRE_MARKS);
    return end;
  }

  function follow(wheel: MarkWheel) {
    const strip = strips.get(wheel.wheel);
    const moved = strip ? Math.hypot(wheel.x - strip.x, wheel.z - strip.z) : Infinity;
    if (strip && moved < PIECE) return;
    const { x, z } = wheel;
    strips.set(
      wheel.wheel,
      strip && moved <= JUMP ? { x, z, edge: addPiece(strip, wheel) } : { x, z },
    );
  }

  function fade() {
    faded = 0;
    while (first < next && clock - (born[first % MAX_TYRE_MARKS] as number) >= MARK_SECONDS)
      first++;
    if (first === next) {
      first = next = 0;
      return;
    }
    // The pieces that are gone stay in the buffer: they are clear.
    for (let slot = 0; slot < Math.min(next, MAX_TYRE_MARKS); slot++) {
      const left = Math.max(0, 1 - (clock - (born[slot] as number)) / MARK_SECONDS);
      for (let corner = 0; corner < 4; corner++)
        color.setW(slot * 4 + corner, left * (opacity[slot] as number));
    }
    color.clearUpdateRanges();
    color.needsUpdate = true;
  }

  return {
    /** Pieces on the ground, at most MAX_TYRE_MARKS. */
    get count() {
      return next - first;
    },
    /** One step: the wheels that touch the ground draw, and the old marks fade. */
    step(dt: number, wheels: readonly MarkWheel[]) {
      clock += dt;
      faded += dt;
      const sliding = wheels.filter(({ strength }) => strength > 0);
      for (const wheel of strips.keys())
        if (!sliding.some((other) => other.wheel === wheel)) strips.delete(wheel);
      sliding.forEach(follow);
      if (faded >= FADE_STEP) fade();
      geometry.setDrawRange(0, 6 * Math.min(next, MAX_TYRE_MARKS));
      mesh.visible = next > 0;
    },
  };
}
