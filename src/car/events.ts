// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What happens to the vehicle of the player, in the game: dents, the wreck, the player who is thrown
 * out, the new vehicle, and what is seen and heard of it. The rules are in session.ts. Each event has
 * its line in `handlers`, so an event without one does not pass the type check. After its work each
 * event also goes to the page as a "car-event".
 */
import type { GameAudio } from "../audio/facade";
import { travelOf } from "../cars/collision";
import type { CarEffects } from "../fx";
import type { createPanelDebris, PanelHit } from "../fx/panelDebris";
import { crashStrength, emptyOf } from "../fx/shake";
import { distanceToCar, START_MODE, type ModeState } from "../game/mode";
import type { Play } from "../game/play";
import type { PostScene } from "../game/postScene";
import { RADIUS } from "../game/walker";
import type { Broken, Who } from "../npc";
import type { PeopleScene } from "../npc/scene";
import type { Player } from "../players/player";
import { parkedCarAt } from "../police/chase";
import type { PoliceScene } from "../police/scene";
import type { StreetLife } from "../street";
import type { Breakables } from "../street/breakables";
import type { createBreakScene } from "../street/breakScene";
import type { createJumpNotice } from "../ui/jumpNotice";
import type { Breaks } from "./breakThrough";
import type { CrashContact } from "./collision";
import { crushPush } from "./crush";
import type { CarState } from "./physics";
import { ejectSpot, reportCarCrash, type CarEvent, type stepCarSession } from "./session";
import type { createStunts } from "./stunts";
import type { VehicleModel } from "./vehicleModel";

type Spot = Pick<CarState, "x" | "z">;

/** What the events need of the game. */
export interface EventGame {
  /** REQ-104: the player whose vehicle it is. */
  readonly who: Who;
  readonly play: Play;
  readonly world: { readonly heightAt: (x: number, z: number) => number };
  readonly npcs: Pick<PeopleScene, "now">;
  readonly gameOptions: { readonly current: { readonly carDamage: boolean } };
  readonly audio: Pick<GameAudio, "impact" | "wheelThump">;
  readonly effects: Pick<CarEffects, "bump" | "dust" | "explode" | "clear">;
  readonly placeWalker: (spot: Spot, heading: number) => void;
  readonly setMode: (mode: ModeState) => void;
}

export interface EventOptions {
  readonly page: Pick<Window, "dispatchEvent">;
  /** REQ-104: whose vehicle it is. */
  readonly who: Pick<Player, "play">;
  /** All players, live. */
  readonly players: readonly unknown[];
  readonly police: Pick<PoliceScene, "of">;
  readonly posts: Pick<PostScene, "at" | "knockByCar">;
  readonly breakables: Pick<Breakables, "drop" | "parkedCars" | "shoved">;
  readonly breaking: Pick<ReturnType<typeof createBreakScene>, "press" | "breaks">;
  readonly streetLife: Pick<StreetLife, "showShoved"> | undefined;
  /** How many damaged cars have a shape of their own beside the parked ones (REQ-082). */
  readonly otherShapes: () => number;
  readonly panelDebris: Pick<ReturnType<typeof createPanelDebris>, "detach" | "shatter">;
  readonly stunts: Pick<ReturnType<typeof createStunts>, "land"> | undefined;
  readonly jumpNotice: Pick<ReturnType<typeof createJumpNotice>, "land">;
  /** The turn of each wheel; a new vehicle begins at 0. */
  readonly phases: number[];
  /** Where the player goes when an explosion leaves no other place. */
  readonly home: Spot;
  readonly canStand: (x: number, z: number) => boolean;
  readonly placeCar: (seconds: number) => void;
  /** The buttons and the key help: the car button shows only while a car can be driven. */
  readonly showKeys: () => void;
}

/** One line for each event: an event without a line, or a line without an event, is a type error. */
export type EventHandlers = {
  readonly [T in CarEvent["type"]]: (event: Extract<CarEvent, { type: T }>) => void;
};

