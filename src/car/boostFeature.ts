// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-085: the boost in the game: its key and touch button, the charge, and the bar beside the dial.
 * The rules are in boost.ts. The driving (src/game/driving.ts) asks for it in each step at the wheel;
 * in every other view the charge comes back here. There is one charge, whichever vehicle has it.
 */
import { rowOf, type ButtonText } from "../game/actionTable";
import type { Feature } from "../game/features";
import { soloPlayer } from "../players/player";
import { boostReading, canBoost, FULL_BOOST, stepBoost } from "./boost";

/** What the button says instead of its name: a flat bar on a phone has no room for a word. */
const WORDS: Readonly<Record<ReturnType<typeof boostReading>["state"], ButtonText | undefined>> = {
  ready: undefined,
  active: { name: "boost.active", label: "boost.name" },
  empty: { name: "boost.empty", label: "boost.name" },
};

export const boost: Feature = (game) => {
  if (game.scenes) return;
  const player = soloPlayer(game);
  const { play, actions } = player;
  const { seats } = rowOf("boost");
  let state = FULL_BOOST;
  const whole = () => play.session.wreck === undefined;
  const held = () => actions.held("boost");

  const part = game.guard.part("boost", {
    off: () => {
      close();
    },
    restart: () => {
      close = open();
    },
  });

  function open() {
    let finger = false;
    const undo = [
      actions.give("boost", {
        allowed: whole,
        press(button) {
          finger = button !== undefined;
        },
        release() {
          finger = false;
        },
        text: () => WORDS[boostReading(state).state],
      }),
      game.frame.give("step", "boost", {
        guard: part,
        run({ steps, view }) {
          if (view === "car") return;
          for (let i = 0; i < steps; i++) state = stepBoost(state, false, false);
        },
      }),
    ];
    play.boost = {
      get gas() {
        return finger && held();
      },
      step: (car, input) =>
        part.run(() => {
          state = stepBoost(state, held(), canBoost(car, input, whole()));
          return state.active ? { ...input, boost: true } : input;
        }, input),
    };
    return () => {
      for (const take of undo) take();
      play.boost = undefined;
    };
  }
  let close = open();

  // The dial hides in the arrest scene, and nothing may stand in its place (REQ-061).
  const shows = () => part.on && seats.includes(player.seat()) && whole() && !player.held();
  player.gauges.add("boost", () => (shows() ? boostReading(state) : undefined));
};
