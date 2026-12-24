// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the crows of the sports ground. They sit on goals, masts, trees and the grass, walk about
 * and take off together now and then. Peanuts bring them down one after another. They peck them up,
 * steal from each other and fly off with some. The more often they are fed, the sooner and closer they
 * come. Pure state in fixed steps: the same seed and the same events give the same flock.
 */
import { createRng } from "../npc/rng";
import { apart, begin, billOf, goAlong, moveBody, newCrow, type Crow, type Goal } from "./crow";
import { approach, ARRIVED, circleSpot, fly, type Spot3, type Touch } from "./flight";
import { freshPeanuts, stepPeanut, throwPeanuts, type Hand, type Peanut } from "./peanuts";
import type { Perch } from "./perches";
import { pointOnPitch, type Pitch, type Spot } from "./pitches";

export interface FlockWorld {
  readonly pitches: readonly Pitch[];
  readonly perches: readonly Perch[];
  readonly groundAt: (x: number, z: number) => number;
  /** What a flying crow turns away from. */
  readonly touch: Touch;
  /** False once the goal, the mast or the tree of a perch lies on the ground. */
  readonly stands: (perch: Perch) => boolean;
}

/** Something that frightens crows closer than `radius` metres. */
export interface Scare extends Spot3 {
  readonly radius: number;
}

export interface Around {
  /** The player on foot; undefined while they drive or fly or are somewhere else. */
  readonly player:
    | { readonly x: number; readonly z: number; readonly heading: number; readonly speed: number }
    | undefined;
  readonly scares: readonly Scare[];
}

export type CallKind = "call" | "alarm" | "happy" | "beg";
export interface Call extends Spot3 {
  readonly kind: CallKind;
}

/** After so many feedings they trust the player as much as they ever do. */
export const FULL_TRUST = 6;
/** From these feedings on one crow and two crows follow the player, for so long (s). */
export const FOLLOW_FROM = [4, 7] as const;
export const FOLLOW_TIME = 60;
/** The least distance to the player (m): without trust, with full trust, and the closest ever. */
const KEEP = { shy: 4.6, tame: 1.6, least: 1.2 } as const;
/** While peanuts lie there they get braver, in metres per second. */
const BRAVER = 0.12;
/** Farther than this (m) they fly to a peanut, nearer they hop. */
const HOP_RANGE = 14;
/** The bill reaches a peanut so far away (m), and the peck before it has it (s). */
const REACH = 0.3;
const GRAB = 0.35;
const MEAL = [1.2, 2.2] as const;
/** The share of peanuts that a crow carries away to eat in peace. */
const TAKE_AWAY = 0.22;
/** A crow without a peanut robs one within this distance (m), so often per second. */
const ROB_RANGE = 3;
const ROB_RATE = 0.45;
/** A fright goes on to crows this near (m). */
const PANIC = 7;
/** Longer than this in the air (s) a crow goes straight down, whatever is in the way. */
const TIRED = 45;
/** Seconds between two calls of the whole flock. */
const CALL_GAP = 0.16;

const EMPTY_TOUCH: Touch = () => undefined;

