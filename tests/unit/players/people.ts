// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: players as the game makes them, on a flat map, for the tests of what belongs to a player.
import { vi } from "vitest";
import { createReadings } from "../../../src/ui/gauges";
import { createPerson } from "../../../src/players/open";
import { asVehicle, fakeVehicle, flatGame, GROUND } from "../game/flatGame";

export const DRIVING = { ground: "car", flying: false } as const;
export const FLYING = { ground: "walk", flying: true } as const;

/** A person at (20, 5) who looks along +z, and the flat map around them. */
export function flatPerson(id = 0, more: Parameters<typeof flatGame>[0] = {}) {
  const flat = flatGame(more);
  const person = createPerson({
    ...{ id, spot: { x: 20, z: 5, heading: 0 }, pose: { x: 0, z: 0, heading: 0 } },
    vehicle: asVehicle(fakeVehicle()),
    places: { ...flat.world, contains: () => true, bodiesNow: flat.bodiesNow },
    ...{ inside: () => false, held: () => false, called: () => false },
    ...{ notes: { show: vi.fn() }, gauges: createReadings() },
  });
  /** A key goes down and up again. */
  const press = (code: string) => {
    person.actions.down(code, false, undefined);
    person.actions.up(code, 0);
  };
  return { flat, person, play: person.play, press };
}

/** One picture with so many steps, and a part of the next one. */
export const moment = (steps: number, rest = 0) => ({
  ...{ steps, rest, seconds: steps / 60, ticks: 0, first: false, indoors: false },
  view: "walk" as const,
});

/** The figure in the air at a place, thrown back from the edge of the map (REQ-102). */
export const thrownAt = (x: number, z: number, step = vi.fn()) =>
  ({ height: 9, x, y: GROUND + 9, z, heading: 0, step, pose: vi.fn() }) as never;
