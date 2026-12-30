// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: what the fawns and the wolves do. They graze, lift their heads when somebody comes, and
 * run off before anybody is near; after a while they are calm again. They stay on the forest grid, so
 * no street, house, fence or hedge is on their way, and go round the trunks. No vehicle touches them,
 * and a wolf hunts nobody. Pure state: the same seed and the same steps give the same herd.
 */
import { circleOutOfBox, type Box } from "../cars/collision";
import { clearOfBodies } from "../game/bodies";
import type { Collider } from "../game/collision";
import type { Danger } from "../game/dangers";
import type { Mood } from "../game/mood";
import { createRng, mixSeed } from "../rng";
import { ALERT, isFeared, nearTo, threatTo, wayOut, type Threat } from "./fear";
import { ELBOW, MOST, type Home } from "./homes";
import type { AnimalView } from "./model";
import { woodBetween, type Places, type Spot } from "./places";
import { gaitOf, LEAP, mixGaits, nextPhase, type AnimalKind, type Gait, type Pose } from "./poses";

/** `wait`: after the flight it stands and listens. */
export type AnimalState = "graze" | "look" | "flee" | "wait";
export interface Animal extends AnimalView {
  readonly state: AnimalState;
}

export interface HerdWorld {
  readonly places: Places;
  readonly homes: readonly Home[];
  readonly collider: Pick<Collider, "clearance" | "resolve">;
  readonly groundAt: (x: number, z: number) => number;
}

export interface HerdOptions {
  readonly seed: number;
  /** Homes this near wake up (m): 160, and 110 on low quality. */
  readonly wake?: number;
  /** The height of a bound (m): 0.1 for players who ask for calm. */
  readonly leap?: number;
}

/** Metres. A home wakes out of view, or in view when it is farther than `wake` less this. */
const FAR_OFF = 20;
const SLEEP = 200;
/** A player was moved when they are so far away after one check: all homes near them fill at once. */
const JUMP = 50;
const NOWHERE: Spot = { x: Infinity, z: Infinity };
/** Seconds between two looks at who is awake. */
const CHECK = 0.25;
/** So long after a pause only fawns wake up (s). */
const FAWNS_FIRST = 10;
/** The limits when the time stays short, and how near nobody goes to sleep (m). */
const FEW: Readonly<Record<AnimalKind, number>> = { fawn: 12, wolf: 1 };
const KEEP = 110;

/** Half the width of an animal, for the trunks (m). */
const RADIUS = 0.35;
/** The longest step without a new look at the trunks and the wood (m). */
const PART = 0.3;
/** From one pose or speed to the next (s). */
const BLEND = 0.3;
/** Metres per second. */
const RUN = { fawn: 9, wolf: 5 } as const;
const WALK = { fawn: 0.6, wolf: 1 } as const;
/** How fast they turn at peace and in flight (rad/s). */
const TURN = { calm: 3, fleeing: 9 } as const;

/** How far from its home it walks, how far at once (m), and how long it rests in between (s). */
const PEACE = {
  fawn: { range: 6, way: [0.5, 1.5], rest: [4, 9] },
  wolf: { range: 20, way: [4, 12], rest: [2, 5] },
} as const;
/** The share of the rests with the head up, and how long (s). */
const LISTENS = 0.25;
const LISTEN = [1.5, 3] as const;
const TRIES = 4;
/** Between two animals of a herd (m). */
const SPACE = 1.2;
/** After so long without a danger it grazes again (s). */
const LOOK_ON = 4;
const CALM = 40;
/** In that time nobody may be nearer than this (m). */
const QUIET = 40;

/** The length of a flight (m). */
const FLIGHT = [35, 50] as const;
/** It looks for the way round the trunks so often (s), so far ahead (m), so far to the sides (rad). */
const STEER = 0.1;
const AHEAD = [1, 2, 3] as const;
const SIDES = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6] as const;
/** A flight is planned anew after so long against a trunk, and while something is still near (s). */
const STUCK = 0.4;
const ANEW = 1.2;
/** But for at least so many metres more. */
const ON = 20;
/** With less way than this it stands in a corner, and looks (m). */
const CORNER = 6;

