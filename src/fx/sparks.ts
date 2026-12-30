// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-038: sparks and a scratch line behind a bumper that drags over the asphalt. The glowing
 * points and their motion streaks are two draw calls while any spark lives; the marks are one
 * more from the first mark on, as they stay on the road.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  type Object3D,
} from "three";
import type { ScrapeSource } from "../car/scrape";
import { GRAVITY, type GroundHeight } from "./debris";
import { emissionCount } from "./explosion";
import { between, createRandom, type Random } from "./random";

export const MAX_SPARKS = 600;
export const MAX_MARKS = 400;
/** Air drag on the sideways and forward motion, in 1/s. */
const DRAG = 1.5;
/** Share of the falling speed kept by a bounce, and of the sliding speed. */
const BOUNCE = 0.35;
const FRICTION = 0.6;
/** A streak shows where the spark was this long ago (s). */
const STREAK_SECONDS = 0.05;
/** A new mark once the corner has moved this far (m); a longer jump starts a new line. */
const MARK_STEP = 0.4;
const MARK_JUMP = 2;
const MARK_WIDTH = 0.08;
const MARK_LIFT = 0.012;
const HOT = [1, 0.92, 0.55] as const;
const ORANGE = [1, 0.42, 0.06] as const;

export interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

/** Colour at a share t of the life: hot yellow, cooling to orange, fading to black (additive). */
export function sparkColor(t: number): [number, number, number] {
  const glow = 1 - t * t;
  return ([0, 1, 2] as const).map((i) => (HOT[i] + (ORANGE[i] - HOT[i]) * t) * glow) as [
    number,
    number,
    number,
  ];
}

/** One step of a spark: drag, gravity, and a bounce with friction on the ground. */
export function stepSpark(spark: Spark, dt: number, groundAt: GroundHeight): void {
  const slow = Math.exp(-DRAG * dt);
  spark.vx *= slow;
  spark.vz *= slow;
  spark.vy -= GRAVITY * dt;
  spark.x += spark.vx * dt;
  spark.y += spark.vy * dt;
  spark.z += spark.vz * dt;
  spark.age += dt;
  const ground = groundAt(spark.x, spark.z);
  if (spark.y > ground) return;
  spark.y = ground;
  spark.vy = -spark.vy * BOUNCE;
  spark.vx *= FRICTION;
  spark.vz *= FRICTION;
}

/**
 * A spark from the dragging corner. It keeps 5 to 45 % of the car's velocity, so it falls
 * behind the car at most of its speed, and it jumps up and to the sides.
 */
export function launchSpark(source: ScrapeSource, random: Random, groundY: number): Spark {
  const keep = between(random, 0.05, 0.45) * source.speed;
  const spread = between(random, -1.6, 1.6);
  const sin = Math.sin(source.heading);
  const cos = Math.cos(source.heading);
  return {
    x: source.x,
    y: groundY + 0.02,
    z: source.z,
    vx: sin * keep + cos * spread,
    vy: between(random, 0.5, 2.6),
    vz: cos * keep - sin * spread,
    age: 0,
    life: between(random, 0.35, 0.7),
  };
}

/**
 * REQ-041: a spark from a post hit or from a pole that strikes the ground. It keeps 20 to 60 %
 * of the push (the [x, z] velocity of the hit) and flies up to 3.5 m/s to any side.
 */
export function burstSpark(
  at: { readonly x: number; readonly y: number; readonly z: number },
  push: readonly [number, number],
  random: Random,
): Spark {
  const angle = between(random, 0, 2 * Math.PI);
  const out = between(random, 0, 3.5);
  const keep = between(random, 0.2, 0.6);
  return {
    x: at.x,
    y: at.y,
    z: at.z,
    vx: push[0] * keep + Math.cos(angle) * out,
    vy: between(random, 1, 4),
    vz: push[1] * keep + Math.sin(angle) * out,
    age: 0,
    life: between(random, 0.3, 0.8),
  };
}

/** A small round glow for the spark points. */
function glowTexture(): DataTexture {
  const size = 16;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const value = Math.round(255 * Math.max(0, 1 - r) ** 1.6);
      rgba.set([value, value, value, value], (x + y * size) * 4);
    }
  }
  const texture = new DataTexture(rgba, size, size);
  texture.needsUpdate = true;
  return texture;
}

function dynamic(geometry: BufferGeometry, name: string, size: number, count: number) {
  const attribute = new BufferAttribute(new Float32Array(count * size), size);
  attribute.setUsage(DynamicDrawUsage);
  geometry.setAttribute(name, attribute);
  return attribute;
}

