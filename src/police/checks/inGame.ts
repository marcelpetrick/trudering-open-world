// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The speed checks in the game (REQ-022, REQ-094): the rules of checks.ts, the picture of
 * cameraModel.ts, the ticket and the flash. The police step them before the chase (scene.ts), and the
 * parked patrol car is one of their cars. An error stays here (REQ-080): the checks go, and new ones
 * come with the same places.
 */
import type { Game } from "../../game/features";
import { STEP } from "../../game/walker";
import type { RoadGraph } from "../../npc";
import { soloPlayer } from "../../players/player";
import { createRng } from "../../rng";
import { markMovers } from "../../shadows";
import { say } from "../../text/language";
import type { Spot } from "../footpath";
import { createCheckModel } from "./cameraModel";
import { createChecks, type Checks } from "./checks";

/** `seed` chooses the places; `start` is where the player's car stood at first. */
export function bringChecks(game: Game, graph: RoadGraph, seed: number, start: Spot): void {
  const { police, street } = game;
  const { notes } = soloPlayer(game);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let checks: Checks | undefined;
  /** What takes the checks of now out of the game. */
  let undo: readonly (() => void)[] = [];
  const part = game.guard.part("speed checks", {
    off() {
      checks = undefined;
      for (const step of undo) step();
      undo = [];
    },
    restart: add,
  });

  function add() {
    const rules = createChecks(
      {
        ...{ graph, grid: () => game.grid(), contains: game.world.area.contains },
        ...{ busStops: street.busStops, parked: street.parkedCars.map(([x, z]) => ({ x, z })) },
        ...{ free: police.free, heightAt: (x, z) => game.groundAt(x, z) },
      },
      createRng(seed),
      start,
    );
    const now = part.wrap(rules, {
      step: () => undefined,
      takeCar: () => undefined,
      flash: () => 0,
      draw: () => undefined,
    });
    checks = now;
    const model = createCheckModel(police.officer);
    markMovers(model.group);
    let unseen = true;
    let show: (() => void) | undefined;
    undo = [
      police.attach({
        get car() {
          return now.car;
        },
        takeCar: () => now.takeCar(),
        clear: () => {
          now.clear();
        },
        officer: () => now.live?.site.officer,
        flash: () => now.flash(calm.matches),
        step(view) {
          if (!game.rules.police) return undefined;
          const news = now.step(view);
          if (news?.ticket) {
            const { kmh: speed, limit } = news.ticket;
            notes.show("ticket", () => say().ticket.speed({ speed, limit }));
          }
          return news;
        },
      }),
      game.frame.give("step", "checks", {
        guard: part,
        run({ rest }) {
          show?.();
          show = undefined;
          model.update(now.draw(rest / STEP));
          // REQ-073: the first picture with them has them deep below the ground.
          if (!unseen || !model.group.parent) return;
          unseen = false;
          show = model.rehearse();
        },
      }),
      game.join(model.group),
      () => {
        model.free();
      },
    ];
  }
  part.run(add, undefined);

  game.view.add({
    police: {
      get checks() {
        if (!checks) return undefined;
        const { ready, sites, live, car } = checks;
        return {
          ...{ seed, ready },
          sites: sites.map(({ x, z, heading, limit }) => ({ x, z, heading, limit })),
          live: live && { index: live.index, state: live.state },
          car: car && { x: car.x, z: car.z, heading: car.heading },
        };
      },
    },
  });
}
