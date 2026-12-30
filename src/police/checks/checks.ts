// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the speed checks (REQ-094): which place is open, who is measured, what the officer and
 * the patrol car do, and when a check goes. Pure; inGame.ts brings
 * them into the game.
 *
 * far -> open: the camera of the game comes near, no chase runs, no dead police car of the last one has
 *   the place of the patrol car, and nobody sees it appear.
 * open -> chasing: a chase runs, for a ticket or for something else. Nobody is measured any more.
 * open, chasing -> broken: a vehicle touched the speed camera, which falls.
 * open -> far: the player has gone.
 * chasing, broken -> far: the player has gone, or the chase is over and nobody has looked for 2 s.
 *   Such a check comes back only after the player has gone away from it.
 *
 * Each fixed step the game calls `step`, after the vehicles have moved and before the patrol. The players
 * share the check near them (REQ-104): each one is measured, and it opens and goes by the nearest one.
 */
import type { ArrestSetting, Player3D } from "../arrest";
import { smooth } from "../arrestPoses";
import { circleOutOfBox } from "../../cars/collision";
import type { Steps } from "../../guard/steps";
import type { Player } from "../../players/player";
import type { Rng } from "../../rng";
import { createSpeedTrapWatch, flashOpacity } from "../../street/speedTrap";
import type { ChasePhase } from "../chase";
import type { ParkedCar, PolicePose, PoliceView } from "../drive";
import { apart, type Spot } from "../footpath";
import { POLICE, steps } from "../rules";
import { peopleBoxes, type Solid } from "../space";
import { createCheckOfficer, type CheckOfficer } from "./officer";
import {
  CHECKS,
  chooseSites,
  parkedPose,
  siteIsFree,
  type CheckSite,
  type SiteWorld,
} from "./sites";

/** Lengths in metres, times in seconds, speeds in m/s; first guesses for the owner to judge (A-94). */
export const CHECK = {
  /** A check opens within this distance of the game's camera and goes farther away than `closes`. */
  opens: 250,
  closes: 260,
  /** From here on it may appear in view; nearer only unseen, and never nearer than `hidden`. */
  openly: 200,
  hidden: 60,
  /** After a chase, or with a broken camera, it goes when nobody has looked for so long. */
  unseen: 2,
  /** The gate reaches this far to both sides of the middle of the lane. */
  reach: 10,
  /** The lamp of the speed camera is lit this long, and the officer talks into the radio this long. */
  lamp: 0.1,
  radio: 3,
  /** The brightest flash on the screen for a player who wants little motion. */
  calm: 0.25,
  /** A vehicle this close to the middle of the speed camera knocks it over, which takes so long. */
  touch: 0.35,
  fall: 0.4,
} as const;

/** The watch of the fixed cameras compares before it rounds. From here on the dial shows one more. */
const ROUNDS_UP = 0.5 - 1e-9;
const MS_PER_STEP = 1000 / POLICE.stepsPerSecond;

export interface ChecksWorld extends SiteWorld {
  /** True where an officer has room now, as for the arrest scene (arrestRoom). */
  readonly free: ArrestSetting["free"];
  readonly heightAt: (x: number, z: number) => number;
}

/** The vehicle that the player drives: where it is now, and where it was before this step. */
export interface Driven extends Solid {
  readonly from: Spot & { readonly speed: number };
}

/** Whom a ticket is for, and where they read it. */
export type Whom = Pick<Player, "notes">;

/** REQ-104: a player as the checks see them. */
export interface Motorist {
  readonly who: Whom;
  /** Undefined on foot, in a house, in the air, and while a vehicle is towed: nobody is measured. */
  readonly driven: Driven | undefined;
  /** The chase after them. */
  readonly phase: ChasePhase;
  /** Their camera. */
  readonly eye: Spot;
}

/** What the game says in each fixed step. */
export interface ChecksView {
  /** Everybody who plays; at least one. */
  readonly players: readonly Motorist[];
  /** The other vehicles on the ground, without the parked patrol car; asked for only near a check. */
  readonly vehicles: () => readonly Solid[];
  /** The people in the streets; asked for only when a check is about to open. */
  readonly people: () => readonly Spot[];
  /** The patrol car of a new check has its place among the police cars: no dead car stands in it. */
  readonly hasPlace: boolean;
  /** What the last picture shows to anybody. */
  readonly canSee: PoliceView["canSee"];
}

/** Somebody was faster than the limit. The speed is the one on the dial. */
export interface Ticket {
  readonly kmh: number;
  readonly limit: number;
  /** The number of the place in this session. */
  readonly site: number;
}

