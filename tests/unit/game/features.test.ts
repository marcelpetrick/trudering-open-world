// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: the one list of the features, which main.ts goes through once.
import { expect, it, vi } from "vitest";
import { bikesToBorrow } from "../../../src/game/borrowNear";
import { edgeOfMap } from "../../../src/border/feature";
import { boost } from "../../../src/car/boostFeature";
import { installRampCheers } from "../../../src/car/cheers";
import { tankGarage } from "../../../src/city/garage/feature";
import { FEATURES, installFeatures, type Game } from "../../../src/game/features";
import { installHonk } from "../../../src/game/honk";
import { wildlife } from "../../../src/wildlife/near";
import { crowdGovernor } from "../../../src/npc/governorFeature";
import { streetLife } from "../../../src/npc/street/feature";
import { subtitles } from "../../../src/ui/subtitlesFeature";
import { policeFeature } from "../../../src/police/feature";
import { twoPlayers } from "../../../src/modes/twoPlayers";
import { races } from "../../../src/race/scene";
import { busRiders } from "../../../src/riders/scene";
import { installThrows } from "../../../src/throws/scene";

it("gives the same game to each feature, once and in the order of the list", () => {
  const game = {} as Game;
  const order: string[] = [];
  const first = vi.fn(() => void order.push("first"));
  const second = vi.fn(() => void order.push("second"));
  installFeatures(game, [first, second]);
  expect(order).toEqual(["first", "second"]);
  expect(first.mock.calls).toEqual([[game]]);
  expect(second.mock.calls).toEqual([[game]]);
});

it("takes the list of the game when it gets no other, each feature once", () => {
  const all = [
    twoPlayers,
    installRampCheers,
    wildlife,
    subtitles,
    streetLife,
    policeFeature,
    installThrows,
    boost,
    crowdGovernor,
    installHonk,
    busRiders,
    races,
    bikesToBorrow,
    edgeOfMap,
    tankGarage,
  ];
  expect(FEATURES).toEqual(expect.arrayContaining(all));
  expect(FEATURES).toHaveLength(all.length);
  expect(new Set(FEATURES).size).toBe(FEATURES.length);
  // In the scenes of the tests none of them does anything.
  expect(() => installFeatures({ scenes: true } as Game)).not.toThrow();
});
