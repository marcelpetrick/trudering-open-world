// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: who has a crowd that follows the time of the computer, and who keeps fixed numbers.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import { openGovernor } from "../../../src/npc/governor";
import { crowdGovernor, followsTime } from "../../../src/npc/governorFeature";

vi.mock("../../../src/npc/governor", () => ({ openGovernor: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["", false, true],
  ["?crowd=auto", false, true],
  // A browser that a test drives keeps the numbers of the start unless it asks.
  ["", true, false],
  ["?crowd=1", true, false],
  ["?crowd=auto", true, true],
  // A profiling run chooses its own numbers, and its card has one clock only.
  ["?profile&people=600", false, false],
  ["?profile&crowd=auto", true, false],
])("REQ-091 address %j, driven by a test: %s; the numbers follow the time: %s", (...row) => {
  const [address, driven, follows] = row;
  expect(followsTime(address, driven)).toBe(follows);
});

describe("REQ-091 the feature", () => {
  function install(change: Partial<Game> = {}, search = "") {
    vi.stubGlobal("location", { search });
    vi.stubGlobal("navigator", { webdriver: true });
    const add = vi.fn<Game["late"]["add"]>();
    const game = { scenes: false, late: { add }, people: () => ({}), ...change } as unknown as Game;
    crowdGovernor(game);
    return { add, game };
  }

  it("loads the governor after the first picture", async () => {
    const { add, game } = install({}, "?crowd=auto");
    expect(add).toHaveBeenCalledOnce();
    expect(add.mock.calls[0]?.[0]).toBe("the size of the crowd");
    expect(openGovernor).not.toHaveBeenCalled();
    await add.mock.calls[0]?.[1]();
    expect(vi.mocked(openGovernor).mock.calls).toEqual([[game]]);
  });

  it("stays away from the scenes, from a game without people and from tests that do not ask", () => {
    expect(install({ scenes: true }, "?crowd=auto").add).not.toHaveBeenCalled();
    expect(install({ people: () => undefined }, "?crowd=auto").add).not.toHaveBeenCalled();
    expect(install().add).not.toHaveBeenCalled();
  });
});
