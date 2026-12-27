// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: the small part in the start code: it only asks for the animals, and never in a scene.
import { afterEach, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import { wildlife } from "../../../src/wildlife/near";
import { openWildlife } from "../../../src/wildlife/forest";

vi.mock("../../../src/wildlife/forest", () => ({ openWildlife: vi.fn(() => Promise.resolve()) }));
afterEach(() => vi.unstubAllGlobals());

const gameOf = (scenes: boolean) => {
  const add = vi.fn<Game["late"]["add"]>();
  return { add, game: { scenes, late: { add } } as unknown as Game };
};

it("asks for the animals after the first picture, with the game and the page", async () => {
  vi.stubGlobal("window", { name: "the page" });
  const { add, game } = gameOf(false);
  wildlife(game);
  expect(add).toHaveBeenCalledOnce();
  const [name, load] = add.mock.calls[0] as Parameters<typeof add>;
  expect(name).toBe("wild animals");
  expect(openWildlife).not.toHaveBeenCalled();
  await load();
  expect(vi.mocked(openWildlife).mock.calls).toEqual([[game, window]]);
});

it("leaves the scenes of the tests as they are", () => {
  const { add, game } = gameOf(true);
  wildlife(game);
  expect(add).not.toHaveBeenCalled();
});
