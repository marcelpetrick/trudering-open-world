// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: a red line runs 5 m before the edge of the map, and whoever crosses it is thrown back by
 * about 100 m. This part loads after the start (open.ts). Without it, and after an error, the
 * invisible wall stops the player as before.
 */
import type { Feature } from "../game/features";

export const edgeOfMap: Feature = (game) => {
  if (game.scenes) return;
  let life:
    | { readonly state: ReturnType<typeof import("./open").openEdge>["state"]; close(): void }
    | undefined;
  game.view.add({
    get edge() {
      return life?.state ?? {};
    },
  });
  game.late.add("the edge of the map", async () => {
    const { openEdge } = await import("./open");
    const start = () => {
      // A browser that a test drives begins with the first line, so each run is the same.
      const first = navigator.webdriver ? 0 : Math.floor(Math.random() * 100);
      const edge = openEdge(game, part, first);
      const empty = game.frame.give("step", "border", {
        guard: part,
        run: (now, player) => {
          edge.step(now, player);
        },
      });
      life = {
        get state() {
          return edge.state;
        },
        close() {
          empty();
          edge.close();
        },
      };
    };
    const part = game.guard.part("edge of the map", {
      off() {
        life?.close();
        life = undefined;
      },
      restart: start,
    });
    part.run(start, undefined);
  });
};
