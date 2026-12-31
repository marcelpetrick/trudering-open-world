// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-071: the called car in the game: a short tap of S or the button calls it, it drives up by itself
 * (driving.ts gives it the steps of the vehicle), and the player reads why it does not come. The way
 * that it takes is in call.ts, which loads late: a call before that waits for it (REQ-073). After an
 * error (REQ-080) the car stands and there is no call any more.
 */
import { OWN_CAR } from "../audio/bridge";
import type { HonkingCar } from "../audio/horn";
import { newCarSession } from "../car/session";
import type { createGuard } from "../guard";
import type { RoadGraph } from "../npc";
import type { PoliceCase } from "../police/scene";
import { say } from "../text/language";
import type { Notes } from "../ui/notes";
import type { Actions } from "./actions";
import type { BodiesNow } from "./bodies";
import type { Arrival } from "./call";
import { CALL, callProblem } from "./callRules";
import type { CalledCar } from "./driving";
import { distanceToCar, ENTER_DISTANCE } from "./mode";
import type { LateParking, Places } from "./lateParking";
import type { Play } from "./play";

/** What the call needs of the game. */
export interface CallGame {
  readonly guard: Pick<ReturnType<typeof createGuard>, "part">;
  readonly play: Play;
  readonly actions: Pick<Actions, "give">;
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly area: { readonly contains: (x: number, z: number) => boolean };
  };
  readonly bodiesNow: BodiesNow;
  readonly sight: { readonly canSee: (x: number, z: number) => boolean };
}

export interface CallOptions {
  /** The lanes of the streets; without them there is no call. */
  readonly graph: RoadGraph | undefined;
  readonly parking: LateParking;
  readonly police: Pick<PoliceCase, "holds" | "impounded" | "tookVehicle">;
  /** The player is in a house. */
  readonly house: () => boolean;
  readonly honk: (from: HonkingCar) => void;
  readonly notes: Pick<Notes, "show">;
  /** Draws the vehicle where it is. */
  readonly place: (seconds: number) => void;
}

export interface CarCall extends CalledCar {
  /** It is on its way. */
  readonly coming: boolean;
  /** REQ-100: another vehicle was chosen in place of one in the pound: it comes to the player. */
  bring(): void;
}

export function createCarCall(game: CallGame, options: CallOptions): CarCall {
  const { play, world, bodiesNow, sight } = game;
  const { graph, police, notes, parking } = options;
  if (!graph) {
    const nothing = () => undefined;
    return { cancel: nothing, drives: () => false, step: nothing, bring: nothing, coming: false };
  }

  const part = game.guard.part("car call", {
    off() {
      takeAway();
      stop();
    },
  });
  /** The code has loaded: the search, and the drive with and without its guard. */
  type Late = ReturnType<typeof open>;
  let late: Late | undefined;
  /** A call of the player that waits for the code; a later one is another wish. */
  let wish: object | undefined;

  function open(places: Places) {
    const caller = places.createCarCaller({
      ...{ parking: places, spec: () => play.vehicle.spec, contains: world.area.contains },
      seen: (x, z) => sight.canSee(x, z),
      bodies: () => bodiesNow({ without: ["vehicle"] }),
    });
    const guarded = part.wrap(caller, {
      call: () => undefined,
      search: () => undefined,
      step: () => undefined,
    });
    return { places, caller, guarded };
  }
  function ready() {
    const { now } = parking;
    if (now) late ??= part.run(() => open(now), undefined);
    return late;
  }
  // Ahead of the first call: it puts the lanes in order.
  void parking.load().then(ready);
  const coming = () => wish !== undefined || late?.caller.coming === true;
  const distance = () => distanceToCar(play.walker, play.car, play.vehicle.spec);

  /** Puts the car where its drive has it; the damage comes along. */
  function move({ places }: Late, { pose, speed, arrived }: Arrival) {
    const moved = newCarSession(pose);
    play.session = { ...moved, car: { ...moved.car, speed }, damage: play.session.damage };
    play.vehicle.ride?.(play.car, world.heightAt);
    if (!arrived) return;
    const { x, z } = play.car;
    options.honk({ id: OWN_CAR, variant: 0, pattern: "normal", seconds: 0.5, x, z });
    if (places.tell(play.walker, play.car) || distance() <= ENTER_DISTANCE) return;
    notes.show("call", () => say().call.asNear);
  }

  /** What the search for a place found; undefined while it goes on in the next picture. */
  function answer(now: Late, found: Arrival | undefined) {
    if (!found) return;
    // It leaves its old place at once.
    move(now, found);
    options.place(0);
    play.chase = undefined;
  }

  /** The car that was on its way stays where it is. */
  function stop() {
    wish = undefined;
    if (!late?.caller.coming) return;
    const { searching } = late.caller;
    late.caller.cancel();
    if (searching) return;
    play.session = { ...play.session, car: { ...play.car, speed: 0 } };
  }

  /** A call that came before the code: it counts as soon as that is here, if nothing has ended it. */
  async function wait() {
    const mine = (wish = {});
    const there = await parking.load();
    if (wish !== mine) return;
    wish = undefined;
    if (!there) notes.show("call", () => say().call.notLoaded);
    else if (ready()) press();
  }

  function press() {
    // The impounded one can be an older one than that of now (REQ-098).
    const problem =
      police.impounded && police.tookVehicle
        ? "impounded"
        : callProblem({
            police: police.holds,
            indoors: options.house(),
            // No vehicle tows yet.
            towing: false,
            airborne: play.flight !== undefined || play.chute !== undefined,
            wreck: play.session.wreck !== undefined,
            coming: coming(),
            distance: distance(),
          });
    const now = ready();
    if (problem) notes.show("call", () => say().call[problem]);
    else if (now) answer(now, now.guarded.call(play.walker, play.car));
    else void wait();
  }
  const takeAway = game.actions.give("call", {
    press,
    // Nearer than that S only walks, and in a picnic it ends the picnic.
    tap: () => play.picnic.phase === "idle" && !police.holds && distance() > ENTER_DISTANCE,
    button: () => play.session.wreck === undefined && distance() > CALL.near,
  });

  return {
    /** The new vehicle after the pound. Who rode a borrowed bicycle sits in it already (REQ-101). */
    bring() {
      if (police.tookVehicle && play.mode.ground === "walk") press();
    },
    get coming() {
      return coming();
    },
    cancel: stop,
    drives() {
      // Until a place is found, the car stays in its own steps. One part of the search per picture.
      if (late?.caller.searching) answer(late, late.guarded.search());
      return late !== undefined && late.caller.coming && !late.caller.searching;
    },
    step() {
      const next = late?.guarded.step(play.walker);
      if (late && next) move(late, next);
    },
  };
}
