// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the race from its start screen to its results, with the screens and the city as stand-ins.
import { beforeEach, expect, it, vi } from "vitest";
import type { Game } from "../../../../src/game/features";
import type { RaceKeysOptions } from "../../../../src/input/raceKeys";
import { CITY_COURSE } from "../../../../src/modes/cityRace/course";
import { openCityRace } from "../../../../src/modes/cityRace/open";
import { CITY_RACE_RULES } from "../../../../src/modes/cityRace/rules";
import type { ResultModel } from "../../../../src/modes/cityRace/view/resultScreen";
import type { HudState } from "../../../../src/modes/cityRace/view/contract";
import type { StartModel } from "../../../../src/modes/cityRace/view/startScreen";
import { NO_KEY } from "../../../../src/text/language";
import { DRIVING, flatPerson, moment } from "../../players/people";

const made = vi.hoisted(() => ({
  cast: vi.fn<(...given: unknown[]) => Promise<unknown>>(),
  start: vi.fn<(...given: unknown[]) => unknown>(),
  results: vi.fn<(...given: unknown[]) => unknown>(),
  halves: vi.fn<(...given: unknown[]) => unknown>(),
  keys: vi.fn<(...given: unknown[]) => unknown>(),
  goTo: vi.fn<(...given: unknown[]) => void>(),
}));
vi.mock("../../../../src/modes/cityRace/view/cast", () => ({ castRace: made.cast }));
vi.mock("../../../../src/modes/cityRace/view/startScreen", async (original) => ({
  ...(await original<object>()),
  createStartScreen: made.start,
}));
vi.mock("../../../../src/modes/cityRace/view/resultScreen", () => ({
  createResultScreen: made.results,
}));
vi.mock("../../../../src/modes/cityRace/view/halves", () => ({ createHalves: made.halves }));
vi.mock("../../../../src/input/raceKeys", async (original) => ({
  ...(await original<object>()),
  createRaceKeys: made.keys,
}));
vi.mock("../../../../src/modes/goTo", () => ({ goTo: made.goTo }));

beforeEach(() => {
  for (const one of Object.values(made)) one.mockReset();
});

interface Shown {
  readonly phase: string | undefined;
  readonly racers: readonly object[] | undefined;
  readonly seconds: number | undefined;
  readonly cars: readonly Record<string, unknown>[];
  put(at: number, pose: object, speed?: number, health?: number): void;
  alarm(at: number): void;
}

function setup(touch = false) {
  const people = [0, 1].map((id) => {
    const { person, play } = flatPerson(id);
    play.mode = DRIVING;
    const driving = { reset: vi.fn() };
    return { person, play, driving, taking: { offers: false } };
  });
  const screen = { open: vi.fn(), close: vi.fn(), key: vi.fn(), letGo: vi.fn(), refresh: vi.fn() };
  const results = { open: vi.fn() };
  const halves = { boxes: [{}, {}], show: vi.fn() };
  const cast = {
    ...{ people, scene: { light: vi.fn(), point: vi.fn() }, leaveRoad: vi.fn() },
    endChase: vi.fn(),
    ...{ onStreet: vi.fn(() => true), nearOwn: vi.fn(() => false) },
  };
  made.start.mockReturnValue(screen);
  made.results.mockReturnValue(results);
  made.halves.mockReturnValue(halves);
  made.keys.mockReturnValue({ held: () => [] });
  let ready: () => void = () => undefined;
  made.cast.mockReturnValue(new Promise((done) => (ready = () => done(cast))));
  const slots = new Map<string, (...now: unknown[]) => void>();
  const shown: Shown[] = [];
  const garage = { press: vi.fn(() => true), offers: vi.fn(() => false) };
  const game = {
    mode: { enter: vi.fn(), paused: false },
    audio: { unlock: vi.fn(), race: vi.fn() },
    ...{ people: vi.fn(() => undefined), tankGarage: { desk: garage } },
    players: people.map(({ person }) => person),
    police: { of: vi.fn((): object => ({})) },
    frame: {
      give: (when: string, _: string, { run }: { run: (...now: unknown[]) => void }) =>
        void slots.set(when, run),
    },
    view: { add: ({ twoPlayers }: { twoPlayers: Shown }) => void shown.push(twoPlayers) },
  };
  const values = new Map<string, string>();
  const page = {
    ...{ innerWidth: 1280, innerHeight: 720, addEventListener: vi.fn() },
    document: {
      body: { classList: { contains: (name: string) => touch && name === "touch-active" } },
    },
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    },
  };
  const loaded = openCityRace(game as unknown as Game, page as unknown as Window);
  const [, start] = made.start.mock.lastCall as [object, StartModel];
  const [, result] = made.results.mock.lastCall as [object, ResultModel];
  const [, keys] = made.keys.mock.lastCall as [object, RaceKeysOptions];
  const views = people.map(({ person }) => ({ player: person }));
  const step = (count = 1) => {
    for (let at = 0; at < count; at++) slots.get("step")?.(moment(1));
  };
  const picture = () => {
    for (const view of views) slots.get("picture")?.(moment(1), view);
  };
  const load = async () => {
    ready();
    await loaded;
  };
  const [test] = shown as [Shown];
  return {
    ...{ people, screen, results, halves, cast, game, page, start, result, keys, views, garage },
    ...{ step, picture, load, test, slots },
  };
}

