// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the street furniture that stops a car until it breaks: benches, bins, bus shelters,
 * bicycle stands, post boxes, speed cameras and what stands on a sports ground or in a school yard.
 * The sizes are those of the drawn shapes (furniture.ts, play.ts). A name such as "bench:3" is the
 * one of its instance (instances.ts).
 */
import type { PointXZ } from "../car/collision";
import type { Matrix4 } from "three";
import type { BreakKind } from "./breakRules";
import { FLOODLIGHT, goalSize, HOOP, TABLE, type StreetLifeData } from "./furniture";
import { FRAME_LIFT, PLAY, type PlaySite } from "./play";

export interface Thing {
  readonly kind: BreakKind;
  readonly name: string;
  /** Middle of its footprint. */
  readonly x: number;
  readonly z: number;
  readonly height: number;
  /** Half its thickness when it lies on the ground, in m. */
  readonly lift: number;
  /** Heading of its front (radians from +x toward +z), so it falls on its front or back. */
  readonly face?: number;
  /** 0 for what does not fall over: it slides away. */
  readonly lying?: 0;
  /** The share of its height that is left of it when a vehicle has broken it; all without it. */
  readonly pressed?: number;
  /** Its outline on the ground: a circle or a ring. */
  readonly footprint: number | readonly PointXZ[];
  /** Draws it in this pose (postPose.ts); without it the street moves the instance of its name. */
  readonly show?: (pose: Matrix4) => void;
}

interface Box {
  readonly x: number;
  readonly z: number;
  readonly face: number;
  /** Half the depth along `face` and half the width across it. */
  readonly depth: number;
  readonly width: number;
}

const CORNERS = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;

/** The point `ahead` metres along a heading and `aside` metres across it (see furniture.ts). */
const from = (x: number, z: number, heading: number, ahead: number, aside: number): PointXZ => [
  x + ahead * Math.cos(heading) + aside * Math.sin(heading),
  z + ahead * Math.sin(heading) - aside * Math.cos(heading),
];

function boxThing(kind: BreakKind, name: string, height: number, box: Box): Thing {
  const { x, z, face, depth, width } = box;
  const footprint = CORNERS.map(([a, b]) => from(x, z, face, a * depth, b * width));
  return { kind, name, x, z, height, lift: depth, face, footprint };
}

function roundThing(
  kind: BreakKind,
  name: string,
  height: number,
  [x, z]: PointXZ,
  radius: number,
  rest: { lift: number; face?: number } = { lift: radius },
): Thing {
  return { kind, name, x, z, height, footprint: radius, ...rest };
}

/**
 * A broken mat is so high (m): the vehicle has pressed it down and drives over it. The ground below
 * the mats is up to 0.07 m uneven, and none of it may come through.
 */
const FLAT_MAT = 0.08;

/** REQ-018: play equipment falls on its side, never on its end; a mat is pressed flat. */
function playThing([x, z, heading, kind]: PlaySite, index: number): Thing {
  const name = `play:${index}`;
  const { length, width, height, breaks } = PLAY[kind];
  if (kind === "frame") {
    const rest = { lift: FRAME_LIFT, face: heading + Math.PI / 6 };
    return roundThing(breaks, name, height, [x, z], length / 2, rest);
  }
  const face = heading + Math.PI / 2;
  const box = boxThing(breaks, name, height, { x, z, face, depth: width / 2, width: length / 2 });
  if (breaks === "play") return box;
  // Without a face it does not turn while it slides.
  const { footprint } = box;
  const pressed = FLAT_MAT / height;
  return { kind: breaks, name, x, z, height, lift: 0, lying: 0, pressed, footprint };
}

/** Every breakable piece of street furniture, by the names of its instances. */
export function collectThings(street: StreetLifeData): Thing[] {
  return [
    ...street.benches.map(([x, z, facing = -Math.PI / 2], i) => {
      const face = facing + Math.PI;
      return boxThing("bench", `bench:${i}`, 0.85, { x, z, face, depth: 0.22, width: 0.9 });
    }),
    ...street.bins.map((site, i) => roundThing("bin", `bin:${i}`, 0.8, site, 0.2)),
    ...street.bikeStands.map(([x, z, face], i) =>
      boxThing("bikeStand", `bikeStand:${i}`, 0.79, { x, z, face, depth: 0.26, width: 0.41 }),
    ),
    ...street.postBoxes.map(([x, z, face], i) =>
      boxThing("postBox", `postBox:${i}`, 1.5, { x, z, face, depth: 0.18, width: 0.26 }),
    ),
    ...street.busStops.flatMap(({ x, z, heading: face, ...parts }, i) => {
      const at = (ahead: number, aside: number) => from(x, z, face, ahead, aside);
      const [shelterX, shelterZ] = at(0.26, 0);
      const [benchX, benchZ] = at(0.65, 0);
      const things: Thing[] = [];
      if (parts.shelter) {
        const box = { x: shelterX, z: shelterZ, face, depth: 0.66, width: 1.52 };
        things.push(boxThing("busShelter", `stopShelter:${i}`, 2.5, box));
      }
      if (parts.bench) {
        const box = { x: benchX, z: benchZ, face, depth: 0.2, width: 0.9 };
        things.push(boxThing("bench", `stopBench:${i}`, 0.49, box));
      }
      if (parts.bin) things.push(roundThing("bin", `stopBin:${i}`, 0.85, at(0, 2.2), 0.22));
      return things;
    }),
    ...street.speedTraps.map(({ camera, heading: face }, i) =>
      roundThing("camera", `camera:${i}`, 3, camera, 0.08, { lift: 0.23, face }),
    ),
    // REQ-069: the sports ground. The net stands behind the goal line.
    ...street.goals.map(([goalX, goalZ, face, wide], i) => {
      const { height, depth } = goalSize(wide);
      const [x, z] = from(goalX, goalZ, face, -depth / 2, 0);
      const box = { x, z, face, depth: depth / 2, width: wide / 2 + 0.12 };
      return boxThing("goal", `goal:${i}`, height + 0.12, box);
    }),
    ...street.floodlights.map(([x, z, face], i) => {
      const { height, radius } = FLOODLIGHT;
      const rest = { lift: 0.3, face };
      return roundThing("floodlight", `floodlight:${i}`, height, [x, z], radius, rest);
    }),
    ...street.hoops.map(([x, z, face], i) =>
      roundThing("hoop", `hoop:${i}`, HOOP.height, [x, z], HOOP.radius, { lift: 0.1, face }),
    ),
    ...street.tables.map(([x, z, face], i) => {
      const box = { x, z, face, depth: TABLE.length / 2, width: TABLE.width / 2 };
      return boxThing("table", `table:${i}`, TABLE.height, box);
    }),
    ...(street.play ?? []).map(playThing),
  ];
}
