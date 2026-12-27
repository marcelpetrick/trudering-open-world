// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the speed checks (REQ-094): which place is open, who is measured, what the officer and
 * the patrol car do, and when a check goes. Pure. The game does not use this file yet: that comes when
 * the speed checks are wired into the police chase (REQ-094).
 *
 * far -> open: the camera of the game comes near, no chase runs, and nobody sees it appear.
 * open -> chasing: a chase runs, for a ticket or for something else. Nobody is measured any more.
 * open, chasing -> broken: a vehicle touched the speed camera, which falls.
 * open -> far: the player has gone.
 * chasing, broken -> far: the player has gone, or the chase is over and nobody has looked for 2 s.
 *   Such a check comes back only after the player has gone away from it.
 *
 * Each fixed step the game calls `step`, after the player's vehicle has moved and before the patrol.
 */
import type { ArrestSetting, Player3D } from "../arrest";
import { smooth } from "../arrestPoses";
import { circleOutOfBox } from "../../cars/collision";
import type { Steps } from "../../guard/steps";
import type { Slot } from "../../npc/spawn";
import type { Rng } from "../../rng";
import { createSpeedTrapWatch, flashOpacity } from "../../street/speedTrap";
import type { ChasePhase } from "../chase";
import type { PolicePose, PoliceView } from "../drive";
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
  /** A hit on the parked patrol car at this closing speed starts a chase. */
  ram: 4,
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

/** What the game says in each fixed step. */
export interface ChecksView {
  /** Undefined on foot, in a house, in the air, and while a vehicle is towed: nobody is measured. */
  readonly driven: Driven | undefined;
  /** The other vehicles on the ground, without the parked patrol car; asked for only near a check. */
  readonly vehicles: () => readonly Solid[];
  /** The people in the streets; asked for only when a check is about to open. */
  readonly people: () => readonly Spot[];
  readonly phase: ChasePhase;
  /** The camera of the game, and what it sees. */
  readonly eye: Spot;
  readonly canSee: PoliceView["canSee"];
}

/** Somebody was faster than the limit. The speed is the one on the dial. */
export interface Ticket {
  readonly kmh: number;
  readonly limit: number;
  /** The number of the place in this session. */
  readonly site: number;
}

/** What happened in a step. */
export interface CheckNews {
  /** Flash the screen, show the ticket, and start a chase if the player allows chases. */
  readonly ticket: Ticket | undefined;
  /** The player's vehicle has knocked the speed camera over: a hit like that on a sign. */
  readonly felled: boolean;
}

