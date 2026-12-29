// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067 with REQ-085: curved ways to a ramp, and a search for the fastest one with a full boost.
 * The search tries bends step by step, so it finds a fast way but does not prove that none is faster.
 */
import { isBlocked, type CarCollisionGrid } from "../../../src/car/collision";
import {
  CAR_STEP_SECONDS,
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarState,
} from "../../../src/car/physics";
import { redHatchback } from "../../../src/car/spec";
import type { RoadSurface } from "../../../src/roads/height";
import { RAMP_WIDTH, type Ramp } from "../../../src/street/ramps";

/** The ramps until 0.38, small, middle and big, for the tests that compare the jumps. */
export const SIZES_BEFORE = [
  { length: 5, height: 0.8 },
  { length: 6, height: 0.9 },
  { length: 7, height: 1.05 },
] as const;

/** The ground with one ramp of the shape until 0.38 on it: a parabola, 30 to 32 % steep at its edge. */
export function groundBefore(
  { x, z, heading, length, height }: Ramp,
  groundAt: (x: number, z: number) => number,
): (x: number, z: number) => number {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return (px, pz) => {
    const along = (px - x) * sin + (pz - z) * cos;
    const across = (px - x) * cos - (pz - z) * sin;
    const on = along >= 0 && along <= length && Math.abs(across) <= RAMP_WIDTH / 2;
    return groundAt(px, pz) + (on ? height * (along / length) ** 2 : 0);
  };
}

/**
 * How far (degrees) the car crosses the ramp off its heading, the radius of the last bend (m; the
 * sign is its side), the straight before the ramp, the turn of the bend (degrees), the radius of the
 * bend before it (0: none), and the length of the way.
 */
export type Way = readonly [
  lean: number,
  radius: number,
  straight: number,
  turn: number,
  second: number,
  length: number,
];

export interface WayPoint {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly radius: number;
}

/** The points of a way, one each metre, from the low end of the ramp backwards, while `free`. */
export function wayBack(
  { x, z, heading }: Pick<Ramp, "x" | "z" | "heading">,
  [lean, radius, straight, turn, second, length]: Way,
  free: (point: WayPoint) => boolean = () => true,
): WayPoint[] {
  let last: WayPoint = { x, z, heading: heading + (lean * Math.PI) / 180, radius: Infinity };
  const points = [last];
  let turned = 0;
  let bend = 0;
  for (let way = 0; way < length; way++) {
    let here = 0;
    if (radius !== 0 && way >= straight) {
      if (turned < (turn * Math.PI) / 180) {
        here = radius;
        turned += 1 / Math.abs(radius);
      } else if (second !== 0 && bend++ < 2 * Math.abs(second)) {
        here = second * Math.sign(radius);
      }
    }
    const along = here === 0 ? last.heading : last.heading + 1 / here;
    last = {
      x: last.x - Math.sin(along),
      z: last.z - Math.cos(along),
      heading: along,
      radius: here === 0 ? Infinity : Math.abs(here),
    };
    if (!free(last)) break;
    points.push(last);
  }
  return points;
}

/** The mean acceleration (m/s²) of the red car at a speed, from a drive at full gas. */
function pull(on: RoadSurface, boost: boolean): (speed: number) => number {
  const means: number[] = [];
  let car: CarState = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  let steps = 0;
  const gas = { throttle: 1, steer: 0, brake: false, handbrake: false, boost };
  for (let step = 0; step < 7200 && means.length < 28; step++) {
    const [drive, grip] = [surfaceTraction(on), surfaceGrip(on)];
    car = stepCar(car, gas, redHatchback, drive, 0, grip);
    steps += 1;
    while (car.speed >= 2 * (means.length + 1)) {
      means.push(2 / (Math.max(0.5, steps) * CAR_STEP_SECONDS));
      steps = 0;
    }
  }
  return (speed) => means[Math.floor(speed / 2)] ?? 0;
}

const PULLS = {
  carriageway: [pull("carriageway", false), pull("carriageway", true)],
  other: [pull("other", false), pull("other", true)],
} as const;
const BOOST_SECONDS = 5;

