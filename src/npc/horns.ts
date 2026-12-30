// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-078: the horns of the traffic. It keeps what each driver remembers, applies the rules of
 * hornRules.ts and holds the limits that prevent a concert. Only the cars on their lanes have a
 * driver here: wrecks, cars whose driver is out, and the police never honk. It draws no random
 * numbers, so the traffic drives the same with it.
 */
import { travelOf, type MovingCar } from "../cars/collision";
import type { Pose } from "./graph";
import type { Who } from "./share";
import {
  MANNERS,
  aimsAt,
  brakesHard,
  comesTowards,
  cutsIn,
  flashAt,
  honkSeconds,
  temperOf,
  type Ahead,
  type DangerReason,
  type HornPattern,
  type HornReason,
  type Moving,
  type Temper,
  type WaitReason,
} from "./hornRules";
import {
  LIGHT_REACH,
  boxAt,
  halfLength,
  type Obstacle,
  type TrafficCar,
  type ViewAhead,
} from "./traffic";

/** What a honk is, for the sound and the test hook. */
export interface Honk {
  readonly reason: HornReason;
  readonly pattern: HornPattern;
  /** Index into CAR_SHAPES: each type has its own horn. */
  readonly variant: number;
  readonly seconds: number;
}

/** One car honks at most once in this time (s). */
export const HONK_PERIOD = 4;
/** Within this distance (m) at most two cars honk at once ... */
export const STREET = 60;
export const MOST_AT_ONCE = 2;
/** ... and at most four honks of impatience come in a minute. A danger always counts. */
export const MOST_PER_MINUTE = 4;
const MINUTE = 60;

/** Drivers farther than this (m) from the player think of nothing but the traffic ahead. */
const NEAR = 60;
/** Below this speed (m/s) a car stands; within this gap (m) the thing ahead blocks it. */
const STANDING = 0.5;
const BLOCK_REACH = 8;
/** A player who rolls faster than this (m/s) blocks nobody, and a walker faster than this crosses. */
const ROLLS = 1.5;
/** Somebody asleep at a green light gets one tap after this time (s), from an impatient driver. */
export const SLEEPER_SECONDS = 4;
/** A near miss is over when the player has not aimed at the car for this long (s). */
const MISSED = 0.1;
/** How fast (1/s) the measured braking follows. */
const BRAKING_RATE = 12;
/** A player who moves this much farther (m) than they drive was put somewhere else. */
const JUMP = 3;
/** A car shows that it honks for at least this long (s). */
const SHOWN = 1;

/** What a driver remembers. */
interface Driver {
  readonly temper: Temper;
  /** Honks so far, and the time of the last one with its pattern. */
  count: number;
  last: number;
  pattern: HornPattern;
  /** Seconds behind the player since the last honk, and the step of the ladder. */
  waited: number;
  step: number;
  /** Seconds behind a traffic car that stands at green; the driver taps once. */
  asleep: number;
  /** What they remember of each player, by their number. */
  readonly known: Map<number, Known>;
  touched: boolean;
}

interface Known {
  /** The player was on the way ahead; undefined before the first look. */
  ahead: boolean | undefined;
  /** Seconds since the player aimed at the car; Infinity when they did not. */
  aimed: number;
}

interface Sounding {
  readonly time: number;
  readonly end: number;
  readonly x: number;
  readonly z: number;
  readonly waiting: boolean;
}

/** A player as the drivers see them now. */
export interface PlayerInTraffic {
  readonly who: Who;
  readonly car?:
    (MovingCar & { readonly halfLength: number; readonly halfWidth: number }) | undefined;
  readonly walker?: { readonly x: number; readonly z: number } | undefined;
  /** The same as the traffic sees them: the car, and the walker or the picnic blanket. */
  readonly body?: Obstacle | undefined;
  readonly onFoot?: Obstacle | undefined;
}

export interface HornOptions {
  readonly seed: number;
  /** What the driver of this car sees on the way ahead (viewAhead in traffic.ts). */
  readonly view: (car: TrafficCar, thing?: Obstacle) => ViewAhead;
  readonly onHonk: (car: TrafficCar, pose: Pose, honk: Honk) => void;
  /** The driver has honked in vain and shouts once. */
  readonly onGiveUp: (car: TrafficCar, pose: Pose) => void;
}

/** A player and how they moved since the last look. */
interface Watched extends PlayerInTraffic {
  /** Their vehicle: its box and velocity, its speed and how hard it brakes (m/s²). */
  readonly vehicle: (Moving & { readonly pace: number }) | undefined;
  readonly braking: number;
  /** They walk, so they block nobody. */
  readonly strolls: boolean;
}

