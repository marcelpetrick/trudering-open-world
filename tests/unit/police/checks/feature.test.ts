// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094: when the game has speed checks, and which places a session gets.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../../../src/game/features";
import { seedOf, speedChecks } from "../../../../src/police/checks/feature";
import type * as InGame from "../../../../src/police/checks/inGame";
import { gameOfOne } from "../../game/players";

const bring = vi.hoisted(() => vi.fn());
vi.mock("../../../../src/police/checks/inGame", (): Partial<typeof InGame> => ({
  bringChecks: bring,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  bring.mockClear();
});

describe("the places of a session (REQ-094)", () => {
  it("are new in each session, and those of the address when it names them", () => {
    expect(seedOf("", false, () => 77)).toBe(77);
    expect(seedOf("?checks=12", false, () => 77)).toBe(12);
    // What is no number names nothing.
    for (const text of ["", "x", "-3", "1.5", "9999999999"])
      expect(seedOf(`?checks=${text}`, false, () => 77)).toBe(77);
  });

  it("are none in a browser test that does not ask for them", () => {
    expect(seedOf("?npc=1", true, () => 77)).toBeUndefined();
    expect(seedOf("?checks=x", true, () => 77)).toBeUndefined();
    expect(seedOf("?checks=0", true, () => 77)).toBe(0);
  });
});

/** The game at the moment in which the features come. */
function install(changes: Partial<Game> = {}, search = "?checks=5", webdriver = true) {
  vi.stubGlobal("location", { search });
  vi.stubGlobal("navigator", { webdriver });
  const add = vi.fn<(name: string, load: () => unknown) => void>();
  const play = { car: { x: 3, z: 4 } };
  const game = gameOfOne({ scenes: false, lanes: "lanes", play, late: { add }, ...changes });
  speedChecks(game);
  return { game, play, add };
}

describe("the speed checks come after the first picture (REQ-073, REQ-094)", () => {
  it("with the start of the car, also when it has driven away by then", async () => {
    const { game, play, add } = install();
    expect(add).toHaveBeenCalledExactlyOnceWith("speed checks", expect.any(Function));
    play.car = { x: 90, z: 90 };
    await add.mock.lastCall?.[1]();
    expect(bring).toHaveBeenCalledExactlyOnceWith(game, "lanes", 5, { x: 3, z: 4 });
  });

  it("with a number of its own for each session of a player", async () => {
    const seeds = new Set<unknown>();
    for (let i = 0; i < 4; i++) {
      const { add } = install({}, "", false);
      await add.mock.lastCall?.[1]();
      seeds.add(bring.mock.lastCall?.[2]);
    }
    expect(seeds.size).toBe(4);
    expect([...seeds].every((seed) => Number.isInteger(seed))).toBe(true);
  });

  it("not in the scenes of the tests, without lanes, or in a browser test without a number", () => {
    expect(install({ scenes: true }).add).not.toHaveBeenCalled();
    expect(install({ lanes: undefined }).add).not.toHaveBeenCalled();
    expect(install({}, "").add).not.toHaveBeenCalled();
  });
});