/** The speed (m/s) at the ramp after a way from rest, with the boost begun at the best place. */
function speedAtRamp(way: readonly { readonly soft: boolean; readonly radius: number }[]): number {
  const go = (speed: number, { soft, radius }: (typeof way)[number], boost: boolean) => {
    const grip = soft ? 0.5 : 1;
    const side = 0.95 * redHatchback.gripLimit * grip;
    const top = Math.min(redHatchback.maxSpeed, Math.sqrt(side * radius));
    const used = speed ** 2 / radius / side;
    const most = redHatchback.tractionLimit * grip * Math.sqrt(Math.max(0, 1 - used ** 2));
    const gain = Math.min(PULLS[soft ? "other" : "carriageway"][boost ? 1 : 0](speed), most);
    return Math.min(top, Math.sqrt(speed ** 2 + 2 * gain));
  };
  let best = 0;
  let before = 0;
  way.forEach((point, from) => {
    if (from % 5 === 0) {
      let speed = before;
      let seconds = 0;
      for (let index = from; index < way.length; index++) {
        const next = go(speed, way[index] as typeof point, seconds < BOOST_SECONDS);
        seconds += 2 / Math.max(0.5, speed + next);
        speed = next;
      }
      best = Math.max(best, speed);
    }
    before = go(before, point, false);
  });
  return best;
}

/** What the search tries. The whole one takes about 20 s; the quick one runs with every test. */
export const QUICK = {
  radii: [70, 160, 300, 450],
  straights: [3, 40],
  turns: [20, 45, 90],
  seconds: [0, -200, 200],
  length: 500,
} as const;
export const WHOLE = {
  radii: [35, 50, 70, 90, 120, 160, 220, 300, 450],
  straights: [3, 12, 25, 40, 70],
  turns: [20, 45, 70, 90, 120, 150, 180],
  seconds: [0, -200, -100, -60, 60, 100, 200],
  length: 700,
} as const;

interface SearchWorld {
  readonly grid: CarCollisionGrid;
  readonly contains: (x: number, z: number) => boolean;
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
}

/** The fastest way to a ramp that this search finds, and its speed at the ramp in km/h. */
export function fastestWay(
  ramp: Ramp,
  { grid, contains, surfaceAt }: SearchWorld,
  { radii, straights, turns, seconds, length }: typeof QUICK | typeof WHOLE,
): { readonly kmh: number; readonly way: Way } {
  const known = new Map<number, boolean>();
  const free = ({ x, z, heading }: WayPoint) => {
    const cell = (value: number, size: number) => Math.round(value * size) + 8192;
    const key = (cell(x, 2) * 16384 + cell(z, 2)) * 1024 + (Math.round(heading * 20) + 512);
    let open = known.get(key);
    if (open === undefined) {
      const car: CarState = { x, z, heading, speed: 0, steerAngle: 0 };
      const body = { length: 4.3, width: 2.1, crushes: false };
      known.set(key, (open = contains(x, z) && !isBlocked(grid, car, body)));
    }
    return open;
  };
  let best = { kmh: 0, way: [0, 0, 0, 0, 0, 0] as Way };
  const attempt = (way: Way) => {
    const points = wayBack(ramp, way, free);
    const ground = points
      .slice(1)
      .reverse()
      .map(({ x, z, radius }) => ({ soft: surfaceAt(x, z) !== "carriageway", radius }));
    const kmh = 3.6 * speedAtRamp(ground);
    const [lean, radius, straight, turn, second] = way;
    if (kmh > best.kmh) best = { kmh, way: [lean, radius, straight, turn, second, ground.length] };
  };
  for (const lean of [-10, 0, 10]) {
    attempt([lean, 0, 0, 0, 0, length]);
    for (const radius of radii)
      for (const side of [-1, 1])
        for (const straight of straights)
          for (const turn of turns)
            for (const second of turn <= 90 ? seconds : [0])
              attempt([lean, side * radius, straight, turn, second, length]);
  }
  return best;
}