/** The middle of an animal keeps this distance from a vehicle (m). */
const OFF_CAR = 0.9;
/** Where it can go when the nearest side of the vehicle is not free: up to so many metres. */
const RINGS = 8;

interface Beast extends Animal {
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
  gait: Gait;
  state: AnimalState;
  readonly group: Group;
  /** The pose it goes over to, from which gait, and how much of it is done. */
  pose: Pose;
  from: Gait;
  share: number;
  speed: number;
  /** Seconds that are left of what it does. */
  timer: number;
  /** It grazes round this place, and walks to that one. */
  base: Spot;
  target: Spot | undefined;
  /** The flight: the direction, the metres that are left, and the seconds of each part. */
  way: number;
  left: number;
  course: number;
  steer: number;
  ran: number;
  stuck: number;
}

interface Group {
  readonly home: Home;
  beasts: Beast[];
}

const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const headingTo = (from: Spot, to: Spot) => Math.atan2(to.x - from.x, to.z - from.z);
const ahead = ({ x, z }: Spot, heading: number, metres: number): Spot => ({
  x: x + metres * Math.sin(heading),
  z: z + metres * Math.cos(heading),
});
const towards = (from: number, to: number, most: number) =>
  from + Math.min(most, Math.max(-most, to - from));

export function createHerd(world: HerdWorld, { seed, wake = 160, leap = LEAP }: HerdOptions) {
  const { places, collider, groundAt } = world;
  const rng = createRng(mixSeed(seed, 33));
  const groups: Group[] = world.homes.map((home) => ({ home, beasts: [] }));
  const poses = (kind: AnimalKind) => (pose: Pose) => gaitOf(kind, pose, leap);
  const gaits = { fawn: poses("fawn"), wolf: poses("wolf") };
  let animals: readonly Beast[] = [];
  let noises: Danger[] = [];
  let fled: Spot[] = [];
  let most = MOST;
  let mood: Mood = "hold";
  let time = 0;
  let nextCheck = 0;
  let wolvesFrom = 0;
  /** Where the players were at the last look, in the order of the list. */
  let seen: readonly Spot[] = [];

  const awake = () => groups.filter(({ beasts }) => beasts.length > 0);
  const isClear = ({ x, z }: Spot, room: number) => collider.clearance(x, z, room) >= room;

  function newBeast(group: Group, { x, z }: Spot): Beast {
    const { kind } = group.home;
    const gait = gaits[kind]("stand");
    const heading = rng.range(-Math.PI, Math.PI);
    return {
      ...{ kind, group, x, y: groundAt(x, z), z, heading, phase: 0, gait, state: "graze" },
      ...{ pose: "stand", from: gait, share: 1, speed: 0, timer: rng.range(0, 3) },
      ...{ base: { x, z }, target: undefined },
      ...{ way: 0, left: 0, course: heading, steer: 0, ran: 0, stuck: 0 },
    };
  }

  /** Who wakes up and who goes to sleep. */
  function tend(players: readonly Spot[], canSee: (x: number, z: number) => boolean) {
    const jumped = players.filter((player, i) => apart(seen[i] ?? NOWHERE, player) > JUMP);
    seen = players.map(({ x, z }) => ({ x, z }));
    /** To the nearest player. */
    const away = (spot: Spot) => Math.min(...players.map((player) => apart(spot, player)));
    const far = ({ beasts }: Group) => Math.min(...beasts.map(away));
    const up = awake();
    for (const group of up) if (far(group) > SLEEP) group.beasts = [];
    const count = (kind: AnimalKind) =>
      groups.reduce((sum, { home, beasts }) => sum + (home.kind === kind ? beasts.length : 0), 0);
    if (mood === "fall") {
      for (const group of up.sort((a, b) => far(b) - far(a))) {
        const { kind } = group.home;
        const hidden = !group.beasts.some(({ x, z }) => canSee(x, z));
        if (count(kind) > most[kind] && far(group) > KEEP && hidden) group.beasts = [];
      }
    }
    if (mood === "pause" || mood === "fall") wolvesFrom = time + FAWNS_FIRST;
    // A computer that never has time still shows some fawns.
    if (mood === "pause") return;
    const asleep = groups
      .map((group) => ({ group, distance: away(group.home) }))
      .filter(({ group, distance }) => group.beasts.length === 0 && distance < wake)
      .sort((a, b) => a.distance - b.distance);
    for (const { group, distance } of asleep) {
      const { kind, x, z, spots } = group.home;
      if (kind === "wolf" && time < wolvesFrom) continue;
      if (count(kind) + spots.length > most[kind]) continue;
      const fills = jumped.some((player) => apart(group.home, player) < wake);
      if (!fills && distance < wake - FAR_OFF && canSee(x, z)) continue;
      group.beasts = spots.map((spot) => newBeast(group, spot));
    }
  }

  function strike(beast: Beast, pose: Pose) {
    if (beast.pose === pose) return;
    beast.from = beast.gait;
    beast.pose = pose;
    beast.share = 0;
  }

  function become(beast: Beast, state: AnimalState, pose: Pose, seconds: number) {
    beast.state = state;
    beast.timer = seconds;
    beast.target = undefined;
    strike(beast, pose);
  }

  /** One step along its heading, round the trunks and never out of the wood; the metres it made. */
  function walkOn(beast: Beast, metres: number): number {
    const start = { x: beast.x, z: beast.z };
    const parts = Math.ceil(metres / PART);
    for (let part = 0; part < parts; part++) {
      const to = ahead(beast, beast.heading, metres / parts);
      const { x, z } = collider.resolve(beast.x, beast.z, to.x, to.z, RADIUS);
      if (!places.has(x, z)) break;
      beast.x = x;
      beast.z = z;
    }
    beast.y = groundAt(beast.x, beast.z);
    return apart(beast, start);
  }

  /** Turns to the course, and goes as fast as it looks that way. */
  function move(beast: Beast, course: number, speed: number, dt: number) {
    const off = Math.atan2(Math.sin(course - beast.heading), Math.cos(course - beast.heading));
    const turn = beast.state === "flee" ? TURN.fleeing : TURN.calm;
    beast.heading += towards(0, off, turn * dt);
    beast.speed = towards(beast.speed, speed, (RUN[beast.kind] / BLEND) * dt);
    const wanted = beast.speed * Math.max(0, Math.cos(off)) * dt;
    if (wanted <= 0) return;
    const made = walkOn(beast, wanted);
    beast.phase = nextPhase(beast.phase, beast.gait, made);
    beast.left -= made;
    beast.stuck = made < wanted / 2 ? beast.stuck + dt : 0;
  }

  /** A place near its home with a free way to it. */
  function stroll(beast: Beast): Spot | undefined {
    const { range, way } = PEACE[beast.kind];
    const others = beast.group.beasts.filter((one) => one !== beast);
    for (let i = 0; i < TRIES; i++) {
      const [heading, metres] = [rng.range(0, 2 * Math.PI), rng.range(way[0], way[1])];
      const spot = ahead(beast, heading, metres);
      const alone = others.every((one) => apart(one.target ?? one, spot) > SPACE);
      if (!alone || apart(spot, beast.base) > range) continue;
      const steps = Math.ceil(metres / RADIUS);
      const free = Array.from({ length: steps }, (_, step) => ((step + 1) * metres) / steps).every(
        (part) => isClear(ahead(beast, heading, part), ELBOW),
      );
      if (free && woodBetween(places, beast, spot)) return spot;
    }
    return undefined;
  }

  function rest(beast: Beast) {
    const listens = rng.next() < LISTENS;
    const [least, longest] = listens ? LISTEN : PEACE[beast.kind].rest;
    const seconds = rng.range(least, longest);
    become(beast, "graze", listens ? "look" : "graze", seconds);
  }

  function graze(beast: Beast, dt: number) {
    const { target, kind } = beast;
    if (target) {
      const there = apart(beast, target) < RADIUS / 2;
      if (there || beast.stuck > STUCK) rest(beast);
      else move(beast, headingTo(beast, target), WALK[kind], dt);
      return;
    }
    move(beast, beast.heading, 0, dt);
    beast.timer -= dt;
    if (beast.timer > 0) return;
    beast.target = stroll(beast);
    beast.stuck = 0;
    if (beast.target) strike(beast, "walk");
    else rest(beast);
  }

  function listen(beast: Beast, threat: Threat | undefined, dt: number) {
    const { state, kind } = beast;
    const near = state === "look" ? threat && threat.gap <= ALERT[kind] : inQuiet(threat);
    move(beast, threat ? headingTo(beast, threat.danger) : beast.heading, 0, dt);
    beast.timer = near ? (state === "look" ? LOOK_ON : CALM) : beast.timer - dt;
    if (beast.timer > 0) return;
    beast.base = { x: beast.x, z: beast.z };
    rest(beast);
  }

  const inQuiet = (threat: Threat | undefined) => threat && threat.distance <= QUIET;

  function plan(
    beast: Beast,
    { danger }: Threat,
    dangers: readonly Danger[],
    metres = rng.range(...FLIGHT),
  ) {
    const turn = rng.range(-0.05, 0.05);
    const way = wayOut(places, beast, { metres, speed: RUN[beast.kind], turn }, danger, dangers);
    const cornered = way.metres < CORNER;
    beast.way = way.heading;
    beast.left = cornered ? 0 : way.metres;
    strike(beast, cornered ? "look" : "run");
    beast.steer = 0;
    beast.ran = 0;
    beast.stuck = 0;
  }

  /** The direction next to its way that is free of trunks, of the others and of the end of the wood. */
  function around({ x, z, way, group, heading }: Beast): number {
    const others = group.beasts.filter((one) => one.x !== x || one.z !== z);
    const isOpen = (course: number) =>
      AHEAD.every((metres) => {
        const spot = ahead({ x, z }, course, metres);
        return (
          places.has(spot.x, spot.z) &&
          isClear(spot, ELBOW) &&
          others.every((one) => apart(one, spot) > ELBOW)
        );
      });
    const side = SIDES.find((turn) => isOpen(way + turn));
    return side === undefined ? heading : way + side;
  }

  function flee(beast: Beast, threat: Threat | undefined, dangers: readonly Danger[], dt: number) {
    const cornered = beast.pose === "look";
    const old = beast.ran > ANEW;
    beast.ran += dt;
    if (
      cornered ? old : beast.left <= 0 || beast.stuck > STUCK || (old && threat && threat.gap <= 0)
    ) {
      if (!threat || threat.gap > ALERT[beast.kind]) {
        become(beast, "wait", "look", CALM);
        return;
      }
      // On the same flight only the direction is new.
      plan(beast, threat, dangers, beast.left > 0 ? Math.max(beast.left, ON) : undefined);
    }
    if (beast.pose === "look") {
      move(beast, threat ? headingTo(beast, threat.danger) : beast.heading, 0, dt);
      return;
    }
    beast.steer -= dt;
    if (beast.steer <= 0) {
      beast.course = around(beast);
      beast.steer = STEER;
    }
    move(beast, beast.course, RUN[beast.kind], dt);
  }

  function live(beast: Beast, threat: Threat | undefined, dangers: readonly Danger[], dt: number) {
    if (beast.state === "graze" && threat && threat.gap <= ALERT[beast.kind]) {
      become(beast, "look", "look", LOOK_ON);
    }
    if (beast.state === "graze") graze(beast, dt);
    else if (beast.state === "flee") flee(beast, threat, dangers, dt);
    else listen(beast, threat, dt);
    beast.share = Math.min(1, beast.share + dt / BLEND);
    const goal = gaits[beast.kind](beast.pose);
    beast.gait = beast.share < 1 ? mixGaits(beast.from, goal, beast.share) : goal;
  }

  /** The whole herd runs when one of them is frightened. */
  function startle({ beasts }: Group, threat: Threat, dangers: readonly Danger[]) {
    const calm = beasts.filter(({ state }) => state !== "flee");
    const [first] = calm;
    if (!first) return;
    if (calm.length === beasts.length) fled.push({ x: first.x, z: first.z });
    for (const beast of calm) {
      beast.state = "flee";
      beast.target = undefined;
      plan(beast, threat, dangers);
    }
  }

  /** Out of the way of a vehicle that would touch it, to the nearest free place in the wood. */
  function stepAside(beast: Beast, boxes: readonly Box[]) {
    const { x, z } = beast;
    // Most vehicles are far away: that takes no angles.
    const near = boxes.filter((box) => {
      const reach = OFF_CAR + box.halfLength + box.halfWidth;
      return Math.abs(box.x - x) < reach && Math.abs(box.z - z) < reach;
    });
    const out = near.map((box) => circleOutOfBox(x, z, OFF_CAR, box)).find(Boolean);
    if (!out) return;
    const rings = Array.from({ length: 12 * RINGS }, (_, i) =>
      ahead(beast, (i * Math.PI) / 6, 1 + Math.floor(i / 12)),
    );
    const free = [out, ...rings].find(
      (spot) =>
        places.has(spot.x, spot.z) &&
        isClear(spot, RADIUS) &&
        clearOfBodies(spot, OFF_CAR, boxes) &&
        woodBetween(places, beast, spot),
    );
    if (!free) return;
    beast.x = free.x;
    beast.z = free.z;
    beast.y = groundAt(free.x, free.z);
  }

  return {
    /** All that are awake, at most 26: draw these. */
    get animals(): readonly Animal[] {
      return animals;
    },
    /** `dangers` are those of `game.dangers()`; `players` are where the pictures are made. */
    step(
      dt: number,
      players: readonly Spot[],
      dangers: readonly Danger[],
      canSee: (x: number, z: number) => boolean,
    ) {
      time += dt;
      if (time >= nextCheck) {
        nextCheck = time + CHECK;
        tend(players, canSee);
        animals = groups.flatMap(({ beasts }) => beasts);
      }
      const feared = [...dangers, ...noises].filter(isFeared);
      noises = [];
      const boxes = dangers.flatMap(({ box }) => (box ? [box] : []));
      for (const group of awake()) {
        const near = nearTo(group.beasts[0] as Beast, feared);
        const threat = threatTo(group.home.kind, group.beasts, near);
        if (threat && threat.gap <= 0) startle(group, threat, near);
        for (const beast of group.beasts) {
          live(beast, threat, near, dt);
          stepAside(beast, boxes);
        }
      }
    },
    /** A crash, a shot or a horn: something that is over at once and frightens all within 60 m. */
    alarm({ x, z }: Spot) {
      noises.push({ kind: "noise", x, z, vx: 0, vz: 0 });
    },
    limit(next: Mood) {
      mood = next;
      if (next === "fall") most = FEW;
      if (next === "rise") most = MOST;
    },
    /** Where herds have begun to run since the last call, for the sound of the leaves. */
    takeFled(): readonly Spot[] {
      const now = fled;
      fled = [];
      return now;
    },
  };
}

export type Herd = ReturnType<typeof createHerd>;