/** The box of a car at its place, with its velocity. */
export const movingOf = (car: TrafficCar, pose: Pose): Moving => ({
  ...boxAt(car, pose),
  vx: car.speed * Math.sin(pose.heading),
  vz: car.speed * Math.cos(pose.heading),
});

export function createHorns({ seed, view, onHonk, onGiveUp }: HornOptions) {
  const drivers = new Map<number, Driver>();
  let sounding: Sounding[] = [];
  let time = 0;
  let watched: readonly Watched[] = [];

  function driverOf(id: number): Driver {
    const known = drivers.get(id) ?? {
      ...{ temper: temperOf(seed, id), count: 0, last: -Infinity, pattern: "tap" },
      ...{ waited: 0, step: 0, asleep: 0, known: new Map<number, Known>(), touched: false },
    };
    drivers.set(id, known);
    return known;
  }

  /** What a driver knows of a player; nothing yet of a new one. */
  function knownTo(driver: Driver, { who }: PlayerInTraffic): Known {
    const known = driver.known.get(who.id) ?? { ahead: undefined, aimed: Infinity };
    driver.known.set(who.id, known);
    return known;
  }

  /** Honks unless a limit forbids it; true when the horn sounds. */
  function honk(
    car: TrafficCar,
    pose: Pose,
    driver: Driver,
    reason: HornReason,
    pattern: HornPattern,
    waiting: boolean,
  ): boolean {
    if (time - driver.last < HONK_PERIOD) return false;
    const near = sounding.filter(({ x, z }) => Math.hypot(x - pose.x, z - pose.z) <= STREET);
    if (near.filter(({ end }) => end > time).length >= MOST_AT_ONCE) return false;
    if (waiting && near.filter((one) => one.waiting).length >= MOST_PER_MINUTE) return false;
    driver.count += 1;
    const seconds = honkSeconds(pattern, seed, car.id, driver.count);
    Object.assign(driver, { last: time, pattern });
    sounding.push({ time, end: time + seconds, x: pose.x, z: pose.z, waiting });
    car.honking = Math.max(SHOWN, seconds);
    onHonk(car, pose, { reason, pattern, variant: car.variant, seconds });
    return true;
  }

  /** The danger that this player is for the car now, the worst one first. */
  function danger(
    car: TrafficCar,
    pose: Pose,
    driver: Driver,
    dt: number,
    player: Watched,
    seen: ViewAhead | undefined,
  ): DangerReason | undefined {
    const { vehicle, braking } = player;
    const known = knownTo(driver, player);
    const thing = seen?.thing;
    const before = known.ahead;
    known.ahead = seen && thing !== undefined;
    if (!vehicle || !seen || driver.touched) {
      known.aimed = Infinity;
      return undefined;
    }
    known.aimed = aimsAt(vehicle, movingOf(car, pose)) ? 0 : known.aimed + dt;
    if (known.aimed >= MISSED && known.aimed < Infinity) {
      known.aimed = Infinity;
      return "nearMiss";
    }
    if (!thing) return undefined;
    const { gap, offset, heading } = thing;
    const { vx, vz, pace } = vehicle;
    const along = pace > 0 ? (vx * Math.sin(heading) + vz * Math.cos(heading)) / pace : 0;
    const ahead: Ahead = { speed: car.speed, gap, pace, along };
    if (comesTowards(ahead, Math.abs(offset), thing.half)) return "oncoming";
    if (brakesHard(ahead, braking)) return "braking";
    // A car that goes round something finds the player on its way without their doing.
    if (before === false && !car.pass && car.shift === 0 && cutsIn(ahead)) return "cutIn";
    return undefined;
  }

  /** Why the driver waits behind a player: undefined while nobody is to blame. */
  function blame(
    car: TrafficCar,
    { body, strolls }: Watched,
    thing: Obstacle,
    seen: ViewAhead,
  ): WaitReason | undefined {
    const { thing: at, leader, line } = seen;
    // It queues behind another car, or gives way to one.
    if (!at || at.gap > BLOCK_REACH || car.waitsFor !== undefined) return undefined;
    if (thing === body ? Math.abs(thing.speed ?? 0) > ROLLS : strolls) return undefined;
    const front = at.gap + 2 * thing.radius;
    // The player queues too.
    if (leader && leader.car.speed < STANDING && leader.gap - front < BLOCK_REACH) return undefined;
    if (!line || line.light === "off" || line.gap - front > LIGHT_REACH) return "blocked";
    return line.light === "green" ? "green" : undefined;
  }

  /** The driver waits behind the player: tap, honk longer, shout, give up. */
  function wait(
    car: TrafficCar,
    pose: Pose,
    driver: Driver,
    dt: number,
    reason: WaitReason | undefined,
  ) {
    if (!reason) {
      Object.assign(driver, { waited: 0, step: 0 });
      return;
    }
    driver.waited += dt;
    const { wait, green, pause, ladder } = MANNERS[driver.temper];
    const first = reason === "green" ? green : wait;
    if (driver.step > ladder.length || driver.waited <= (driver.step === 0 ? first : pause)) return;
    const pattern = ladder[driver.step];
    if (pattern && !honk(car, pose, driver, reason, pattern, true)) return;
    if (!pattern) onGiveUp(car, pose);
    driver.step += 1;
    driver.waited = 0;
  }

  /** An impatient driver wakes up the traffic car ahead that stands at a green light. */
  function wake(car: TrafficCar, pose: Pose, driver: Driver, dt: number) {
    const waits =
      driver.temper === "impatient" && car.speed < STANDING && car.waitsFor !== undefined;
    const { leader, line }: Partial<ViewAhead> = waits ? view(car) : {};
    const sleeps =
      leader &&
      leader.gap <= BLOCK_REACH &&
      leader.car.speed < STANDING &&
      line?.light === "green" &&
      line.gap - leader.gap - 2 * halfLength(leader.car) < BLOCK_REACH;
    driver.asleep = sleeps ? driver.asleep + dt : 0;
    if (driver.asleep <= SLEEPER_SECONDS || driver.asleep === Infinity) return;
    if (honk(car, pose, driver, "sleeper", "tap", true)) driver.asleep = Infinity;
  }

  return {
    /** Before the traffic moves by `seconds`: how the players move. */
    watch(seconds: number, players: readonly PlayerInTraffic[]) {
      watched = players.map((player): Watched => {
        const { car, walker, who } = player;
        const last = watched.find((one) => one.who.id === who.id);
        const before = last?.vehicle;
        let braking = last?.braking ?? 0;
        const pace = Math.abs(car?.speed ?? 0);
        const most = pace * seconds + JUMP;
        if (!car || !before || Math.hypot(car.x - before.x, car.z - before.z) > most) {
          braking = 0;
          for (const driver of drivers.values()) driver.known.delete(who.id);
        } else if (seconds > 0) {
          const lost = (before.pace - pace) / seconds;
          braking += (lost - braking) * (1 - Math.exp(-BRAKING_RATE * seconds));
        }
        const [x, z] = car ? travelOf(car) : [0, 0];
        const from = last?.walker;
        const way = walker && from ? Math.hypot(walker.x - from.x, walker.z - from.z) : 0;
        return {
          ...player,
          walker: walker && { x: walker.x, z: walker.z },
          vehicle: car && { ...car, vx: pace * x, vz: pace * z, pace },
          braking,
          strolls: seconds > 0 ? way > STANDING * seconds : (last?.strolls ?? false),
        };
      });
    },
    /** The vehicle of a player touches this car. */
    touch(id: number) {
      driverOf(id).touched = true;
    },
    /** One step of all drivers, after the traffic has moved. */
    step(dt: number, cars: readonly TrafficCar[], poses: readonly Pose[]) {
      time += dt;
      sounding = sounding.filter((one) => one.time > time - MINUTE);
      cars.forEach((car, i) => {
        const pose = poses[i] as Pose;
        const driver = driverOf(car.id);
        const see = (thing: Obstacle | undefined) =>
          thing && Math.hypot(thing.x - pose.x, thing.z - pose.z) < NEAR
            ? { thing, seen: view(car, thing) }
            : undefined;
        /** The nearest of what the players have on the way of this car. */
        let first: (Exclude<ReturnType<typeof see>, undefined> & { player: Watched }) | undefined;
        let least = Infinity;
        let reason: DangerReason | undefined;
        for (const player of watched) {
          const [byCar, byFoot] = [see(player.body), see(player.onFoot)];
          const worse = danger(car, pose, driver, dt, player, byCar?.seen);
          reason ??= worse;
          for (const one of [byCar, byFoot]) {
            const gap = one?.seen.thing?.gap ?? Infinity;
            if (!one || gap >= least) continue;
            first = { ...one, player };
            least = gap;
          }
        }
        if (driver.touched) reason = "touched";
        driver.touched = false;
        if (reason) honk(car, pose, driver, reason, MANNERS[driver.temper].danger[reason], false);
        const stands = car.speed < STANDING && car.stalled === 0;
        const why = first && stands ? blame(car, first.player, first.thing, first.seen) : undefined;
        wait(car, pose, driver, dt, why);
        wake(car, pose, driver, dt);
        car.flash = flashAt(driver.pattern, time - driver.last);
      });
      if (drivers.size === cars.length) return;
      for (const id of drivers.keys()) if (!cars.some((car) => car.id === id)) drivers.delete(id);
    },
  };
}
