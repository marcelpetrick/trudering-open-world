// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-102: the late part of the edge of the map: the red line, and the throw of whoever crosses it. */
import { throwLevel } from "../audio/throwSound";
import { createRandom } from "../fx/random";
import type { Game } from "../game/features";
import type { Moment } from "../game/frame";
import type { Part } from "../guard/parts";
import { takeAway } from "../takeAway";
import { say } from "../text/language";
import { blast } from "./blast";
import type { LandingWorld } from "./landing";
import { createMarker } from "./marker";
import { isDry } from "./ponds";
import { createBorder } from "./shape";
import { createToss } from "./toss";
import { createTossView } from "./view";

/** From half this length of a car (m) on, the landing is at its loudest and shakes the most. */
const HEAVY = 2;

/** The edge in the game. `first` is the number of the first line that the player reads. */
export function openEdge(game: Game, part: Pick<Part, "run">, first: number) {
  const { play, effects } = game;
  const { roads, area } = game.world;
  const world: LandingWorld = {
    border: createBorder(area.circles),
    get grid() {
      return game.grid();
    },
    inHouse: (x, z) => game.collider.insideFootprint(x, z),
    groundAt: (x, z) => game.groundAt(x, z),
    isDry,
    onStreet: (x, z) => roads?.surfaceAt(x, z) === "carriageway",
  };
  const marker = createMarker(world);
  const leave = game.join(marker.group);
  const random = createRandom(102);
  let line = first;

  const levelAt = ({ x, y, z }: { readonly x: number; readonly y: number; readonly z: number }) => {
    const ear = game.ear();
    return throwLevel(Math.hypot(x - ear.x, y - ear.y, z - ear.z));
  };
  const toss = createToss(game, {
    ...{ world, called: () => game.called(), guard: part },
    thrown(at, { long }, mine) {
      for (const particle of blast(at, long, random)) effects.puff(particle);
      game.audio.burst("bang", levelAt(at));
      game.people()?.alarm(at.x, at.z);
      // An empty car that rolls over the line flies without a word.
      if (!mine) return;
      effects.bump(1);
      // The next one each time, so never the same twice in a row.
      const number = line++;
      game.notes.show("border", () => {
        const { thrown } = say().border;
        return thrown[number % thrown.length] as string;
      });
    },
    landed(at, { long }, mine) {
      const weight = Math.min(1, long / HEAVY);
      effects.dust(at, Math.round(8 + 22 * weight));
      game.audio.crash("ground", weight * levelAt(at));
      if (mine) effects.bump(0.7 * weight);
    },
  });
  const view = createTossView(game);

  return {
    /** The posts that show now, and the throws so far. */
    get state() {
      return { posts: marker.posts, throws: toss.count, flying: toss.flying };
    },
    /** After the vehicle and the figure have moved, and before the sounds follow the camera. */
    step({ steps, view: seen }: Moment) {
      const { x, z } = game.player();
      marker.show(x, z);
      if (seen !== "fly" || play.flight) toss.watch(steps);
      view.show(toss.vehicle, seen === "car" && !game.held());
    },
    close() {
      toss.end();
      view.end();
      leave();
      takeAway(marker.group);
    },
  };
}