it("opens the start screen at once, under the rules of the race", () => {
  const { screen, game, page, start, test } = setup();
  expect(game.mode.enter).toHaveBeenCalledExactlyOnceWith(CITY_RACE_RULES);
  expect(screen.open).toHaveBeenCalledOnce();
  expect(page.addEventListener.mock.calls).toEqual([["resize", screen.refresh]]);
  expect(start.problem()).toBeUndefined();
  page.innerWidth = 600;
  expect(start.problem()).toBe("small");
  expect(setup(true).start.problem()).toBe("touch");
  // Nothing of the race is there yet.
  expect([test.phase, test.racers, test.seconds]).toEqual([undefined, undefined, undefined]);
  expect(test.cars.map(({ onStreet }) => onStreet)).toEqual([false, false]);
});

it("names the keys of each racer, and writes times in two ways", () => {
  const { start } = setup();
  const [, names, tenths] = made.halves.mock.calls[0] as [
    object,
    StartModel["keyNames"],
    (seconds: number) => string,
  ];
  expect([names.red("forward"), names.blue("forward")]).toEqual(["W", "↑"]);
  expect([names.red("garage"), names.red("pause")]).toEqual(["E", "Esc"]);
  // A key that is not there.
  expect(names.red("map" as never)).toBe(NO_KEY);
  expect([tenths(61.24), start.clock(61.25)]).toEqual(["1:01.2", "1:01.250"]);
});

it("the keys belong to the start screen, and then to the race", async () => {
  const { keys, screen, start, people, load, step, picture, game } = setup();
  keys.key("red", "use", true);
  // This key does nothing on the start screen.
  keys.key("red", "camera" as never, true);
  expect(screen.key.mock.calls).toEqual([["red", "garage", true]]);
  expect(keys.pause()).toBe(false);
  keys.lost();
  expect(screen.letGo).toHaveBeenCalledOnce();
  start.onStart();
  start.onStart();
  expect(screen.close).toHaveBeenCalledOnce();
  expect(game.audio.unlock).toHaveBeenCalledOnce();
  // The cars are not there yet.
  keys.key("red", "forward", true);
  keys.lost();
  expect(keys.pause()).toBe(false);
  await load();
  const act = vi.spyOn((people[0] as (typeof people)[number]).person.actions, "act");
  picture();
  step(20);
  expect(keys.pause()).toBe(true);
  expect(game.mode.paused).toBe(true);
  keys.pause();
  expect(game.mode.paused).toBe(false);
  keys.lost();
  expect(game.mode.paused).toBe(true);
  keys.key("red", "forward", false);
  expect(act).toHaveBeenCalledExactlyOnceWith("forward", false);
  expect(screen.key).toHaveBeenCalledOnce();
});

it("begins with the first picture after Start, and nobody misses a number", async () => {
  const { start, load, step, picture, test, game, slots } = setup();
  await load();
  picture();
  step();
  expect(test.phase).toBe("grid");
  start.onStart();
  step();
  expect(test.phase).toBe("grid");
  picture();
  // The game is still: this is no step.
  slots.get("step")?.(moment(0));
  expect(game.audio.race).not.toHaveBeenCalled();
  // No picture comes any more: the count waits.
  step(400);
  expect(test.phase).toBe("countdown");
  expect(game.audio.race.mock.calls).toEqual([["count"]]);
  for (let at = 0; at < 12; at++) {
    picture();
    step(30);
  }
  expect(test.phase).toBe("running");
  // From START on the clock does not wait for a picture.
  const { seconds = 0 } = test;
  step(60);
  expect(test.seconds).toBeCloseTo(seconds + 1, 6);
});