/** The patrol car of a check, for the police driver that takes it over. */
export interface ParkedCar {
  readonly pose: PolicePose;
  /** The place on its lane, and how far to the left of it the car stands (m), as in drive.ts. */
  readonly at: Slot;
  readonly shift: number;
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
  readonly watch: ReturnType<typeof createSpeedTrapWatch>;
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

/** The speed checks of one session. `start` is where the player's car stands at first. */
export function createChecks(world: ChecksWorld, random: Rng, start: Spot) {
  let search: Steps<readonly CheckSite[]> | undefined = chooseSites(world, random, start);
  let sites: readonly CheckSite[] = [];
  let live: Live | undefined;
  /** The checks that have ended, until the player has gone away from them. */
  const spent = new Set<CheckSite>();
  let clock = 0;
  let flashedAt = -Infinity;
  const since = (at: number) => clock - at;

  function open({ driven, vehicles, people, phase, eye, canSee }: ChecksView) {
    if (phase !== "idle") return;
    const index = sites.findIndex((one) => !spent.has(one) && apart(one, eye) < CHECK.opens);
    const site = sites[index];
    if (!site) return;
    const parked = parkedPose(world.graph, site);
    const away = apart(site, eye);
    const isSeen = [site.camera, site.officer, parked].some(({ x, z }) => canSee(x, z));
    if (away < (isSeen ? CHECK.openly : CHECK.hidden)) return;
    const bodies = [...vehicles(), ...(driven ? [driven] : []), ...peopleBoxes(people())];
    if (!siteIsFree(world, site, bodies)) return;
    live = {
      ...{ site, index, watch: watchOf(site), officer: createCheckOfficer(world, site) },
      car: { ...parked, y: world.heightAt(parked.x, parked.z), speed: 0 },
      ...{ chased: false, fallen: undefined, unseen: 0 },
    };
  }

  function measure({ watch, site, index }: Live, driven: Driven): Ticket | undefined {
    const { from, speed } = driven;
    const kmh = watch.observe(from, driven, from.speed, clock * MS_PER_STEP, speed)?.kmh ?? 0;
    return kmh > site.limit ? { kmh, limit: site.limit, site: index } : undefined;
  }

  /** Knocks the speed camera over when a vehicle touches it. True when the player did it. */
  function fell(now: Live, vehicles: readonly Solid[], driven: Driven | undefined): boolean {
    const { x, z } = now.site.camera;
    const by = vehicles.find((box) => circleOutOfBox(x, z, CHECK.touch, box));
    if (by) now.fallen = { at: clock, to: by.heading + (by.speed < 0 ? Math.PI : 0) };
    return by !== undefined && by === driven;
  }

  /** The check goes when the player has gone, or when it has ended and nobody looks. */
  function leave(now: Live, { phase, eye, canSee }: ChecksView) {
    const { site, officer, car, chased, fallen } = now;
    const isSeen = [site.camera, officer.spot, car].some((spot) => spot && canSee(spot.x, spot.z));
    now.unseen = isSeen ? 0 : now.unseen + 1;
    const ended = chased || fallen !== undefined;
    const over = ended && phase === "idle" && now.unseen >= steps(CHECK.unseen);
    if (!over && apart(site, eye) <= CHECK.closes) return;
    if (ended) spent.add(site);
    live = undefined;
  }

  function run(now: Live, view: ChecksView): CheckNews | undefined {
    const { driven, phase } = view;
    const vehicles = [...view.vehicles(), ...(driven ? [driven] : [])];
    now.chased ||= phase !== "idle";
    const felled = !now.fallen && fell(now, vehicles, driven);
    const measures = !now.chased && !now.fallen;
    const ticket = measures && driven ? measure(now, driven) : undefined;
    if (ticket) flashedAt = clock;
    now.officer.step(vehicles, now.chased || since(flashedAt) < steps(CHECK.radio));
    leave(now, view);
    return ticket || felled ? { ticket, felled } : undefined;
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
    step(view: ChecksView): CheckNews | undefined {
      clock += 1;
      if (search) {
        const found = search.next();
        if (!found.done) return undefined;
        sites = found.value;
        search = undefined;
        return undefined;
      }
      for (const site of spent) if (apart(site, view.eye) > CHECK.closes) spent.delete(site);
      if (live) return run(live, view);
      open(view);
      return undefined;
    },
    /** The player's vehicle has hit the parked patrol car. True when that starts a chase. */
    ram(closing: number): boolean {
      return live?.car !== undefined && closing >= CHECK.ram;
    },
    /** A chase starts: the patrol car drives off from here and is the check's no more. */
    takeCar(): ParkedCar | undefined {
      if (!live?.car) return undefined;
      const { car: pose, site } = live;
      live.car = undefined;
      return { pose, at: site.car, shift: -CHECKS.car.right };
    },
    /** How strong the red flash on the screen is now; `calm` for a player who wants little motion. */
    flash(calm = false): number {
      const now = flashOpacity(since(flashedAt) * MS_PER_STEP);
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
        lamp: since(flashedAt) < steps(CHECK.lamp),
        officer: officer.draw(t),
      };
    },
    /** A new start of the police part (REQ-080): no check is open, and the places stay. */
    clear(): void {
      live = undefined;
      spent.clear();
      flashedAt = -Infinity;
    },
  };
}

export type Checks = ReturnType<typeof createChecks>;