export function createScrapeEffects(parent: Object3D, groundAt: GroundHeight, seed = 3803) {
  const random = createRandom(seed);
  let sparks: Spark[] = [];
  /** For each dragging corner by the vehicle and its bumper. */
  const carry = new Map<string, number>();
  const lines = new Map<string, { x: number; z: number }>();
  let marks = 0;

  const glow = new BufferGeometry();
  const glowPosition = dynamic(glow, "position", 3, MAX_SPARKS);
  const glowColor = dynamic(glow, "color", 3, MAX_SPARKS);
  const points = new Points(
    glow,
    new PointsMaterial({
      size: 0.1,
      map: glowTexture(),
      vertexColors: true,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  points.name = "scrape sparks";
  const streak = new BufferGeometry();
  const streakPosition = dynamic(streak, "position", 3, MAX_SPARKS * 2);
  const streakColor = dynamic(streak, "color", 3, MAX_SPARKS * 2);
  const trails = new LineSegments(
    streak,
    new LineBasicMaterial({
      vertexColors: true,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  trails.name = "spark streaks";
  const scratch = new BufferGeometry();
  const markPosition = dynamic(scratch, "position", 3, MAX_MARKS * 4);
  scratch.setIndex(
    Array.from({ length: MAX_MARKS }, (_, i) => [0, 2, 1, 1, 2, 3].map((k) => i * 4 + k)).flat(),
  );
  const scratches = new Mesh(
    scratch,
    new MeshBasicMaterial({
      color: 0xd2d0ca,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  scratches.name = "scrape marks";
  for (const object of [points, trails, scratches]) {
    object.frustumCulled = false;
    object.visible = false;
    parent.add(object);
  }

  function addMark(from: { x: number; z: number }, to: { x: number; z: number }) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    const nx = (dz / length) * (MARK_WIDTH / 2);
    const nz = (-dx / length) * (MARK_WIDTH / 2);
    const slot = (marks % MAX_MARKS) * 4;
    [from, from, to, to].forEach(({ x, z }, corner) => {
      const side = corner % 2 === 0 ? -1 : 1;
      const px = x + side * nx;
      const pz = z + side * nz;
      markPosition.setXYZ(slot + corner, px, groundAt(px, pz) + MARK_LIFT, pz);
    });
    markPosition.needsUpdate = true;
    marks += 1;
    scratch.setDrawRange(0, Math.min(marks, MAX_MARKS) * 6);
    scratch.computeBoundingSphere();
    scratches.visible = true;
  }

  function scratchRoad(active: ReadonlyMap<string, ScrapeSource>) {
    for (const corner of lines.keys()) if (!active.has(corner)) lines.delete(corner);
    for (const [corner, source] of active) {
      const end = lines.get(corner);
      const here = { x: source.x, z: source.z };
      const moved = end ? Math.hypot(here.x - end.x, here.z - end.z) : Infinity;
      if (moved > MARK_JUMP) lines.set(corner, here);
      else if (moved >= MARK_STEP && end) {
        addMark(end, here);
        lines.set(corner, here);
      }
    }
  }

  function upload() {
    sparks.forEach((spark, i) => {
      const [r, g, b] = sparkColor(spark.age / spark.life);
      glowPosition.setXYZ(i, spark.x, spark.y, spark.z);
      glowColor.setXYZ(i, r, g, b);
      streakPosition.setXYZ(i * 2, spark.x, spark.y, spark.z);
      streakPosition.setXYZ(
        i * 2 + 1,
        spark.x - spark.vx * STREAK_SECONDS,
        spark.y - spark.vy * STREAK_SECONDS,
        spark.z - spark.vz * STREAK_SECONDS,
      );
      streakColor.setXYZ(i * 2, r, g, b);
      streakColor.setXYZ(i * 2 + 1, r * 0.35, g * 0.3, b * 0.2);
    });
    for (const attribute of [glowPosition, glowColor, streakPosition, streakColor]) {
      attribute.needsUpdate = true;
    }
    glow.setDrawRange(0, sparks.length);
    streak.setDrawRange(0, sparks.length * 2);
    points.visible = sparks.length > 0;
    trails.visible = sparks.length > 0;
  }

  return {
    /** Live sparks. */
    get sparks() {
      return sparks.length;
    },
    /** Scratch marks on the road (at most MAX_MARKS, the oldest go first). */
    get marks() {
      return Math.min(marks, MAX_MARKS);
    },
    /** REQ-041: throws `count` sparks from a point with the push of a hit (m/s, [x, z]). */
    burst(
      at: { readonly x: number; readonly y: number; readonly z: number },
      count: number,
      push: readonly [number, number],
    ) {
      for (let i = 0; i < count; i++) sparks.push(burstSpark(at, push, random));
      sparks = sparks.slice(-MAX_SPARKS);
      upload();
    },
    /**
     * One fixed step: age the sparks, throw new ones from each source, scratch the road. Each vehicle
     * has a list of its own, always at the same place.
     */
    step(dt: number, ...vehicles: readonly (readonly ScrapeSource[])[]) {
      for (const spark of sparks) stepSpark(spark, dt, groundAt);
      sparks = sparks.filter(({ age, life }) => age < life);
      const active = new Map<string, ScrapeSource>();
      vehicles.forEach((sources, vehicle) => {
        for (const source of sources)
          if (source.rate > 0) active.set(`${vehicle} ${source.panel}`, source);
      });
      for (const [corner, source] of active) {
        const emitted = emissionCount(source.rate, dt, carry.get(corner) ?? 0);
        carry.set(corner, emitted.carry);
        const ground = groundAt(source.x, source.z);
        for (let i = 0; i < emitted.count; i++) sparks.push(launchSpark(source, random, ground));
      }
      for (const corner of carry.keys()) if (!active.has(corner)) carry.delete(corner);
      sparks = sparks.slice(-MAX_SPARKS);
      scratchRoad(active);
      if (sparks.length > 0 || points.visible) upload();
    },
  };
}