it("each view shows its racer: the half and the arrow; the arches are for both", async () => {
  const { load, picture, halves, cast, views, people, test } = setup();
  await load();
  picture();
  expect(halves.show.mock.calls.map(([at]) => at as number)).toEqual([0, 1]);
  expect(cast.scene.light).toHaveBeenLastCalledWith([0, 0]);
  expect(cast.scene.point.mock.calls).toEqual(
    people.map(({ person }, at) => [at, person, views[at], 0]),
  );
  expect(test.racers).toHaveLength(2);
});

it("on foot each racer sees their own car and the garage", async () => {
  const { load, start, step, picture, people, cast, garage, halves } = setup();
  await load();
  start.onStart();
  for (let at = 0; at < 12; at++) {
    picture();
    step(30);
  }
  for (const { play } of people) play.mode = { ground: "walk", flying: false };
  cast.nearOwn.mockImplementation(((at: number) => at === 1) as never);
  garage.offers.mockReturnValue(true);
  halves.show.mockClear();
  picture();
  expect(halves.show.mock.calls.map(([, { prompts }]) => prompts as unknown)).toEqual([
    ["garage"],
    ["enter", "garage"],
  ]);
});

it("both give up: their cars leave the road, and the results come", async () => {
  const { load, start, step, picture, keys, cast, results, halves } = setup();
  await load();
  start.onStart();
  for (let at = 0; at < 12; at++) {
    picture();
    step(30);
  }
  keys.key("red", "giveUp", true);
  keys.key("blue", "giveUp", true);
  halves.show.mockClear();
  step(600);
  expect(cast.leaveRoad.mock.calls).toEqual([[0], [1]]);
  expect(cast.endChase.mock.calls).toEqual([[0], [1]]);
  expect(results.open).toHaveBeenCalledOnce();
  // No picture has come since: the halves behind the results say how it ended all the same.
  const shown = halves.show.mock.calls as unknown as (readonly [number, HudState])[];
  expect(shown.map(([at, state]) => [at, state.racer.status])).toEqual([
    [0, "gaveUp"],
    [1, "gaveUp"],
  ]);
});

it("keeps the names and the times, and goes on from the results", () => {
  const { result, start, page } = setup();
  result.onName("小明", 250.5, "blue");
  expect(start.times()).toMatchObject([{ name: "小明", seconds: 250.5 }]);
  expect(result.times()).toEqual(start.times());
  expect(CITY_COURSE.id).not.toBe("");
  result.onAgain();
  result.onBack();
  expect(made.goTo.mock.calls).toEqual([
    [page, true],
    [page, false],
  ]);
});

it("the test view shows both cars, and puts one somewhere", async () => {
  const { load, people, test } = setup();
  await load();
  const [, blue] = people as [(typeof people)[number], (typeof people)[number]];
  blue.play.chase = {} as never;
  const pose = { x: 1, z: 2, heading: 3 };
  test.put(1, pose);
  expect(blue.driving.reset).toHaveBeenLastCalledWith(pose, 0);
  expect(blue.play.chase).toBeUndefined();
  test.put(1, pose, 9, 40);
  expect(blue.driving.reset).toHaveBeenLastCalledWith(pose, 9);
  expect(
    test.cars.map(({ health, wreck, seat, onStreet, boost }) => [
      ...[health, wreck, seat, onStreet, boost],
    ]),
  ).toEqual([
    [100, false, "car", true, false],
    [40, false, "car", true, false],
  ]);
});

it("the test view says what the police do with each racer", async () => {
  const { load, people, test, game } = setup();
  await load();
  expect(test.cars.map(({ chase, act }) => [chase, act])).toEqual([
    ["idle", undefined],
    ["idle", undefined],
  ]);
  const alarm = vi.fn();
  const arrest = { act: "beat" };
  game.police.of.mockReturnValue({ alarm, patrol: { phase: "caught" }, arrest, busy: true });
  test.alarm(1);
  expect(game.police.of).toHaveBeenLastCalledWith(people[1]?.person);
  expect(alarm).toHaveBeenCalledOnce();
  expect(test.cars[1]).toMatchObject({ chase: "caught", act: "beat" });
});
