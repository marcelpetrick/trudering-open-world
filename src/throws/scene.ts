// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: what the game knows of the balloons from its start: which one is chosen, when one
 * may leave the airplane or the tank, and the late part (open.ts), which loads at the first take-off or
 * when a player first sits in a tank. An error stays here (REQ-080): the game then goes on with new
 * balloons, or without them. REQ-104: each player fires with their own key; only the first one flies.
 */
import type { VehicleModel } from "../car/vehicleModel";
import { travelOf } from "../cars/collision";
import type { Game } from "../game/features";
import type { ButtonText } from "../game/actionTable";
import type { Moment } from "../game/frame";
import { createLater } from "../guard/later";
import { messageOf } from "../guard/parts";
import { showsPlane } from "../plane/camera";
import { soloPlayer, type Player } from "../players/player";
import { say } from "../text/language";
import type { Load } from "./flight";
import type { Throws } from "./open";
import { createReload, DROP_STEPS, type Reload } from "./reload";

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

const inTank = (player: Player) =>
  player.seat() === "tank" && player.play.session.wreck === undefined;

export function installThrows(game: Game) {
  // The balloons would change the pictures of the scenes of the tests.
  if (game.scenes) return;
  /** Who flies the airplane. */
  const pilot = soloPlayer(game);
  const { play } = pilot;
  const dropping = createReload(DROP_STEPS);
  /** The guns that load, by their tank; every other gun is ready. They load without a driver too. */
  const guns = new Map<VehicleModel, Reload>();
  const shareOf = (tank: VehicleModel) => guns.get(tank)?.share ?? 1;
  function loadGuns() {
    for (const [tank, gun] of guns) {
      if (!gun.step()) continue;
      guns.delete(tank);
      const drives = (player: Player) => player.play.vehicle === tank && inTank(player);
      if (game.players.some(drives)) game.audio.burst("loaded", 1);
    }
  }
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
    /** What each player has asked for last while the part was still loading. */
    const wishes = new Map<Player, (throws: Throws) => void>();
    const later = createLater({
      async load() {
        const { openThrows } = await import("./open");
        const made = await openThrows(game);
        if (closed) made.remove();
        return made;
      },
      failed(error) {
        game.guard.missing(`The balloons do not load: ${messageOf(error)}`);
        for (const player of wishes.keys()) player.notes.show("load", () => say().load.missing);
        wishes.clear();
      },
    });
    let needed = false;
    function step({ steps }: Moment) {
      const before = needed;
      needed = play.flight !== undefined || game.players.some(inTank);
      if (needed && !before) void later.ahead();
      for (let i = 0; i < steps; i++) {
        dropping.step();
        loadGuns();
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
      /** Does it at once, or as soon as the part is here. */
      use(player: Player, wish: (throws: Throws) => void) {
        wishes.set(player, wish);
        later.use((throws) => {
          // An error has ended this life meanwhile, and the next one takes the presses.
          if (closed) return;
          const all = [...wishes.values()];
          wishes.clear();
          for (const one of all) one(throws);
        });
      },
      close() {
        closed = true;
        for (const empty of slots) empty();
        later.now?.remove();
        if (play.flight) play.flight.view.watched = [];
      },
    };
  }
  let life = open();

  const flies = () => part.on && !pilot.held() && play.flight !== undefined;
  const aims = (player: Player) => part.on && !player.held() && inTank(player);
  const fireOf = (player: Player) => ({
    allowed: () => aims(player),
    press() {
      // A press while the gun loads is lost, also when the late part still loads.
      if (!aims(player) || shareOf(player.play.vehicle) < 1) return;
      life.use(player, (throws) => {
        part.run(() => {
          const { vehicle, car } = player.play;
          if (!aims(player) || !vehicle.muzzle) return;
          const gun = createReload();
          gun.press();
          guns.set(vehicle, gun);
          const [x, z] = travelOf(car);
          const speed = Math.abs(car.speed);
          // The ball leaves the gun where it is drawn, so before the gun jumps back.
          throws.fire(player, vehicle.muzzle(), x * speed, z * speed);
          vehicle.kick?.();
          game.audio.burst("shot", 1);
        }, undefined);
      });
    },
  });
  const actions = {
    drop: {
      allowed: flies,
      press() {
        if (!flies()) return;
        life.use(pilot, (throws) => {
          part.run(() => {
            // It may have loaded for a while, so everything is asked again.
            if (!play.flight || !flies() || !dropping.press()) return;
            throws.drop(pilot, play.flight.plane, load);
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
        pilot.notes.show("load", () => say().load[now], NOTE_MS);
      },
      text: () => (load === "paint" ? { name: "load.paint", label: "load.nowPaint" } : undefined),
    },
    fire: fireOf(pilot),
  } satisfies Record<string, ThrowAction>;
  for (const id of ["drop", "load"] as const) pilot.actions.give(id, actions[id]);

  game.onPlayer((player) => {
    player.actions.give("fire", player === pilot ? actions.fire : fireOf(player));
    player.gauges.add("reload", () => {
      if (!aims(player)) return undefined;
      const share = shareOf(player.play.vehicle);
      return { share, state: share < 1 ? "busy" : "ready" };
    });
  });

  const NONE = { balls: 0, marks: 0, bursts: 0, hit: 0, last: undefined };
  game.view.add({
    get throws() {
      const throws = part.on ? life.later.now : undefined;
      const ready = throws !== undefined;
      return { ...(throws?.state ?? NONE), ready, load, reload: shareOf(play.vehicle), actions };
    },
  });
}