/** What happened to a player in a step. */
export interface CheckNews {
  readonly who: Whom;
  /** Flash the screen, show the ticket, and start a chase if the player allows chases. */
  readonly ticket: Ticket | undefined;
  /** The player's vehicle has knocked the speed camera over: a hit like that on a sign. */
  readonly felled: boolean;
}

export type CheckState = "open" | "chasing" | "broken";

/** A check as drawn now. */
export interface CheckFrame {
  readonly camera: Spot & {
    readonly y: number;
    /** It looks there; 0 is +z. */
    readonly facing: number;
    /** From 0, upright, to 1, on the ground, and the way it falls. */
    readonly fall: number;
    readonly fallsTo: number;
  };
  /** The lamp of the speed camera is lit. */
  readonly lamp: boolean;
  readonly officer: Player3D;
}

/** The check near the player. */
interface Live {
  readonly site: CheckSite;
  readonly index: number;
  /** Each player is measured on their own. */
  readonly watches: Map<Whom, ReturnType<typeof createSpeedTrapWatch>>;
  readonly officer: CheckOfficer;
  /** The parked patrol car, until it drives off. */
  car: PolicePose | undefined;
  /** A chase has run since it opened. */
  chased: boolean;
  /** When the speed camera fell, and which way. */
  fallen: { readonly at: number; readonly to: number } | undefined;
  /** Steps in a row in which nobody saw any of it. */
  unseen: number;
}

/** The gate of a check: its angle runs from +x to +z, that of a lane from +z to +x. */
const watchOf = ({ x, z, heading, limit, camera }: CheckSite) =>
  createSpeedTrapWatch([
    {
      ...{ x, z, heading: Math.PI / 2 - heading, limit: limit + ROUNDS_UP, reach: CHECK.reach },
      camera: [camera.x, camera.z],
    },
  ]);

const drivenBy = (players: readonly Motorist[]) =>
  players.flatMap(({ driven }) => (driven ? [driven] : []));