export function createCarEvents(game: EventGame, options: EventOptions) {
  const { play, world, effects } = game;
  const { posts, breakables, placeCar } = options;
  const police = options.police.of(options.who);
  let explosions = 0;
  let respawns = 0;
  /** The car just before the latest crash, and that crash: a torn-off door flies with both. */
  let before: CarState | undefined;
  let tear: PanelHit | undefined;

  /**
   * REQ-104: who feels in full what happens to the vehicle. A player alone always does, as the empty
   * vehicle is theirs too; of two players only the one who sits in it.
   */
  const felt = () =>
    options.players.length > 1 && play.mode.ground !== "car" ? emptyOf(game.who) : game.who;

  function knockPost(contact: Pick<CrashContact, "point" | "normal" | "impactSpeed">) {
    const hit = posts.knockByCar(contact, travelOf(before ?? play.car));
    if (!hit) return;
    police.hit(hit.kind, hit.id);
    harm(hit.kind, contact.point);
  }

  /** REQ-088: tells the people in the street what the player has broken. */
  function harm(kind: Broken["kind"], [x, z]: readonly [number, number]) {
    // Nobody blames the player for a car that rolls on without them.
    if (play.mode.ground !== "car") return;
    game.npcs.now?.harm({ who: game.who, kind, x, z, by: "vehicle" });
  }

  /** The rule for the vehicle of the player: breaks an obstacle or lets it hold (stepCarSession). */
  const breaks = ((...hit) => {
    const done = options.breaking.breaks(...hit);
    if (done) harm(done.kind, done.point);
    return done;
  }) satisfies Breaks;

  /** Doors and glass that come off; the model of the vehicle asks for them. */
  const separation: NonNullable<Parameters<VehicleModel["showDamage"]>[2]> = {
    detach: (name, hinge) => {
      options.panelDebris.detach(name, hinge, play.car, tear);
      game.audio.impact("debris", tear?.impactSpeed ?? Math.abs(play.car.speed));
    },
    shatter: (_name, pane) => {
      options.panelDebris.shatter(pane, play.car);
      game.audio.impact("glass", tear?.impactSpeed ?? Math.abs(play.car.speed));
    },
  };

  const handlers: EventHandlers = {
    crash({ crash }) {
      tear = { ...crash, car: before ?? play.car };
      game.audio.impact("crash", crash.impactSpeed);
      placeCar(0);
      // With car damage off a crash costs nothing and leaves no dent (REQ-052).
      if (crash.cost > 0) play.vehicle.dent(play.car, crash);
      play.vehicle.showDamage(play.session.damage, 0, separation);
      if (crash.kind === "post") knockPost(crash);
      if (crash.kind !== "building") return;
      // Parked cars are walls of the car grid, so the crash point tells which one it was.
      const parked = parkedCarAt(breakables.parkedCars(), crash.point);
      if (parked !== undefined) police.hit("parked", parked);
    },
    /** REQ-058: a post or a parked car under the tank leaves the car grid, so it is crushed once. */
    crush({ kind, x, z, speed, obstacle }) {
      const travel = travelOf(play.car);
      const impactSpeed = crushPush(kind, speed);
      const index = breakables.drop(obstacle);
      effects.bump(crashStrength(speed) / 2, felt());
      if (kind === "post") {
        const post = posts.at(x, z);
        if (!post) return;
        const point = [x - travel[0] * post.radius, z - travel[1] * post.radius] as const;
        knockPost({ point, normal: [-travel[0], -travel[1]], impactSpeed });
        return;
      }
      effects.dust({ x, y: world.heightAt(x, z), z }, 14);
      game.audio.impact("crash", impactSpeed);
      if (index === undefined) return;
      options.streetLife?.showShoved(breakables.shoved(), options.otherShapes());
      police.hit("parked", index);
      harm("parkedCar", [x, z]);
    },
    /** REQ-067: it came down on another car; its own share of the hit is a crash event. */
    roof({ roof: { kind, id }, point, speed }) {
      effects.bump(crashStrength(speed), felt());
      if (kind === "police") {
        police.land(id, speed);
        return;
      }
      const { spec } = play.vehicle;
      if (kind === "parked") {
        options.breaking.press(id, point, speed, spec.mass);
        harm("parkedCar", point);
      } else game.npcs.now?.landOn(id, point, speed, spec, game.who);
      police.hit(kind, id);
    },
    land(event) {
      const { spec } = play.vehicle;
      game.audio.wheelThump(options.stunts?.land(play.car, spec, event.speed, felt()) ?? 0);
      options.jumpNotice.land(event);
    },
    explode() {
      const { car } = play;
      const { spec } = play.vehicle;
      explosions += 1;
      play.vehicle.burn();
      const at = { x: car.x, y: world.heightAt(car.x, car.z), z: car.z };
      effects.explode(at, world.heightAt, felt());
      if (play.mode.ground !== "car") return;
      // The blast ends the arrest scene; the player is thrown out as in any explosion.
      if (police.busy) police.custody?.breakOff();
      const free = (x: number, z: number) =>
        options.canStand(x, z) && distanceToCar({ x, z }, car, spec) > RADIUS;
      const { walker } = play;
      const spot = ejectSpot(car, free, spec) ?? (free(walker.x, walker.z) ? walker : options.home);
      game.placeWalker(spot, car.heading);
      const { x, z } = play.walker;
      play.orbit = { ...play.orbit, yaw: Math.atan2(car.x - x, car.z - z) + Math.PI / 6 };
      game.setMode(START_MODE);
    },
    respawn() {
      respawns += 1;
      play.vehicle.repair();
      options.phases.fill(0);
      effects.clear(game.who);
    },
  };

  function handle(event: CarEvent) {
    // The table has a line for each type; TypeScript does not see that the two belong together.
    (handlers[event.type] as (event: CarEvent) => void)(event);
    options.showKeys();
    options.page.dispatchEvent(new CustomEvent("car-event", { detail: event }));
  }

  /** A new session with what happened on the way to it. */
  function apply(step: ReturnType<typeof stepCarSession>) {
    const from = play.car;
    play.session = step.session;
    const { car } = play;
    // REQ-067: this is no event of the vehicle, but the crowd at the ramps waits for it.
    if (!from.flight && car.flight)
      options.page.dispatchEvent(new CustomEvent("take-off", { detail: { from, car } }));
    step.events.forEach(handle);
  }

  /** The car as it is now is the one before the next crash. */
  const mark = () => {
    before = play.car;
  };

  return {
    apply,
    mark,
    breaks,
    separation,
    get explosions() {
      return explosions;
    },
    get respawns() {
      return respawns;
    },
    /** The vehicle and a car of the traffic hit each other (REQ-026, REQ-039). */
    hitTraffic(crash: WindowEventMap["traffic-crash"]["detail"]) {
      // A strong hit shakes the camera, briefly and a little.
      effects.bump(crashStrength(crash.impactSpeed), felt());
      if (crash.id !== undefined) police.hit("traffic", crash.id);
      mark();
      const { carDamage } = game.gameOptions.current;
      apply(reportCarCrash(play.session, crash, carDamage, play.vehicle.spec));
    },
  };
}
export type CarEvents = ReturnType<typeof createCarEvents>;