export function createFlock(world: FlockWorld, seed: number, count: number) {
  const { pitches, perches, groundAt } = world;
  const rng = createRng(seed);
  const middle = {
    x: pitches.reduce((sum, { x }) => sum + x, 0) / pitches.length,
    z: pitches.reduce((sum, { z }) => sum + z, 0) / pitches.length,
  };
  const centre = { ...middle, y: groundAt(middle.x, middle.z) };
  const crows: Crow[] = [];
  let nuts: Peanut[] = [];
  let calls: Call[] = [];
  let time = 0;
  let quiet = 0;
  /** How many crows want each peanut in this step. */
  const wanted = new Map<number, number>();
  let nextNut = 0;
  let fedAt = -Infinity;
  const stats = { fed: 0, eaten: 0, stolen: 0, carried: 0, frights: 0 };

  const trust = () => Math.min(1, stats.fed / FULL_TRUST);
  const grass = (at: Spot): Goal => ({ x: at.x, y: groundAt(at.x, at.z), z: at.z });
  const nutOf = (crow: Crow) => nuts.find(({ id }) => id === crow.nut);
  const holds = (crow: Crow) => nutOf(crow)?.holder === crow.id;
  const chance = (rate: number, dt: number) => rng.next() < rate * dt;

  function say(crow: Crow, kind: CallKind) {
    if (quiet > 0) return;
    quiet = CALL_GAP;
    calls.push({ kind, x: crow.x, y: crow.y + 0.3, z: crow.z });
  }

  /** A free perch or a place in the grass, often beside another crow, away from `from`. */
  function choosePlace(from?: Spot): Goal {
    const far = (at: Spot) => !from || apart(at, from) > 35;
    const taken = new Set(crows.map(({ goal }) => goal.perch));
    if (rng.next() < 0.5) {
      const free = perches.flatMap((perch, index) =>
        !taken.has(index) && far(perch) && world.stands(perch) ? [{ perch, index }] : [],
      );
      const pick = free[rng.int(free.length)];
      if (pick) {
        const { x, y, z } = pick.perch;
        return { x, y, z, perch: pick.index };
      }
    }
    const beside = crows.filter((crow) => crow.mode === "ground" && far(crow));
    const mate = rng.next() < 0.6 ? beside[rng.int(beside.length)] : undefined;
    if (mate) {
      const [angle, away] = [rng.range(0, 2 * Math.PI), rng.range(1.2, 6)];
      return grass({ x: mate.x + away * Math.sin(angle), z: mate.z + away * Math.cos(angle) });
    }
    const pitch = pitches[rng.int(pitches.length)] as Pitch;
    let spot = pointOnPitch(pitch, rng.next(), rng.next());
    for (let i = 0; i < 6 && !far(spot); i++) spot = pointOnPitch(pitch, rng.next(), rng.next());
    return grass(spot);
  }

  function takeOff(crow: Crow, goal: Goal, circles: number) {
    if (crow.mode !== "air") {
      crow.aloft = 0;
      crow.vx = Math.sin(crow.heading) * 1.5;
      crow.vz = Math.cos(crow.heading) * 1.5;
      crow.vy = 3;
    }
    if (!holds(crow)) crow.nut = undefined;
    crow.mode = "air";
    crow.goal = goal;
    crow.circles = circles;
    crow.angle = Math.atan2(crow.x - middle.x, crow.z - middle.z);
    crow.way = undefined;
    crow.victim = undefined;
    begin(crow, "stand", 1);
  }

  function land(crow: Crow) {
    const { x, y, z, perch } = crow.goal;
    Object.assign(crow, { x, y, z, vx: 0, vy: 0, vz: 0 });
    crow.mode = perch === undefined ? "ground" : "sit";
    crow.rest = rng.range(18, 60);
    begin(crow, "look", rng.range(0.5, 2));
  }

  function stepAir(crow: Crow, flying: readonly Crow[], dt: number) {
    crow.aloft += dt;
    const { perch } = crow.goal;
    if (perch !== undefined && !world.stands(perches[perch] as Perch)) crow.goal = choosePlace();
    const touch = crow.aloft > TIRED ? EMPTY_TOUCH : world.touch;
    if (crow.circles > 0) {
      crow.circles -= dt;
      crow.angle += (8.5 / crow.radius) * dt;
      fly(
        crow,
        circleSpot(centre, crow.radius, crow.angle + 0.35, crow.lift),
        undefined,
        flying,
        touch,
        dt,
      );
      return;
    }
    fly(crow, approach(crow, crow.goal), crow.goal, flying, touch, dt);
    const { x, y, z } = crow.goal;
    if (Math.hypot(crow.x - x, crow.y - y, crow.z - z) < ARRIVED) land(crow);
  }

  /** Up and away from something; the peanuts are forgotten for a while. */
  function flee(crow: Crow, from: Spot) {
    crow.shy = rng.range(5, 9) * (1 - 0.4 * trust());
    crow.hungry = false;
    crow.notice = undefined;
    crow.alarm = undefined;
    crow.side = undefined;
    takeOff(crow, choosePlace(from), rng.range(3, 8));
  }

  function stepFrights(scares: readonly Scare[], dt: number) {
    for (const crow of crows) {
      const scare = scares.find(
        ({ x, y, z, radius }) => Math.hypot(crow.x - x, crow.y - y, crow.z - z) < radius,
      );
      if (scare && (crow.mode !== "air" || crow.circles <= 0)) {
        if (crow.mode !== "air") {
          stats.frights += 1;
          say(crow, "alarm");
          for (const mate of crows) {
            if (mate !== crow && mate.mode !== "air" && apart(mate, crow) < PANIC) {
              mate.alarm ??= rng.range(0.1, 0.6);
            }
          }
        }
        flee(crow, scare);
      } else if (crow.alarm !== undefined) {
        crow.alarm -= dt;
        if (crow.alarm <= 0) flee(crow, crow);
      }
    }
  }

  /** How near to the player a crow goes for a peanut now. */
  function keepAway(): number {
    const base = KEEP.shy + (KEEP.tame - KEEP.shy) * trust();
    const braver = nuts.length > 0 ? BRAVER * (time - fedAt) : 0;
    return Math.max(KEEP.least, base - braver);
  }

  /** A place in the grass beside a peanut, not too near to the player. */
  function besideNut(nut: Spot, player: Spot | undefined): Goal {
    const [angle, away] = [rng.range(0, 2 * Math.PI), rng.range(0.9, 2.2)];
    const spot = { x: nut.x + away * Math.sin(angle), z: nut.z + away * Math.cos(angle) };
    const gap = player ? apart(spot, player) : Infinity;
    const keep = keepAway() + 0.4;
    if (!player || gap >= keep) return grass(spot);
    const way = Math.atan2(nut.x - player.x, nut.z - player.z) + rng.range(-0.5, 0.5);
    return grass({ x: player.x + keep * Math.sin(way), z: player.z + keep * Math.cos(way) });
  }

  function eat(crow: Crow, nut: Peanut, dt: number) {
    if (crow.act !== "peck") begin(crow, "peck", crow.meal);
    crow.meal -= dt;
    if (crow.meal > 0) return;
    nuts = nuts.filter((one) => one !== nut);
    if (nuts.length === 0) endMeal();
    crow.nut = undefined;
    stats.eaten += 1;
    if (rng.next() < 0.7) say(crow, "happy");
    begin(crow, "look", 0.3);
  }

  /** It has the peanut: it eats here, or it carries it off to a quiet place. */
  function take(crow: Crow, nut: Peanut, away: number) {
    nut.holder = crow.id;
    nut.lies = true;
    crow.nut = nut.id;
    crow.victim = undefined;
    crow.meal = rng.range(...MEAL);
    if (rng.next() >= away) return;
    stats.carried += 1;
    takeOff(crow, choosePlace(crow), 0);
  }

  function rob(crow: Crow, victim: Crow, dt: number) {
    const nut = nutOf(victim);
    if (!nut || victim.mode !== "ground" || apart(crow, victim) > 2 * ROB_RANGE) {
      crow.victim = undefined;
      return;
    }
    goAlong(crow, victim, "hop", [], groundAt, dt);
    if (apart(crow, victim) > 0.5) return;
    stats.stolen += 1;
    victim.nut = undefined;
    victim.way = { x: 2 * victim.x - crow.x, z: 2 * victim.z - crow.z };
    say(victim, "alarm");
    take(crow, nut, 0.5);
  }

  /** The nearest peanut that lies free, far enough from the player, with one other crow at most. */
  function pickNut(crow: Crow, player: Spot | undefined): Peanut | undefined {
    const keep = keepAway();
    let best: Peanut | undefined;
    let nearest = Infinity;
    for (const nut of nuts) {
      if (!nut.lies || nut.holder !== undefined) continue;
      if (player && apart(nut, player) < keep) continue;
      const away = apart(crow, nut);
      if (away >= nearest || (wanted.get(nut.id) ?? 0) >= 2) continue;
      best = nut;
      nearest = away;
    }
    return best;
  }

  function goForNut(crow: Crow, nut: Peanut, player: Spot | undefined, dt: number) {
    const far = apart(crow, nut);
    if (crow.mode === "sit" || far > HOP_RANGE) {
      takeOff(crow, besideNut(nut, player), 0);
      return;
    }
    if (crow.nut !== nut.id) wanted.set(nut.id, (wanted.get(nut.id) ?? 0) + 1);
    crow.nut = nut.id;
    if (far > REACH) {
      goAlong(crow, nut, "hop", crows, groundAt, dt);
      return;
    }
    if (crow.act !== "peck") begin(crow, "peck", GRAB);
    if (crow.acted >= GRAB) take(crow, nut, TAKE_AWAY);
  }

  /** True while the peanuts keep it busy. */
  function feedOn(crow: Crow, player: Spot | undefined, dt: number): boolean {
    const own = nutOf(crow);
    if (own?.holder === crow.id) {
      eat(crow, own, dt);
      return true;
    }
    if (!crow.hungry) return false;
    const victim = crows.find(({ id }) => id === crow.victim);
    if (victim) {
      rob(crow, victim, dt);
      return true;
    }
    const free = own && own.holder === undefined ? own : pickNut(crow, player);
    if (free) {
      goForNut(crow, free, player, dt);
      return true;
    }
    crow.nut = undefined;
    const rich =
      crow.mode === "ground" && chance(ROB_RATE, dt)
        ? crows.find((other) => holds(other) && apart(other, crow) < ROB_RANGE)
        : undefined;
    crow.victim = rich?.id;
    return false;
  }

  /** The last peanut is gone: they stay a little, and go back to what crows do. */
  function endMeal() {
    for (const crow of crows) {
      crow.notice = undefined;
      if (crow.hungry) crow.rest = rng.range(12, 25);
      crow.hungry = false;
    }
  }

  /** After some feedings one or two crows go along with the player for a while. */
  function chooseFollowers(player: Around["player"]) {
    const wanted =
      time - fedAt < FOLLOW_TIME ? FOLLOW_FROM.filter((n) => stats.fed >= n).length : 0;
    const now = crows.filter(({ side }) => side !== undefined);
    if (!player || wanted === 0) {
      for (const crow of now) crow.side = undefined;
      return;
    }
    if (now.length >= wanted) return;
    const [next] = crows
      .filter(({ side, hungry, mode }) => side === undefined && !hungry && mode === "ground")
      .sort((a, b) => apart(a, player) - apart(b, player));
    if (next && apart(next, player) < 30) next.side = now[0]?.side === 1 ? -1 : 1;
  }

  /** In front of the player to one side: behind them walk the cats. */
  function follow(crow: Crow, player: NonNullable<Around["player"]>, dt: number): boolean {
    if (crow.side === undefined) return false;
    const way = player.heading + crow.side * 0.75;
    const spot = { x: player.x + 2.6 * Math.sin(way), z: player.z + 2.6 * Math.cos(way) };
    const left = apart(crow, spot);
    if (left > 7) {
      takeOff(crow, grass(spot), 0);
      return true;
    }
    if (left > 1 && !goAlong(crow, spot, "hop", crows, groundAt, dt)) return true;
    if (chance(0.16, dt)) say(crow, "beg");
    return false;
  }

  function idle(crow: Crow, dt: number) {
    if (crow.way) {
      if (goAlong(crow, crow.way, crow.act === "hop" ? "hop" : "walk", crows, groundAt, dt)) {
        crow.way = undefined;
        begin(crow, "look", rng.range(0.8, 2.5));
      }
      return;
    }
    if (chance(0.009, dt)) say(crow, "call");
    if (crow.actLeft > 0) return;
    crow.lookYaw = rng.range(-1.3, 1.3);
    const dice = rng.next();
    if (dice < 0.4) begin(crow, "look", rng.range(0.6, 1.8));
    else if (dice < 0.55) begin(crow, "preen", rng.range(2, 5));
    else if (crow.mode === "sit" || dice < 0.62) begin(crow, "stand", rng.range(1, 4));
    else if (dice < 0.72) begin(crow, "peck", rng.range(0.5, 1.4));
    else {
      const [angle, away] = [crow.heading + rng.range(-1.4, 1.4), rng.range(0.6, 3.5)];
      crow.way = { x: crow.x + away * Math.sin(angle), z: crow.z + away * Math.cos(angle) };
      begin(crow, dice < 0.8 ? "hop" : "walk", 0);
    }
  }

  /** It wants another place; sometimes the crows around it come along for a round. */
  function moveOn(crow: Crow) {
    const round = rng.next() < 0.35;
    const mates = round
      ? crows.filter((one) => one.mode !== "air" && apart(one, crow) < 9)
      : [crow];
    for (const mate of mates) {
      if (mate.hungry || holds(mate) || mate.side !== undefined) continue;
      takeOff(mate, choosePlace(), round ? rng.range(5, 14) : 0);
    }
    say(crow, "call");
  }

  /** The player comes too near: it hops aside. */
  function giveWay(crow: Crow, player: NonNullable<Around["player"]>): void {
    const gap = apart(crow, player);
    if (crow.mode !== "ground" || player.speed < 0.3 || gap > keepAway() * 0.55) return;
    if (holds(crow) || crow.side !== undefined) return;
    const share = 2 / Math.max(gap, 0.1);
    crow.way = {
      x: crow.x + (crow.x - player.x) * share,
      z: crow.z + (crow.z - player.z) * share,
    };
    crow.nut = undefined;
    begin(crow, "hop", 0);
  }

  function stepCrow(crow: Crow, player: Around["player"], flying: readonly Crow[], dt: number) {
    crow.actLeft -= dt;
    crow.acted += dt;
    if (crow.shy > 0) {
      crow.shy -= dt;
      if (crow.shy <= 0 && nuts.length > 0) crow.notice = rng.range(0, 2);
    }
    if (crow.notice !== undefined) {
      crow.notice -= dt;
      if (crow.notice <= 0) {
        crow.notice = undefined;
        crow.hungry = true;
        if (rng.next() < 0.7) say(crow, "call");
        const nut = pickNut(crow, player) ?? nuts[0];
        if (crow.mode === "air" && nut) takeOff(crow, besideNut(nut, player), 0);
      }
    }
    if (crow.mode === "air") {
      stepAir(crow, flying, dt);
      return;
    }
    if (player) giveWay(crow, player);
    if (crow.goal.perch !== undefined && !world.stands(perches[crow.goal.perch] as Perch)) {
      flee(crow, crow);
      return;
    }
    if (!crow.way && feedOn(crow, player, dt)) return;
    if (!crow.way && player && follow(crow, player, dt)) return;
    crow.rest -= dt;
    if (crow.rest <= 0 && !crow.hungry) moveOn(crow);
    else idle(crow, dt);
  }

  for (let id = 0; id < count; id++) crows.push(newCrow(id, choosePlace(), rng));

  return {
    crows: crows as readonly Readonly<Crow>[],
    get peanuts(): readonly Readonly<Peanut>[] {
      return nuts;
    },
    get stats() {
      return { ...stats };
    },
    get followers() {
      return crows.filter(({ side }) => side !== undefined).length;
    },
    get trust() {
      return trust();
    },
    /** A handful of peanuts. The nearest crows see it first. */
    feed(hand: Hand) {
      const thrown = throwPeanuts(hand, rng, nextNut);
      nextNut += thrown.length;
      nuts = freshPeanuts([...nuts, ...thrown]);
      stats.fed += 1;
      fedAt = time;
      const [first, gap] = [2.2 - 1.6 * trust(), 0.55 - 0.3 * trust()];
      const guests = crows
        .filter(({ shy, hungry }) => shy <= 0 && !hungry)
        .sort((a, b) => apart(a, hand) - apart(b, hand))
        .slice(0, 10 + 2 * stats.fed);
      guests.forEach((crow, i) => (crow.notice = first + gap * i + rng.range(0, 0.6)));
    },
    /** What they said since the last question. */
    takeCalls(): Call[] {
      const said = calls;
      calls = [];
      return said;
    },
    step(dt: number, { player, scares }: Around) {
      time += dt;
      quiet -= dt;
      for (const nut of nuts) stepPeanut(nut, dt, groundAt);
      if (nuts.length > 0) {
        nuts = freshPeanuts(nuts);
        if (nuts.length === 0) endMeal();
      }
      stepFrights(scares, dt);
      wanted.clear();
      for (const { nut } of crows)
        if (nut !== undefined) wanted.set(nut, (wanted.get(nut) ?? 0) + 1);
      chooseFollowers(player);
      const flying = crows.filter(({ mode }) => mode === "air");
      for (const crow of crows) {
        stepCrow(crow, player, flying, dt);
        moveBody(crow, time, dt);
      }
      for (const nut of nuts) {
        const holder = nut.holder === undefined ? undefined : crows[nut.holder];
        if (holder) Object.assign(nut, billOf(holder));
      }
    },
  };
}
export type Flock = ReturnType<typeof createFlock>;
