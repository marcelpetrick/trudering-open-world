// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: what is loud and over at once.
import { expect, it } from "vitest";
import { createNoises, type LoudStats } from "../../../src/wildlife/noises";

const quiet: LoudStats = { impacts: 3, ownHorns: 2, bursts: 5, lastBurst: "shot" };
const after = (change: Partial<LoudStats>) => createNoises(quiet)({ ...quiet, ...change });

it("hears a crash at the vehicle, and a horn and a shot at the player", () => {
  expect(after({})).toEqual({ vehicle: false, player: false });
  expect(after({ impacts: 4 })).toEqual({ vehicle: true, player: false });
  expect(after({ ownHorns: 3 })).toEqual({ vehicle: false, player: true });
  expect(after({ bursts: 6 })).toEqual({ vehicle: false, player: true });
});

it("does not hear the other sounds of a balloon", () => {
  expect(after({ bursts: 6, lastBurst: "loaded" })).toEqual({ vehicle: false, player: false });
});

it("hears each of them once", () => {
  const listen = createNoises(quiet);
  const louder = { ...quiet, ownHorns: 3 };
  expect(listen(louder).player).toBe(true);
  expect(listen(louder).player).toBe(false);
});
