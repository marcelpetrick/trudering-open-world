// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Who waits at the bus stops (REQ-090): groups from random numbers of their own, so the crowd in the
 * streets stays the same. Pure.
 */
import { MOST_GUESTS } from "../npc/places";
import type { Spot } from "../police/footpath";
import { createRng, mixSeed } from "../rng";

/** Lengths in metres, times in seconds of game time; first guesses for the owner to judge (A-90). */
export const WAIT = {
  /** This share of the groups has nobody. */
  empty: 0.3,
  least: 3,
  most: 6,
  /** A group comes when the player is nearer than `near` and goes beyond `far`. */
  near: 300,
  far: 340,
  /** Nobody is drawn farther away than this. */
  drawn: 250,
  /** The player got here without walking or driving: people may appear in view (A-59). */
  jump: 60,
  /** The next group comes this long after the last one got on, or after an empty group. */
  again: 90,
  /** Guests in all: those who wait and those who walk away. */
  all: MOST_GUESTS,
} as const;

/** Its place among the random numbers made from the seed of the world. */
const STREAM = 90;

export interface WaitingPerson {
  readonly id: number;
  /** The number of their place at the stop. */
  readonly place: number;
  readonly look: number;
}

export interface WaitingStop extends Spot {
  /**
   * The places where somebody can stand (StopPlaces.waiting); none where nobody ever waits, and none
   * until they are found.
   */
  readonly waiting: readonly Spot[];
}

export interface WavesView {
  readonly player: Spot;
  /** Seconds of game time. */
  readonly now: number;
  /** Guests who do not wait: they walk away from a bus. */
  readonly others: number;
  readonly canSee: (x: number, z: number) => boolean;
}

/** The people of one group at a stop with this many places. */
export function groupOf(
  seed: number,
  stop: number,
  wave: number,
  places: number,
): Omit<WaitingPerson, "id">[] {
  const rng = createRng(mixSeed(seed, STREAM, stop, wave));
  if (rng.next() < WAIT.empty) return [];
  const size = Math.min(places, WAIT.least + rng.int(WAIT.most - WAIT.least + 1));
  const left = Array.from({ length: places }, (_, place) => place);
  return Array.from({ length: size }, () => ({
    place: left.splice(rng.int(left.length), 1)[0] as number,
    look: rng.int(2 ** 30),
  }));
}

interface Group {
  /** Its number at this stop; the first group is made when the player comes near. */
  wave: number;
  people: readonly WaitingPerson[];
  here: boolean;
  /** The next group may come from this time on. */
  until: number;
}
const newGroup = (): Group => ({ wave: -1, people: [], here: false, until: -Infinity });

export function createWaves({
  seed,
  stops,
  newId,
  start,
}: {
  readonly seed: number;
  readonly stops: readonly WaitingStop[];
  readonly newId: () => number;
  /** Where the player is when the groups come into a running game: then none appears in view. */
  readonly start?: Spot;
}) {
  let groups = stops.map(newGroup);
  let last = start;
  const at = (stop: number): readonly WaitingPerson[] => {
    const group = groups[stop];
    return group?.here ? group.people : [];
  };

  return {
    /** Who waits at a stop now. */
    at,
    /** A step, at least once a second. */
    step({ player, now, others, canSee }: WavesView): void {
      const jumped = !last || Math.hypot(player.x - last.x, player.z - last.z) > WAIT.jump;
      last = { x: player.x, z: player.z };
      let count = others + stops.reduce((sum, _, stop) => sum + at(stop).length, 0);
      stops.forEach(({ x, z, waiting }, stop) => {
        const group = groups[stop] as Group;
        const away = Math.hypot(player.x - x, player.z - z);
        if (away > WAIT.far && group.here) {
          count -= at(stop).length;
          group.here = false;
        }
        const over = now >= group.until;
        if (waiting.length === 0 || (group.here ? !over : away > WAIT.near)) return;
        // Nobody appears or goes in view (REQ-026).
        const hidden =
          jumped || away > WAIT.drawn || !waiting.some((spot) => canSee(spot.x, spot.z));
        if (!hidden) return;
        count -= at(stop).length;
        if (over) {
          group.wave += 1;
          const people = groupOf(seed, stop, group.wave, waiting.length);
          group.people = people.map((person) => ({ ...person, id: newId() }));
          group.until = people.length === 0 ? now + WAIT.again : Infinity;
        }
        group.here = count + group.people.length <= WAIT.all;
        count += at(stop).length;
      });
    },
    /** Somebody got on. Returns them, or undefined when nobody with this ID waits. */
    take(id: number, now: number): WaitingPerson | undefined {
      for (const [stop, group] of groups.entries()) {
        const person = at(stop).find((other) => other.id === id);
        if (!person) continue;
        group.people = at(stop).filter((other) => other !== person);
        group.until = now + WAIT.again;
        return person;
      }
      return undefined;
    },
    /** All stops as at the start. */
    reset(): void {
      groups = stops.map(newGroup);
      last = undefined;
    },
  };
}

export type Waves = ReturnType<typeof createWaves>;
