// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-085: the boost in the game: its key and touch button, the charge, and the bar beside the dial.
 * The rules are in boost.ts. The driving (src/game/driving.ts) asks for it in each step at the wheel;
 * in every other view the charge comes back here. Each player has one charge, whichever vehicle they
 * drive. REQ-104: where the rule `boostInVehicle` says so, each vehicle has its own instead.
 */
import { rowOf, type ButtonText } from "../game/actionTable";
import type { Feature } from "../game/features";
import type { PlayerMoment } from "../game/frame";
import type { Player } from "../players/player";
import { boostReading, canBoost, FULL_BOOST, restBoost, stepBoost, type BoostState } from "./boost";
import type { VehicleModel } from "./vehicleModel";

/** What the button says instead of its name: a flat bar on a phone has no room for a word. */
const WORDS: Readonly<Record<ReturnType<typeof boostReading>["state"], ButtonText | undefined>> = {
  ready: undefined,
  active: { name: "boost.active", label: "boost.name" },
  empty: { name: "boost.empty", label: "boost.name" },
};

/** The boost of one player. */
interface Person {
  /** Gives them the key and the pedal, or takes them away. */
  open(): void;
  close(): void;
  /** Some steps of the game in this view. */
  rest(now: Pick<PlayerMoment, "steps" | "view">): void;
}

export const boost: Feature = (game) => {
  if (game.scenes) return;
  const { seats } = rowOf("boost");
  /** The charge of each vehicle, and the step in which somebody drove it last. */
  const driven = new WeakMap<VehicleModel, { readonly state: BoostState; readonly at: number }>();
  const people = new Map<Player, Person>();

  /** The charge of now. A vehicle that nobody has driven is full, and a left one charges on. */
  function chargeOf(vehicle: VehicleModel): BoostState {
    const last = driven.get(vehicle);
    return last ? restBoost(last.state, game.frame.now.ticks - last.at - 1) : FULL_BOOST;
  }

  const part = game.guard.part("boost", {
    off() {
      takeSlot();
      for (const person of people.values()) person.close();
    },
    restart() {
      takeSlot = giveSlot();
      for (const person of people.values()) person.open();
    },
  });
  const giveSlot = () =>
    game.frame.give("step", "boost", {
      guard: part,
      run: (now, player) => people.get(player)?.rest(now),
    });

  function createPerson(player: Player): Person {
    const { play, actions, gauges } = player;
    /** Their own charge. */
    let own = FULL_BOOST;
    let finger = false;
    let takeKey: () => void = () => undefined;
    const whole = () => play.session.wreck === undefined;
    const holds = () => actions.held("boost");
    const charge = () => (game.rules.boostInVehicle ? chargeOf(play.vehicle) : own);
    function keep(state: BoostState) {
      if (game.rules.boostInVehicle) driven.set(play.vehicle, { state, at: game.frame.now.ticks });
      else own = state;
    }
    // The dial hides in the arrest scene, and nothing may stand in its place (REQ-061).
    const shows = () => part.on && seats.includes(player.seat()) && whole() && !player.held();
    gauges.add("boost", () => (shows() ? boostReading(charge()) : undefined));

    return {
      open() {
        finger = false;
        takeKey = actions.give("boost", {
          allowed: whole,
          press(button) {
            finger = button !== undefined;
          },
          release() {
            finger = false;
          },
          text: () => WORDS[boostReading(charge()).state],
        });
        play.boost = {
          get reading() {
            return boostReading(charge());
          },
          get gas() {
            return finger && holds();
          },
          step: (car, input) =>
            part.run(() => {
              const state = stepBoost(charge(), holds(), canBoost(car, input, whole()));
              keep(state);
              return state.active ? { ...input, boost: true } : input;
            }, input),
        };
      },
      close() {
        takeKey();
        play.boost = undefined;
      },
      rest({ steps, view }) {
        // At the wheel each step of the car does it.
        if (view !== "car") own = restBoost(own, steps);
      },
    };
  }

  let takeSlot = giveSlot();
  game.onPlayer((player) => {
    const person = createPerson(player);
    people.set(player, person);
    if (part.on) person.open();
  });
};
