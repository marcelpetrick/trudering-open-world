// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: the garage in the game. The house stands there from the start of this part on. The tank is
 * built in small steps once a player comes near, waits unseen behind the door, and rolls out when
 * somebody has pressed E. From then on it is a vehicle of the street like any other
 * (src/game/takeCar.ts). An error stays here (REQ-080): the garage starts again, closed.
 */
import { throwLevel } from "../../audio/throwSound";
import { buildTank } from "../../car/tankModel";
import type { VehicleModel } from "../../car/vehicleModel";
import { boxContact, type Box } from "../../cars/collision";
import type { Game } from "../../game/features";
import { STEP } from "../../game/walker";
import { nearestPlayer, soloPlayer } from "../../players/player";
import type { Steps } from "../../guard/steps";
import { markMovers } from "../../shadows";
import { takeAway } from "../../takeAway";
import { say } from "../../text/language";
import { createGarageModel } from "./model";
import { createRollout } from "./rollout";
import {
  doorBox,
  doorGap,
  DOOR_REACH,
  GARAGE,
  tankBox,
  tankPose,
  TANK_OUT,
  wallBoxes,
  wayOut,
} from "./site";

/** The tank is built when the player is this near (m). */
const BUILD_FROM = 150;
/** Its solid box follows it in pieces of this length (m). */
const FOLLOWS = 0.1;
/** So near (m) to the door the page says that the tank waits. */
const TELLS = 20;
/** Its olive paint: so nobody takes it for the tank of the menu. */
export const OLIVE = 0x5b6a41;

type GarageState = NonNullable<NonNullable<Window["__game"]>["garage"]>;
/** What the tests read without the garage. */
const NOTHING: GarageState = {
  ...{ ready: false, phase: "shut", lift: 0, along: 0, waits: false, built: false },
};

export function openGarage(game: Game) {
  const { tankGarage: host } = game;
  const groundAt = (x: number, z: number) => game.groundAt(x, z);
  let state: () => GarageState = () => NOTHING;
  let close: () => void = () => undefined;
  /** The tank has left: a new start of this part has none for a second time. */
  let gone = false;
  const part = game.guard.part("tank garage", {
    off: () => {
      close();
    },
    restart: open,
  });

  function open() {
    const house = createGarageModel(groundAt);
    const leave = game.join(house.group);
    const walls = wallBoxes().map(host.stand);
    const rollout = createRollout(gone ? "out" : "shut");
    let door = gone ? undefined : host.stand(doorBox());
    house.lift(rollout.lift);

    let building: Steps<VehicleModel> | undefined;
    let model: VehicleModel | undefined;
    let leaveTank: () => void = () => undefined;
    /** The tank is in the picture. */
    let built = false;
    let body: { readonly along: number; readonly clear: () => void } | undefined;
    let closed = false;

    /** One small step for each picture, so nothing stops the game. */
    function build() {
      building ??= buildTank();
      const step = building.next();
      if (!step.done) return;
      const made = step.value;
      made.dispose = () => {
        takeAway(made.root);
      };
      model = made;
      made.paint(OLIVE);
      markMovers(made.root);
      made.root.visible = false;
      place(made, 0);
      const ready = () => {
        if (closed) return;
        leaveTank = game.join(made.root);
        built = true;
      };
      void game.compile(made.root).then(ready, ready);
    }

    function place(tankModel: VehicleModel, seconds: number) {
      const { along, speed } = rollout;
      tankModel.place({ ...tankPose(along), speed, steerAngle: 0 }, groundAt, seconds);
    }

    /** The bodies of now, looked up once for all steps of a picture. */
    function whoIsThere(): (along: number) => boolean {
      let bodies: readonly Box[] | undefined;
      return (along) => {
        // The figure of a player who drives or flies stays where they got in. `walker` is that of the
        // first one; the others are bodies only while they walk (src/game/others.ts).
        const afoot = ["walk", "pogo"].includes(soloPlayer(game).seat());
        bodies ??= game.bodiesNow({ without: afoot ? [] : ["walker"] });
        const way = wayOut(along);
        return bodies.some((one) => boxContact(way, one) !== undefined);
      };
    }

    /** The tank is solid where it is. */
    function follow() {
      if (body && rollout.along - body.along < FOLLOWS) return;
      body?.clear();
      body = { along: rollout.along, clear: host.stand(tankBox(rollout.along)) };
    }

    function handOver(tankModel: VehicleModel) {
      body?.clear();
      body = undefined;
      leaveTank();
      leaveTank = () => undefined;
      model = undefined;
      gone = true;
      host.arrive(tankModel, tankPose(TANK_OUT));
    }

    function step(steps: number) {
      const { phase } = rollout;
      if (phase === "out") return;
      const { x, z } = nearestPlayer(game.players, GARAGE).place();
      const near = Math.hypot(x - GARAGE.x, z - GARAGE.z) < BUILD_FROM;
      if (!model && (near || phase === "opening")) build();
      if (phase === "shut") return;
      const now = { ready: built, blocked: whoIsThere() };
      for (let done = 0; done < steps; done++) {
        rollout.step(now);
        // Before the next step looks who is in the way: the open door is not.
        if (rollout.lift < 1) continue;
        door?.();
        door = undefined;
      }
      house.lift(rollout.lift);
      if (!model || !built) return;
      model.root.visible = true;
      place(model, steps * STEP);
      if (rollout.phase === "out") handOver(model);
      else follow();
    }

    /** The player of the one-player game while they walk and are free. */
    const own = () => {
      const player = soloPlayer(game);
      return player.seat() === "walk" && !player.held() ? player.play.walker : undefined;
    };
    const offers = (from: { x: number; z: number } | undefined) =>
      from !== undefined && rollout.phase === "shut" && doorGap(from) <= DOOR_REACH;

    host.desk = {
      offers: (from = own()) => offers(from),
      press: (from = own()) =>
        part.run(() => {
          if (!offers(from)) return false;
          const ear = game.ear(GARAGE);
          game.audio.burst("shutter", throwLevel(Math.hypot(GARAGE.x - ear.x, GARAGE.z - ear.z)));
          return rollout.press();
        }, false),
      hint(touch, errand = false) {
        const at = own();
        if (!at) return "";
        const texts = say().garage;
        if (offers(at)) return errand && !touch ? "" : texts.open[touch ? "touch" : "keys"];
        return rollout.waits && doorGap(at) <= TELLS ? texts.waits : "";
      },
    };
    host.lamp = house.lamp;
    const empty = game.frame.give("step", "garage", {
      guard: part,
      run: ({ steps }) => {
        step(steps);
      },
    });
    state = () => ({
      ...{ ready: true, phase: rollout.phase, lift: rollout.lift, along: rollout.along },
      ...{ waits: rollout.waits, built },
    });
    close = () => {
      closed = true;
      state = () => NOTHING;
      host.desk = host.lamp = undefined;
      empty();
      for (const clear of [...walls, door, body?.clear]) clear?.();
      leave();
      house.free();
      leaveTank();
      model?.dispose?.();
    };
  }

  part.run(open, undefined);
  game.view.add({
    get garage() {
      return state();
    },
  });
}
