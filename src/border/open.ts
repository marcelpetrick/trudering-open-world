// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: the late part of the edge of the map: the red line, and the throw of whoever crosses it. Each
 * player has a throw and a camera that flies along (REQ-104); the line is one for all.
 */
import { throwLevel } from "../audio/throwSound";
import { createRandom } from "../fx/random";
import type { Game } from "../game/features";
import type { PlayerMoment } from "../game/frame";
import { isDry } from "../game/keepOff";
import type { Part } from "../guard/parts";
import type { Player } from "../players/player";
import { takeAway } from "../takeAway";
import { say } from "../text/language";
import type { View } from "../views/view";
import { blast } from "./blast";
import type { LandingWorld } from "./landing";
import { createMarker } from "./marker";
import { createBorder } from "./shape";
import { createToss } from "./toss";
import { createTossView } from "./view";

/** From half this length of a car (m) on, the landing is at its loudest and shakes the most. */
const HEAVY = 2;

/** The edge in the game. `first` is the number of the first line that a player reads. */
export function openEdge(game: Game, part: Pick<Part, "run">, first: number) {
  const { effects } = game;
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
    const ear = game.ear({ x, z });
    return throwLevel(Math.hypot(x - ear.x, y - ear.y, z - ear.z));
  };
  /** What a player needs to be thrown. */
  function flightOf(player: Player) {
    const { play } = player;
    const toss = createToss(game, player, {
      ...{ world, called: () => player.called(), guard: part },
      landings: () =>
        [...flights].flatMap(([other, { toss }]) => (other === player ? [] : toss.landings)),
      thrown(at, { long }, mine) {
        for (const particle of blast(at, long, random)) effects.puff(particle);
        game.audio.burst("bang", levelAt(at));
        game.people()?.alarm(at.x, at.z);
        // An empty car that rolls over the line flies without a word.
        if (!mine) return;
        effects.bump(1, player);
        // The next one each time, so never the same twice in a row.
        const number = line++;
        player.notes.show("border", () => {
          const { thrown } = say().border;
          return thrown[number % thrown.length] as string;
        });
      },
      landed(at, { long }, mine) {
        const weight = Math.min(1, long / HEAVY);
        effects.dust(at, Math.round(8 + 22 * weight));
        game.audio.crash("ground", weight * levelAt(at));
        if (mine) effects.bump(0.7 * weight, player);
      },
    });
    // Whoever plays has a view (src/views/list.ts).
    const { camera } = game.views.find((view) => view.player === player) as View;
    const view = createTossView({
      ...{ play, camera },
      groundAt: (x, z) => game.groundAt(x, z),
      calm: () => game.calm(),
    });
    return { toss, view };
  }
  /** Made in the first step of each player, as one may join later. */
  const flights = new Map<Player, ReturnType<typeof flightOf>>();

  return {
    /** The posts that show now, and the throws so far. */
    get state() {
      const all = [...flights.values()].map(({ toss }) => toss);
      return {
        posts: marker.posts,
        throws: all.reduce((sum, { count }) => sum + count, 0),
        flying: all.some(({ flying }) => flying),
      };
    },
    /** After the vehicle and the figure have moved, and before the sounds follow the camera. */
    step({ steps, view: seen }: PlayerMoment, player: Player) {
      const { x, z } = player.place();
      marker.show(x, z, player);
      const flight = flights.get(player) ?? flightOf(player);
      flights.set(player, flight);
      const { toss, view } = flight;
      if (seen !== "fly" || player.play.flight) toss.watch(steps);
      view.show(toss.vehicle, seen === "car" && !player.held());
    },
    close() {
      for (const { toss, view } of flights.values()) {
        toss.end();
        view.end();
      }
      leave();
      takeAway(marker.group);
    },
  };
}
