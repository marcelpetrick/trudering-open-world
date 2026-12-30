// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: the entry of the wild animals. The game loads this module after its first picture (near.ts).
 * It reads the woods of the map, lets the herds live in the fixed steps, draws them, and lets the
 * leaves rustle when a herd runs off.
 */
import type { InstancedMesh } from "three";
import { rustleLevel } from "../audio/throwSound";
import type { Game } from "../game/features";
import type { Moment } from "../game/frame";
import { STEP } from "../game/walker";
import { lookQuality, type QualityPage } from "../look/settings";
import { takeAway } from "../takeAway";
import { createBetween } from "./between";
import { createHerd, type Herd } from "./herd";
import { makeHomes, MOST, visitSeed } from "./homes";
import { createAnimalMesh } from "./model";
import { createNoises } from "./noises";
import { parsePlaces } from "./places";

/** What the animals ask the page for. */
export interface WildlifePage extends QualityPage {
  readonly navigator: Pick<Navigator, "webdriver">;
}

/** Homes this near wake up on low quality (m), and the height of a bound for calm players (m). */
const LOW_WAKE = 110;
const LOW_LEAP = 0.1;

/** The animals of now; an error of theirs ends them, and the guard makes new ones. */
interface Life {
  readonly herd: Herd;
  readonly mesh: InstancedMesh;
  end(): void;
}

export async function openWildlife(game: Game, page: WildlifePage): Promise<void> {
  const { world } = game;
  const file = await world.fetchFile(new URL(String(world.files.wildlife), world.manifestUrl));
  const places = parsePlaces(await file.arrayBuffer());
  const seed = visitSeed(page.location.search, page.navigator.webdriver, Math.random);
  const homes = makeHomes(places, seed, game.collider);
  const options = {
    seed,
    ...(lookQuality(page) === "low" && { wake: LOW_WAKE }),
    ...(page.matchMedia("(prefers-reduced-motion: reduce)").matches && { leap: LOW_LEAP }),
  };

  let life: Life | undefined;
  const part = game.guard.part("wildlife", {
    off: () => life?.end(),
    restart: begin,
  });

  function begin() {
    const { collider } = game;
    const groundAt = (x: number, z: number) => game.groundAt(x, z);
    const canSee = (x: number, z: number) => game.canSee(x, z);
    const herd = createHerd({ places, homes, collider, groundAt }, options);
    const { mesh, update } = createAnimalMesh(MOST.fawn + MOST.wolf);
    const between = createBetween();
    const listen = createNoises(game.audio.stats);

    function step(steps: number) {
      const loud = listen(game.audio.stats);
      for (const { play } of loud.vehicle ? game.players : []) herd.alarm(play.car);
      const places = game.players.map((player) => player.place());
      for (const place of loud.player ? places : []) herd.alarm(place);
      const dangers = herd.animals.length > 0 ? game.dangers() : [];
      // REQ-091: nobody new comes while the computer has no time. Without its numbers no limit holds.
      herd.limit(game.computer.mood?.() ?? "rise");
      for (let left = steps; left > 0; left--) {
        if (left === 1) between.keep(herd.animals);
        herd.step(STEP, places, dangers, canSee);
      }
      for (const { x, z } of herd.takeFled()) {
        const ear = game.ear({ x, z });
        const level = rustleLevel(Math.hypot(x - ear.x, groundAt(x, z) - ear.y, z - ear.z));
        if (level > 0) game.audio.rustle(level);
      }
    }
    function run({ steps, rest }: Moment) {
      if (steps > 0) step(steps);
      update(
        between.at(herd.animals, rest / STEP),
        game.players.map((player) => player.place()),
      );
    }

    const empty = game.frame.give("step", "wildlife", { guard: part, run });
    const leave = game.join(mesh);
    life = {
      herd,
      mesh,
      end() {
        life = undefined;
        empty();
        leave();
        takeAway(mesh);
      },
    };
  }
  part.run(begin, undefined);

  game.view.add({
    get wildlife() {
      const animals = life?.herd.animals ?? [];
      return {
        animals: animals.map(({ kind, x, y, z, heading, state }) => {
          return { kind, x, y, z, heading, state };
        }),
        drawn: life?.mesh.count ?? 0,
      };
    },
  });
}
