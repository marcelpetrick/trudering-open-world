// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096: what the game knows of the balloons from its start: which one is chosen, when one may leave
 * the airplane, and the late part (open.ts), which loads at the first take-off. An error stays here
 * (REQ-080): the game then goes on with new balloons, or without them.
 */
import type { Game } from "../game/features";
import type { Moment } from "../game/frame";
import { createLater } from "../guard/later";
import { messageOf } from "../guard/parts";
import { showsPlane } from "../plane/camera";
import { say } from "../text/language";
import type { Load } from "./flight";
import { createReload, DROP_STEPS } from "./reload";

/** What a key or a touch button does. It works only where `allowed` is true. */
export interface ThrowAction {
  allowed(): boolean;
  /** One press; a key that stays down is no new one. */
  press(): void;
}

/** So long the note names the balloon that was chosen (ms). */
const NOTE_MS = 1500;

export function installThrows(game: Game) {
  // The balloons would change the pictures of the scenes of the tests.
  if (game.scenes) return;
  const { play } = game;
  const dropping = createReload(DROP_STEPS);
  let load: Load = "water";

  const part = game.guard.part("balloons", {
    off: () => {
      life.close();
    },
    restart: () => {
      life = open();
    },
  });

  /** The late part with its slots of the frame, until an error ends it. */
  function open() {
    let closed = false;
    const later = createLater({
      async load() {
        const { openThrows } = await import("./open");
        const made = await openThrows(game);
        if (closed) made.remove();
        return made;
      },
      failed(error, asked) {
        game.guard.missing(`The balloons do not load: ${messageOf(error)}`);
        if (asked) game.notes.show("load", say().load.missing);
      },
    });
    let needed = false;
    function step({ steps }: Moment) {
      const before = needed;
      needed = play.flight !== undefined;
      if (needed && !before) void later.ahead();
      for (let i = 0; i < steps; i++) dropping.step();
      later.now?.step(steps);
    }
    function draw({ seconds, rest }: Moment) {
      const { flight } = play;
      const hangs = flight && showsPlane(flight.view) && dropping.share === 1;
      later.now?.draw(seconds, rest, hangs ? { ...flight.pose, load } : undefined);
    }
    const slots = [
      game.frame.give("step", "throws", { guard: part, run: step }),
      game.frame.give("picture", "throws", { guard: part, run: draw }),
    ];
    return {
      later,
      close() {
        closed = true;
        for (const empty of slots) empty();
        later.now?.remove();
      },
    };
  }
  let life = open();

  const flies = () => part.on && !game.held() && play.flight !== undefined;
  const actions = {
    drop: {
      allowed: flies,
      press() {
        if (!flies()) return;
        life.later.use((throws) => {
          part.run(() => {
            // It may have loaded for a while, so everything is asked again.
            if (!play.flight || !flies() || !dropping.press()) return;
            throws.drop(play.flight.plane, load);
            game.audio.burst("drop", 1);
          }, undefined);
        });
      },
    },
    load: {
      allowed: flies,
      press() {
        if (!flies()) return;
        load = load === "water" ? "paint" : "water";
        const { nowWater, nowPaint } = say().load;
        game.notes.show("load", load === "water" ? nowWater : nowPaint, NOTE_MS);
      },
    },
  } satisfies Record<string, ThrowAction>;

  const NONE = { balls: 0, marks: 0, bursts: 0, hit: 0, last: undefined };
  game.view.add({
    get throws() {
      const throws = part.on ? life.later.now : undefined;
      return { ...(throws?.state ?? NONE), ready: throws !== undefined, load, actions };
    },
  });
}