/** The speed checks of one session. `start` is where the player's car stands at first. */
export function createChecks(world: ChecksWorld, random: Rng, start: Spot) {
  let search: Steps<readonly CheckSite[]> | undefined = chooseSites(world, random, start);
  let sites: readonly CheckSite[] = [];
  let live: Live | undefined;
  /** The checks that have ended, until the player has gone away from them. */
  const spent = new Set<CheckSite>();
  let clock = 0;
  /** When each player was flashed the last time. */
  const flashes = new Map<Whom, number>();
  const since = (at = -Infinity) => clock - at;
  const lastFlash = () => Math.max(-Infinity, ...flashes.values());
  /** How far the nearest camera is from a place. */
  const nearest = (spot: Spot, players: readonly Motorist[]) =>
    Math.min(...players.map(({ eye }) => apart(spot, eye)));

  function open({ players, vehicles, people, hasPlace, canSee }: ChecksView) {
    const idle = players.filter(({ phase }) => phase === "idle");
    if (idle.length === 0 || !hasPlace) return;
    const index = sites.findIndex((one) => !spent.has(one) && nearest(one, idle) < CHECK.opens);
    const site = sites[index];
    if (!site) return;
    const parked = parkedPose(world.graph, site);
    const away = nearest(site, players);
    const isSeen = [site.camera, site.officer, parked].some(({ x, z }) => canSee(x, z));
    if (away < (isSeen ? CHECK.openly : CHECK.hidden)) return;
    const bodies = [...vehicles(), ...drivenBy(players), ...peopleBoxes(people())];
    if (!siteIsFree(world, site, bodies)) return;
    live = {
      ...{ site, index, watches: new Map(), officer: createCheckOfficer(world, site) },
      car: { ...parked, y: world.heightAt(parked.x, parked.z), speed: 0 },
      ...{ chased: false, fallen: undefined, unseen: 0 },
    };
  }

  function measure({ watches, site, index }: Live, who: Whom, driven: Driven): Ticket | undefined {
    const watch = watches.get(who) ?? watchOf(site);
    watches.set(who, watch);
    const { from, speed } = driven;
    const kmh = watch.observe(from, driven, from.speed, clock * MS_PER_STEP, speed)?.kmh ?? 0;
    return kmh > site.limit ? { kmh, limit: site.limit, site: index } : undefined;
  }

  /** Knocks the speed camera over when a vehicle touches it, and returns that vehicle. */
  function fell(now: Live, vehicles: readonly Solid[]): Solid | undefined {
    const { x, z } = now.site.camera;
    const by = vehicles.find((box) => circleOutOfBox(x, z, CHECK.touch, box));
    if (by) now.fallen = { at: clock, to: by.heading + (by.speed < 0 ? Math.PI : 0) };
    return by;
  }

  /** The check goes when everybody has gone, or when it has ended and nobody looks. */
  function leave(now: Live, away: number, phase: ChasePhase, canSee: ChecksView["canSee"]) {
    const { site, officer, car, chased, fallen } = now;
    const isSeen = [site.camera, officer.spot, car].some((spot) => spot && canSee(spot.x, spot.z));
    now.unseen = isSeen ? 0 : now.unseen + 1;
    const ended = chased || fallen !== undefined;
    const over = ended && phase === "idle" && now.unseen >= steps(CHECK.unseen);
    if (!over && away <= CHECK.closes) return;
    if (ended) spent.add(site);
    live = undefined;
  }

  function run(now: Live, { players, vehicles, canSee }: ChecksView): readonly CheckNews[] {
    const all = [...vehicles(), ...drivenBy(players)];
    // The check goes by the chase after the player whose camera is nearest to it.
    const away = nearest(now.site, players);
    const { phase } = players.find(({ eye }) => apart(now.site, eye) === away) as Motorist;
    now.chased ||= phase !== "idle";
    const by = now.fallen ? undefined : fell(now, all);
    const measures = !now.chased && !now.fallen;
    const news = players.flatMap(({ who, driven, phase }): CheckNews[] => {
      if (!driven) return [];
      const ticket = measures && phase === "idle" ? measure(now, who, driven) : undefined;
      if (ticket) flashes.set(who, clock);
      const felled = by === driven;
      return ticket || felled ? [{ who, ticket, felled }] : [];
    });
    now.officer.step(all, now.chased || since(lastFlash()) < steps(CHECK.radio));
    leave(now, away, phase, canSee);
    return news;
  }

  return {
    /** The places are known. */
    get ready(): boolean {
      return search === undefined;
    },
    get sites(): readonly CheckSite[] {
      return sites;
    },
    /** The check near the player, if there is one. */
    get live():
      { readonly site: CheckSite; readonly index: number; readonly state: CheckState } | undefined {
      if (!live) return undefined;
      const { site, index, chased, fallen } = live;
      return { site, index, state: fallen ? "broken" : chased ? "chasing" : "open" };
    },
    /** The parked patrol car: a solid body, and one of the police cars to draw. */
    get car(): PolicePose | undefined {
      return live?.car;
    },
    /** One fixed step of 1/60 s. The first ones look for the places, a little in each. */
    step(view: ChecksView): readonly CheckNews[] {
      clock += 1;
      if (search) {
        const found = search.next();
        if (!found.done) return [];
        sites = found.value;
        search = undefined;
        return [];
      }
      for (const site of spent) if (nearest(site, view.players) > CHECK.closes) spent.delete(site);
      if (live) return run(live, view);
      open(view);
      return [];
    },
    /** A chase starts: the patrol car drives off from here and is the check's no more. */
    takeCar(): ParkedCar | undefined {
      if (!live?.car) return undefined;
      const { car: pose, site } = live;
      live.car = undefined;
      return { pose, at: site.car, shift: -CHECKS.car.right };
    },
    /** How strong the red flash is for a player now; `calm` for one who wants little motion. */
    flash(who: Whom, calm = false): number {
      const now = flashOpacity(since(flashes.get(who)) * MS_PER_STEP);
      return calm ? (now * CHECK.calm) / flashOpacity(0) : now;
    },
    /** The check as drawn, `t` of a step after the one before the last. */
    draw(t: number): CheckFrame | undefined {
      if (!live) return undefined;
      const { site, fallen, officer } = live;
      const { x, z } = site.camera;
      const fall = fallen ? smooth((since(fallen.at) + t - 1) / steps(CHECK.fall)) : 0;
      return {
        camera: {
          ...{ x, y: world.heightAt(x, z), z, facing: site.facing },
          ...{ fall, fallsTo: fallen?.to ?? 0 },
        },
        lamp: since(lastFlash()) < steps(CHECK.lamp),
        officer: officer.draw(t),
      };
    },
    /** A new start of the police part (REQ-080): no check is open, and the places stay. */
    clear(): void {
      live = undefined;
      spent.clear();
      flashes.clear();
    },
  };
}

export type Checks = ReturnType<typeof createChecks>;
