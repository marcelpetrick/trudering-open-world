// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the step of the city around the vehicles. The driving of each player (driving.ts) has moved
 * its own vehicle before. Here follows, once for all players, what the vehicles meet: the traffic and
 * the police, each other, posts and trees that fall, shoved cars, the tracks and the police.
 */
import type { Contacts } from "../car/contact";
import type { createStunts } from "../car/stunts";
import { bodyHeading, bottomHeight } from "../cars/flight";
import type { createPanelDebris } from "../fx/panelDebris";
import type { createScrapeEffects } from "../fx/sparks";
import type { PeopleScene } from "../npc/scene";
import type { FrameProfile } from "../perf/frameProfile";
import type { PoliceScene } from "../police/scene";
import type { createBreakScene } from "../street/breakScene";
import type { Driving } from "./driving";
import type { Moment } from "./frame";
import { STEP } from "./walker";

/** REQ-081: a hit car leaves tracks from this speed (m/s) on, at most so high (m) above the ground. */
const ROLLING = 0.3;
const ON_WHEELS = 0.12;
/** The numbers of the tracks of hit cars follow those of the police cars (squad.ts has up to 4). */
const MOST_POLICE = 10;

/** What the step needs of the game. */
export interface VehiclesGame {
  readonly world: { readonly heightAt: (x: number, z: number) => number };
  readonly npcs: Pick<PeopleScene, "of">;
}

export interface VehiclesOptions {
  readonly page: Pick<Window, "addEventListener">;
  readonly police: Pick<PoliceScene, "patrol" | "step">;
  readonly breaking: Pick<ReturnType<typeof createBreakScene>, "step">;
  readonly panelDebris: Pick<ReturnType<typeof createPanelDebris>, "step">;
  readonly scrape: Pick<ReturnType<typeof createScrapeEffects>, "step">;
  readonly stunts: Pick<ReturnType<typeof createStunts>, "follow" | "step"> | undefined;
  readonly profile: Pick<FrameProfile, "begin" | "end"> | undefined;
}

/** The part of a driving that this step asks for. */
export type Driver = Pick<
  Driving,
  "id" | "play" | "events" | "drag" | "meet" | "ride" | "hull" | "track" | "stand"
>;

export function createVehicles({ world, npcs }: VehiclesGame, options: VehiclesOptions) {
  const { police, breaking, panelDebris, scrape, stunts, profile } = options;
  const drivers: Driver[] = [];
  let contacts: Contacts | undefined;
  /** Who meets the traffic now: a crash is theirs. */
  let meeting: Driver | undefined;

  // The traffic says a crash to the page. Out of a step it belongs to the first player.
  options.page.addEventListener("traffic-crash", ({ detail }) => {
    (meeting ?? drivers[0])?.events.hitTraffic(detail);
  });

  /** REQ-081: the police cars, and hit cars on their wheels, leave tracks on soft ground too. */
  function followOthers() {
    if (!stunts) return;
    police.patrol?.places.forEach((pose, i) => {
      if (pose) stunts.follow(i, pose);
    });
    for (const { id, body } of npcs.of((people) => people.simulation.wrecks)) {
      const rolls = body.face === "wheels" && Math.hypot(body.vx, body.vz) > ROLLING;
      if (!rolls || bottomHeight(body, world.heightAt) > ON_WHEELS) continue;
      stunts.follow(id < 0 ? id : MOST_POLICE + id, {
        ...{ x: body.x, z: body.z, heading: bodyHeading(body) },
      });
    }
  }

  function stepCity() {
    // The pieces that fly, and the sparks and road marks of the loose bumpers (REQ-038).
    panelDebris.step(STEP);
    scrape.step(STEP, ...drivers.map((driver) => driver.drag()));
    for (meeting of drivers) meeting.meet();
    meeting = undefined;
    contacts?.(drivers);
    for (const driver of drivers) driver.ride();
    profile?.begin("breakables");
    breaking.step(STEP, ...drivers.map(({ hull }) => hull));
    followOthers();
    for (const driver of drivers) driver.track();
    stunts?.step(STEP);
    profile?.end("breakables");
    profile?.begin("police");
    police.step();
    profile?.end("police");
  }

  return {
    /** The vehicle of one more player. */
    join(driver: Driver) {
      drivers.push(driver);
    },
    /** How the vehicles of two players touch (src/car/contact.ts); one player needs none. */
    meet(solve: Contacts) {
      contacts = solve;
    },
    /** The slot "vehicles": one fixed step, or none. */
    step: ({ steps }: Pick<Moment, "steps">) => {
      if (steps > 0) stepCity();
      for (const driver of drivers) driver.stand({ steps });
    },
  };
}
export type Vehicles = ReturnType<typeof createVehicles>;
