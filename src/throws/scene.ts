// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: what the game knows of the balloons from its start: which one is chosen, when one
 * may leave the airplane or the tank, and the late part (open.ts), which loads at the first take-off or
 * when the player first sits in the tank. An error stays here
 * (REQ-080): the game then goes on with new balloons, or without them.
 */
import { travelOf } from "../cars/collision";
import type { Game } from "../game/features";
import type { ButtonText } from "../game/actionTable";
import type { Moment } from "../game/frame";
import { createLater } from "../guard/later";
import { messageOf } from "../guard/parts";
import { showsPlane } from "../plane/camera";
import { soloPlayer } from "../players/player";
import { say } from "../text/language";
import type { Load } from "./flight";
import { createReload, DROP_STEPS } from "./reload";

/** What a key or a touch button does. It works only where `allowed` is true. */
export interface ThrowAction {
  allowed(): boolean;
  /** One press; a key that stays down is no new one. */
  press(): void;
  /** What stands on the touch button; undefined for the text of the table. */
  text?(): ButtonText | undefined;
}

/** So long the note names the balloon that was chosen (ms). */
const NOTE_MS = 1500;

export function installThrows(game: Game) {
  // The balloons would change the pictures of the scenes of the tests.
  if (game.scenes) return;
  const player = soloPlayer(game);
  const { play } = player;
  const dropping = createReload(DROP_STEPS);
  /** The gun of the tank. It goes on loading while the player is outside. */
  const shots = createReload();
  const inTank = () => player.seat() === "tank" && play.session.wreck === undefined;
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
        if (asked) player.notes.show("load", () => say().load.missing);
      },
    });
    let needed = false;
    function step({ steps }: Moment) {
      const before = needed;
      const armed = inTank();
      needed = armed || play.flight !== undefined;
      if (needed && !before) void later.ahead();
      for (let i = 0; i < steps; i++) {
        dropping.step();
        if (shots.step() && armed) game.audio.burst("loaded", 1);
      }
      later.now?.step(steps);
      // A player who wants less motion looks ahead all the time.
      if (play.flight) play.flight.view.watched = game.calm() ? [] : (later.now?.watched ?? []);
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
        if (play.flight) play.flight.view.watched = [];
      },
    };
  }
  let life = open();

  const flies = () => part.on && !player.held() && play.flight !== undefined;
  const aims = () => part.on && !player.held() && inTank();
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
        const now = load === "water" ? "nowWater" : "nowPaint";
        player.notes.show("load", () => say().load[now], NOTE_MS);
      },
      text: () => (load === "paint" ? { name: "load.paint", label: "load.nowPaint" } : undefined),
    },
    fire: {
      allowed: aims,
      press() {
        // A press while the gun loads is lost, also when the late part still loads.
        if (!aims() || shots.share < 1) return;
        life.later.use((throws) => {
          part.run(() => {
            const { vehicle, car } = play;
            if (!aims() || !vehicle.muzzle || !shots.press()) return;
            const [x, z] = travelOf(car);
            const speed = Math.abs(car.speed);
            // The ball leaves the gun where it is drawn, so before the gun jumps back.
            throws.fire(vehicle.muzzle(), x * speed, z * speed);
            vehicle.kick?.();
            game.audio.burst("shot", 1);
          }, undefined);
        });
      },
    },
  } satisfies Record<string, ThrowAction>;
  for (const id of ["drop", "load", "fire"] as const) player.actions.give(id, actions[id]);

  player.gauges.add("reload", () => {
    if (!aims()) return undefined;
    const { share } = shots;
    return { share, state: share < 1 ? "busy" : "ready" };
  });

  const NONE = { balls: 0, marks: 0, bursts: 0, hit: 0, last: undefined };
  game.view.add({
    get throws() {
      const throws = part.on ? life.later.now : undefined;
      const ready = throws !== undefined;
      return { ...(throws?.state ?? NONE), ready, load, reload: shots.share, actions };
    },
  });
}
