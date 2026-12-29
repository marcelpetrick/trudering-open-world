// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-090: people ride in the school bus. This part waits in the game for the first bus and then
 * loads the guests (open.ts). An error in them stays here (REQ-080): the bus and the stops are empty
 * then, and the guests come back, or the bus drives on without them.
 */
import type { Feature } from "../game/features";
import type { Moment } from "../game/frame";
import { createLater } from "../guard/later";
import { messageOf } from "../guard/parts";
import type { People } from "../npc/scene";

/** Far above the numbers of the people in the streets. */
const FIRST_ID = 1_000_000;

export const busRiders: Feature = (game) => {
  if (game.scenes) return;
  const { roads } = game.world;
  if (!roads || !game.lanes || !game.people()) return;
  const { surfaceAt } = roads;
  let id = FIRST_ID;
  let layer: People | undefined;

  const part = game.guard.part("bus riders", {
    off: () => {
      life.close();
    },
    restart: () => {
      life = open();
    },
  });

  function open() {
    let closed = false;
    let hadBus = false;
    const later = createLater({
      async load() {
        const { openRiders } = await import("./open");
        return openRiders(game, { surfaceAt, newId: () => id++ });
      },
      failed(error) {
        game.guard.missing(`The passengers of the bus do not load: ${messageOf(error)}`);
      },
    });
    let hung: People | undefined;
    const leave = game.frame.give("step", "riders", {
      guard: part,
      run(moment: Moment) {
        const hasBus = game.players.some(({ play }) => play.vehicle.spec.id === "bus");
        // After a load that failed the next bus asks again.
        if (hasBus && !hadBus && !later.now) {
          game.late.add("the passengers of the bus", () => (closed ? undefined : later.ahead()));
        }
        hadBus = hasBus;
        const riders = later.now;
        if (!riders) return;
        if (layer && layer !== hung) riders.hang((hung = layer));
        riders.step(moment);
      },
    });
    return {
      later,
      close() {
        closed = true;
        leave();
        later.now?.close();
      },
    };
  }
  let life = open();

  game.onPeople((next) => {
    layer = next;
  });
  game.view.add({
    get riders() {
      const riders = part.on ? life.later.now : undefined;
      return riders?.state ?? { ready: false };
    },
  });
};
