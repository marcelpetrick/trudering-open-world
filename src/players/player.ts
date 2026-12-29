// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one person at the keyboard with all that is theirs. The game has a list of them, and one
 * player is a list with one entry. A part gets a player as an argument, or asks the list who is
 * nearest; it never compares `id` with a number and never keeps the list as an array of its own.
 */
import type { Actions } from "../game/actions";
import type { Play, Seat } from "../game/play";
import type { PlayerPlace } from "../game/playerPlace";
import type { Gauges } from "../ui/gauges";
import type { Notes } from "../ui/notes";

export interface Player {
  /** 0, 1, … in the order of the list: a name for a map or a file, and no rank. */
  readonly id: number;
  /** What this person presses now: `player.actions.give("boost", { press, release })`. */
  readonly actions: Actions;
  /** Their state, which the parts share and change: vehicle, walker, mode, flight. */
  readonly play: Play;
  /** Where they are, how they move and how high above the ground. */
  place(): PlayerPlace;
  /** The same in one word: it decides what a key does. */
  seat(): Seat;
  /** The police hold them: no key does anything but look around. */
  held(): boolean;
  /** Their called car (REQ-071) is on its way and drives by itself. */
  called(): boolean;
  /** Puts them on their feet at a place, or at the height `y` in the air. */
  placeWalker(spot: { readonly x: number; readonly z: number }, heading: number, y?: number): void;
  /** The short notes and the bars beside the dial that they read (REQ-084). */
  readonly notes: Notes;
  readonly gauges: Gauges;
}

type Spot = Readonly<{ x: number; z: number }>;
/** The list has one entry at least from the first step on. */
type Players = readonly Player[];

/** The player who is nearest to a place; of two at the same distance the first in the list. */
export function nearestPlayer(players: Players, { x, z }: Spot): Player {
  const away = players.map((player) => {
    const at = player.place();
    return Math.hypot(at.x - x, at.z - z);
  });
  return players[away.indexOf(Math.min(...away))] as Player;
}

/**
 * The one player of a part that knows no second one yet: it goes by the first in the list, and the
 * others do not count there. The task that gives the part its players takes this call away, and
 * tests/unit/moduleBorders.test.ts lists who still has it.
 */
export const soloPlayer = ({ players }: { readonly players: Players }) => players[0] as Player;

/** The list of the game. It is live: whoever joins is in it from then on. */
export function createPlayerList() {
  const all: Player[] = [];
  const listeners: ((player: Player) => void)[] = [];
  return {
    all: all as Players,
    join(player: Player) {
      all.push(player);
      for (const listener of listeners) listener(player);
    },
    /** Calls `listener` for each player of now at once, and for each one who joins later. */
    onPlayer: (listener: (player: Player) => void) => {
      listeners.push(listener);
      for (const player of all) listener(player);
    },
  };
}
