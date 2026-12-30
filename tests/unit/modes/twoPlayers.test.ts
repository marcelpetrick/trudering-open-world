// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the ways into the race of two, and that nothing of it runs without one of them.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import { goTo } from "../../../src/modes/goTo";
import { timeOfPage, twoPlayers, wantsRace, WISH } from "../../../src/modes/twoPlayers";

const race = vi.hoisted(() => ({ open: vi.fn<(...given: unknown[]) => Promise<void>>() }));
vi.mock("../../../src/modes/cityRace/open", () => ({ openCityRace: race.open }));

function fakePage(address = "https://example.org/game/?volume=0", blocked = false) {
  const values = new Map<string, string>();
  const location = new URL(address);
  return {
    values,
    location: { href: location.href, search: location.search, replace: vi.fn() },
    get sessionStorage() {
      if (blocked) throw new Error("blocked");
      return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      };
    },
  };
}
type Page = ReturnType<typeof fakePage>;
const asPage = (page: Page) => page as unknown as Window;
const went = ({ location }: Page) => String(location.replace.mock.calls[0]?.[0]);

beforeEach(() => {
  race.open.mockReset().mockResolvedValue();
});
afterEach(() => vi.unstubAllGlobals());

it("goes to the race through the storage, and the word there counts once", () => {
  const page = fakePage("https://example.org/game/?volume=0&race2");
  goTo(asPage(page), true);
  expect(went(page)).toBe("https://example.org/game/?volume=0");
  const next = Object.assign(fakePage(), { values: page.values });
  page.location.search = next.location.search;
  expect(wantsRace(asPage(page))).toBe(true);
  expect(wantsRace(asPage(page))).toBe(false);
});

it("goes back to the city without the word in the address", () => {
  const page = fakePage("https://example.org/game/?race2&volume=0");
  goTo(asPage(page), false);
  expect(went(page)).toBe("https://example.org/game/?volume=0");
  expect(page.values.size).toBe(0);
});

it("uses the address where the storage is blocked", () => {
  const page = fakePage("https://example.org/game/", true);
  goTo(asPage(page), true);
  expect(new URL(went(page)).searchParams.has("race2")).toBe(true);
  goTo(asPage(page), false);
  expect(wantsRace(asPage(page))).toBe(false);
  expect(wantsRace(asPage(fakePage("https://example.org/?race2", true)))).toBe(true);
});

it("begins by day or at night by chance, and a player alone has the time of the last visit", () => {
  const time = (page: Page, chance: number, webdriver = false) =>
    timeOfPage(Object.assign(asPage(page), { navigator: { webdriver } }), "day", () => chance);
  const race2 = fakePage("https://example.org/?race2");
  expect([0, 0.49, 0.5, 0.99].map((chance) => time(race2, chance).start)).toEqual([
    ...["night", "night", "day", "day"],
  ]);
  // From the menu and "Race Again": the word in the storage stays for the race itself.
  const again = fakePage();
  again.values.set(WISH, "1");
  expect(time(again, 0).start).toBe("night");
  expect(wantsRace(asPage(again))).toBe(true);
  expect(time(fakePage(), 0).start).toBe("day");
  expect(time(fakePage("https://example.org/", true), 0).start).toBe("day");
  // The address wins, and a browser test without it has the day.
  expect(time(fakePage("https://example.org/?race2&time=day"), 0).start).toBe("day");
  expect(time(race2, 0, true).start).toBe("day");
  // The real chance gives one of the two.
  expect(["day", "night"]).toContain(
    timeOfPage(Object.assign(asPage(race2), { navigator: { webdriver: false } }), "day").start,
  );
});

function start(address: string, scenes = false) {
  const page = fakePage(address);
  vi.stubGlobal("window", page);
  const [missing, add] = [vi.fn(), vi.fn<(name: string, load: () => unknown) => void>()];
  const game = { scenes, late: { add }, guard: { missing } } as unknown as Game;
  twoPlayers(game);
  return { page, missing, add, game };
}

it("opens the race at once, and the late parts wait for it, as they ask for its rules", async () => {
  let opened: () => void = () => undefined;
  race.open.mockReturnValue(new Promise((done) => (opened = done)));
  const { page, add, game } = start("https://example.org/?race2");
  await vi.waitFor(() => expect(race.open).toHaveBeenCalledExactlyOnceWith(game, page));
  const [name, load] = add.mock.calls[0] ?? [];
  expect(name).toBe("race of two");
  const done = vi.fn();
  void Promise.resolve(load?.()).then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  opened();
  await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
});

it.each([
  ["https://example.org/", false],
  ["https://example.org/?race2", true],
])("stays away from %s, scenes: %s", (address, scenes) => {
  const { add } = start(address, scenes);
  expect(add).not.toHaveBeenCalled();
  expect(race.open).not.toHaveBeenCalled();
});

it("tells the guard when it does not load, and the late parts go on", async () => {
  race.open.mockRejectedValue(new Error("offline"));
  const { missing, add } = start("https://example.org/?race2");
  await expect(add.mock.calls[0]?.[1]()).resolves.toBeUndefined();
  expect(missing).toHaveBeenCalledExactlyOnceWith("The race does not load: Error: offline");
});
