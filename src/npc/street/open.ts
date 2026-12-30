// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-087, REQ-088: opens the life of the streets (life.ts) in the game. It hangs on the layer of the
 * people, and each new layer gets a new one. An error in it stays here (REQ-080): the lines, the
 * cigarette and the dogs go away and come back, and the people walk on meanwhile.
 */
import { honkGain } from "../../audio/bridge";
import type { Box } from "../../cars/collision";
import type { BodyKind } from "../../game/bodies";
import type { Game } from "../../game/features";
import { createJoin } from "../../game/late";
import type { Seat } from "../../game/play";
import type { Player } from "../../players/player";
import { speech } from "../../ui/speech";
import type { RoadGraph } from "../graph";
import type { LayerLife } from "../index";
import type { People } from "../scene";
import { createLife, type Life, type LifeOptions, type LifePlayer, type LifeWorld } from "./life";
import { awayFrom } from "../share";
import type { XZ } from "./nearMiss";

export type StreetGame = Pick<
  Game,
  "guard" | "onPeople" | "compile" | "view" | "players" | "ear" | "groundAt" | "audio" | "collider"
> &
  Pick<Game, "bodiesNow" | "lanes">;

/** Nobody speaks to somebody in a house or high above the street. */
const AWAY: readonly Seat[] = ["inside", "fly", "chute"];

/** Parked cars hardly move: they are read again after so many steps, or so many metres (m) ... */
const PARKED_STEPS = 30;
const PARKED_WAY = 20;
/** ... and only those this near (m) to a player: no dog is drawn farther away. */
const PARKED_RANGE = 150;
const ONLY_PARKED: readonly BodyKind[] = [
  ...(["traffic", "wrecks", "vehicle", "police", "people", "walker", "picnic"] as const),
];
/** The traffic comes from the layer itself, and a dog may touch people. */
const OWN_AND_POLICE: readonly BodyKind[] = [
  ...(["traffic", "wrecks", "parked", "people", "walker", "picnic"] as const),
];

/** What stands near the players, for the dogs. */
export function createNearBodies({ bodiesNow, players }: Pick<Game, "bodiesNow" | "players">) {
  let parked: readonly Box[] = [];
  let steps = 0;
  /** Where the players were when the parked cars were read. */
  let read: readonly XZ[] = [];
  return (): readonly Box[] => {
    const places = players.map((player) => player.place());
    const went = ({ x, z }: XZ, i: number) =>
      Math.hypot(x - (read[i]?.x ?? Infinity), z - (read[i]?.z ?? Infinity)) > PARKED_WAY;
    if (steps-- <= 0 || places.some(went)) {
      steps = PARKED_STEPS;
      read = places.map(({ x, z }) => ({ x, z }));
      parked = bodiesNow({ without: ONLY_PARKED }).filter(
        (box) => awayFrom(places, box) <= PARKED_RANGE,
      );
    }
    return [...parked, ...bodiesNow({ without: OWN_AND_POLICE })];
  };
}

const lifePlayer = (player: Player): LifePlayer => ({
  who: player,
  place: () => player.place(),
  drives: () => player.place().state === "car",
  quiet: () => player.held() || AWAY.includes(player.seat()),
});

function worldOf(game: StreetGame, { walk }: RoadGraph): LifeWorld {
  /** How loud something on the ground is where a player hears it. */
  function gainAt({ x, z }: XZ): number {
    const ear = game.ear({ x, z });
    return honkGain(Math.hypot(x - ear.x, game.groundAt(x, z) - ear.y, z - ear.z));
  }
  return {
    walk,
    heightAt: game.groundAt,
    insideFootprint: game.collider.insideFootprint,
    players: () => game.players.map(lifePlayer),
    bodies: createNearBodies(game),
    speech,
    talk: (at, manner) => {
      game.audio.shout(gainAt(at), manner);
    },
    hush: () => {
      game.audio.hush();
    },
    click: (at, flame) => {
      game.audio.lighter(gainAt(at), flame);
    },
  };
}

export function openStreetLife(
  game: StreetGame,
  canvas: () => LifeOptions["canvas"] = () => document.createElement("canvas"),
  search = location.search,
): void {
  const world = worldOf(game, game.lanes as RoadGraph);
  const smoke = new URLSearchParams(search).get("smoke") === "1";
  let layer: People | undefined;
  let layers = 0;
  let now: Life | undefined;
  let close: () => void = () => undefined;
  const part = game.guard.part("street life", { off: () => close(), restart: open });

  function open() {
    const people = layer as People;
    layers += 1;
    const life = createLife(people, world, {
      ...{ guard: part, seed: layers, smoke, canvas: canvas() },
    });
    const join = createJoin(people.object3d, game.compile);
    const leave = life.meshes.map(join);
    const hooks: LayerLife = {
      step: (now) => {
        life.step(now);
      },
      show: (now) => {
        life.show(now);
      },
      harm: (broken) => {
        life.harm(broken);
      },
    };
    people.attach(part.wrap(hooks, {}));
    now = life;
    close = () => {
      now = undefined;
      close = () => undefined;
      people.attach(undefined);
      for (const out of leave) out();
      life.dispose();
    };
  }

  game.view.add({
    npc: {
      get street() {
        return now?.states ?? null;
      },
    },
  });
  game.onPeople((next) => {
    part.run(() => {
      close();
      layer = next;
      open();
    }, undefined);
  });
}
