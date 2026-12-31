// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the race in the game: whose keys count when, what the two halves show, what stops for a pause,
// and who leaves the road.
import { describe, expect, it, vi } from "vitest";
import type { Course } from "../../../../src/modes/cityRace/course";
import { createRun, onStart, type RunHost } from "../../../../src/modes/cityRace/run";
import type { OwnId } from "../../../../src/input/keyTable";
import type { RaceSet } from "../../../../src/input/raceKeys";
import { flatPerson } from "../../players/people";

/** Two gates across a street along z; the start line is at z = 0. */
const COURSE: Course = {
  ...{ id: "test", laps: 1 },
  gates: [
    { x: 0, z: 0, heading: 0, width: 8, road: 6 },
    { x: 0, z: 50, heading: 0, width: 8, road: 6 },
  ],
};
const COUNTDOWN = 5 * 60 + 1;

function setup() {
  const held: Record<RaceSet, OwnId[]> = { red: [], blue: [] };
  const cars = [
    { id: 1, x: 0, z: 39 },
    { id: 2, x: 0, z: 41 },
  ];
  const traffic = { states: () => ({ cars }), removeCar: vi.fn() };
  const door = { press: vi.fn(() => true), offers: vi.fn(() => false) };
  const host = {
    keys: { held: (set: RaceSet) => held[set] },
    traffic: vi.fn<RunHost["traffic"]>(() => traffic),
    garage: vi.fn<RunHost["garage"]>(() => door),
    ...{ sound: vi.fn(), freeze: vi.fn(), leaveRoad: vi.fn(), done: vi.fn() },
    endChase: vi.fn(),
  };
  const people = [0, 1].map((id) => {
    const { person, play } = flatPerson(id);
    play.mode = { ground: "car", flying: false };
    play.session = { ...play.session, car: { ...play.car, x: id === 0 ? 1.5 : -1.5, z: -3 } };
    return {
      person,
      play,
      act: vi.spyOn(person.actions, "act"),
      taking: { offers: false },
      nearOwn: vi.fn(() => false),
    };
  });
  const [red, blue] = people as [(typeof people)[number], (typeof people)[number]];
  const run = createRun(
    COURSE,
    (["red", "blue"] as const).map((set, at) => {
      const { person, taking, nearOwn } = people[at] as (typeof people)[number];
      return { set, player: person, taking, nearOwn };
    }),
    host,
  );
  const steps = (count: number) => {
    for (let step = 0; step < count; step++) run.step();
  };
  const drive = ({ play }: (typeof people)[number], z: number, speed = 0) => {
    // Short enough for one step each: a jump crosses no gate.
    for (let way = Math.sign(z - play.car.z) * 5; play.car.z !== z;) {
      const next = Math.abs(z - play.car.z) <= 5 ? z : play.car.z + way;
      play.session = { ...play.session, car: { ...play.car, z: next, speed } };
      run.step();
    }
  };
  const begin = () => {
    run.start();
    steps(COUNTDOWN);
  };
  return { run, host, held, traffic, door, red, blue, steps, drive, begin };
}

describe("the place of the start", () => {
  it.each([
    [{ x: 0, z: 40 }, true],
    [{ x: 0, z: 40.1 }, false],
    [{ x: 0, z: -14 }, true],
    [{ x: 0, z: -14.1 }, false],
    [{ x: 7, z: 5 }, true],
    [{ x: 7.1, z: 5 }, false],
    [{ x: -7.1, z: 5 }, false],
  ])("%o: %s", (place, inside) => {
    expect(onStart(COURSE, place)).toBe(inside);
  });
  it("turns with the line", () => {
    const [gate] = COURSE.gates as [Course["gates"][number]];
    const course = { gates: [{ ...gate, heading: Math.PI / 2 }] };
    expect([onStart(course, { x: 39, z: 1 }), onStart(course, { x: 1, z: 39 })]).toEqual([
      ...[true, false],
    ]);
  });
});

describe("the way to START", () => {
  it("holds both, counts for both, and keeps the start free of traffic until then", () => {
    const { run, red, blue, steps, traffic, host } = setup();
    steps(1);
    expect(run.phase).toBe("grid");
    expect([red, blue].map(({ play }) => play.race?.holds)).toEqual([true, true]);
    expect(traffic.removeCar.mock.calls).toEqual([[1]]);
    run.start();
    steps(1);
    expect([run.phase, run.hud(0).big, run.hud(1).big]).toEqual(["countdown", 5, 5]);
    steps(COUNTDOWN - 2);
    expect([run.hud(0).big, red.play.race?.holds]).toEqual([1, true]);
    const removed = traffic.removeCar.mock.calls.length;
    expect(removed).toBe(COUNTDOWN);
    steps(1);
    expect(run.phase).toBe("running");
    steps(1);
    expect(traffic.removeCar).toHaveBeenCalledTimes(removed + 1);
    expect([red, blue].map(({ play }) => play.race?.holds)).toEqual([false, false]);
    expect(host.sound.mock.calls.flat()).toEqual([
      "count",
      "count",
      "count",
      "count",
      "count",
      "go",
    ]);
    // START stands in the picture for one second.
    expect([run.hud(0).big, run.seconds]).toEqual(["start", 1 / 60]);
    steps(60);
    expect(run.hud(0).big).toBeUndefined();
  });

  it("does not need the traffic, which may have an error", () => {
    const { host, steps, traffic } = setup();
    host.traffic.mockReturnValue(undefined);
    steps(1);
    expect(traffic.removeCar).not.toHaveBeenCalled();
  });

  it("reads the keys that are down at START, and none before", () => {
    const { run, red, blue, held, steps } = setup();
    run.key("red", "forward", true);
    held.red.push("forward");
    expect(red.act).not.toHaveBeenCalled();
    run.start();
    steps(COUNTDOWN);
    expect(red.act.mock.calls).toEqual([["forward", true]]);
    expect(blue.act).not.toHaveBeenCalled();
    run.key("blue", "boost", true);
    expect(blue.act.mock.calls).toEqual([
      ["boost", true],
      ["run", true],
    ]);
    run.key("red", "forward", false);
    expect(red.act).toHaveBeenLastCalledWith("forward", false);
  });
});

describe("a racer whom the police hold", () => {
  it("reads nothing about keys that do nothing now", () => {
    const { run, red, blue, begin } = setup();
    begin();
    expect(run.hud(0).prompts).toEqual(["leave"]);
    vi.spyOn(red.person, "held").mockReturnValue(true);
    expect([run.hud(0).prompts, run.hud(1).prompts]).toEqual([[], ["leave"]]);
    vi.spyOn(blue.person, "held").mockReturnValue(true);
    expect(run.hud(1).prompts).toEqual([]);
  });
});

describe("the desk of a racer", () => {
  it("lets no errand and no other race in", () => {
    const { red, begin } = setup();
    begin();
    const { race } = red.play;
    expect(race).toMatchObject({ running: true, offer: undefined });
    expect([race?.close(), race?.map]).toEqual([false, { starts: [], round: undefined }]);
  });

  it("opens the garage for who stands there on foot, and only while they race", () => {
    const { red, blue, begin, door, host, steps } = setup();
    steps(1);
    red.play.mode = blue.play.mode = { ground: "walk", flying: false };
    expect(red.play.race?.press()).toBe(true);
    expect(door.press).not.toHaveBeenCalled();
    begin();
    expect(blue.play.race?.press()).toBe(true);
    expect(door.press.mock.calls).toEqual([[blue.play.walker]]);
    red.play.mode = { ground: "car", flying: false };
    red.play.race?.press();
    expect(door.press).toHaveBeenCalledOnce();
    host.garage.mockReturnValue(undefined);
    expect(blue.play.race?.press()).toBe(true);
  });
});

describe("the race", () => {
  it("credits a gate to who crosses it, and shows it in their half only", () => {
    const { run, red, begin, drive, host } = setup();
    begin();
    host.sound.mockClear();
    drive(red, 2);
    expect(run.racers.map(({ next }) => next)).toEqual([1, 0]);
    expect([run.hud(0).begun, run.hud(1).begun]).toEqual([true, false]);
    expect(run.hud(0)).toMatchObject({ laps: 1, checkpoints: 1, waiting: false });
    expect(host.sound.mock.calls).toEqual([["gate"]]);
  });

  it("goes on for the runner-up; both leave the road, and then come the results", () => {
    const { run, red, blue, begin, drive, host, steps, held } = setup();
    begin();
    const clear = vi.spyOn(red.person.actions, "clear");
    for (const z of [2, 52, -2]) drive(red, z);
    expect(run.racers[0]).toMatchObject({ status: "finished", laps: 1, next: undefined });
    expect(clear).toHaveBeenCalledOnce();
    expect(host.sound).toHaveBeenLastCalledWith("finish");
    // Nobody chases who has finished; the other one is still wanted.
    expect(host.endChase.mock.calls).toEqual([[0]]);
    expect([run.hud(0).waiting, run.hud(1).waiting, run.hud(0).prompts]).toEqual([true, false, []]);
    // Their keys do nothing any more, and the vehicle brakes.
    red.act.mockClear();
    run.key("red", "forward", true);
    expect(red.act).not.toHaveBeenCalled();
    expect([red.play.race?.holds, blue.play.race?.holds]).toEqual([true, false]);
    steps(89);
    expect(host.leaveRoad).not.toHaveBeenCalled();
    steps(1);
    expect(host.leaveRoad.mock.calls).toEqual([[0]]);
    steps(100);
    expect(host.leaveRoad).toHaveBeenCalledOnce();
    // Blue gives up: the key is held for three seconds.
    held.blue.push("giveUp");
    run.key("blue", "giveUp", true);
    steps(90);
    expect(run.hud(1).racer.givingUp).toBeCloseTo(0.5, 9);
    run.key("blue", "giveUp", false);
    steps(1);
    expect(run.hud(1).racer.givingUp).toBe(0);
    run.key("blue", "giveUp", true);
    blue.play.mode = { ground: "walk", flying: false };
    host.sound.mockClear();
    steps(180);
    expect(run.phase).toBe("results");
    expect(host.sound).not.toHaveBeenCalled();
    expect(host.done.mock.calls).toEqual([
      [
        [
          { racer: 0, place: 1, seconds: run.racers[0]?.seconds },
          { racer: 1, place: undefined, seconds: undefined },
        ],
      ],
    ]);
    // The police leave them too, also on foot, and there is no vehicle in the way.
    expect(host.endChase.mock.calls).toEqual([[0], [1]]);
    steps(200);
    expect(host.leaveRoad).toHaveBeenCalledOnce();
    expect([run.hud(0).waiting, run.hud(0).big]).toEqual([false, undefined]);
  });
});

it("both over the line at the same moment share the first place", () => {
  const { run, red, blue, begin, steps, host } = setup();
  begin();
  for (const z of [1, 4, 25, 49, 51, 30, 1, -1, 1]) {
    for (const { play } of [red, blue]) play.session = { ...play.session, car: { ...play.car, z } };
    steps(1);
  }
  const { seconds } = run.racers[0] ?? {};
  expect(seconds).toBeGreaterThan(0);
  expect(host.done.mock.calls).toEqual([[[0, 1].map((racer) => ({ racer, place: 1, seconds }))]]);
});

describe("the pause", () => {
  it("stops the city for both, and goes on with what is held", () => {
    const { run, red, begin, host, held, steps } = setup();
    expect(run.pause()).toBe(false);
    expect(host.freeze).not.toHaveBeenCalled();
    begin();
    const clear = vi.spyOn(red.person.actions, "clear");
    run.key("red", "giveUp", true);
    expect(run.pause()).toBe(true);
    expect([run.phase, run.hud(0).big, run.hud(1).big]).toEqual(["paused", "paused", "paused"]);
    expect(host.freeze.mock.calls).toEqual([[true]]);
    expect(clear).toHaveBeenCalledOnce();
    red.act.mockClear();
    held.red.push("left");
    run.key("red", "left", true);
    expect(red.act).not.toHaveBeenCalled();
    expect(run.pause()).toBe(true);
    expect(host.freeze.mock.calls).toEqual([[true], [false]]);
    expect(red.act.mock.calls).toEqual([["left", true]]);
    // The key to give up has to be pressed anew.
    steps(200);
    expect(run.racers[0]?.status).toBe("racing");
  });

  it("gives no key back to who has given up", () => {
    const { run, red, blue, begin, held, steps } = setup();
    begin();
    run.key("red", "giveUp", true);
    steps(181);
    expect(run.racers.map(({ status }) => status)).toEqual(["gaveUp", "racing"]);
    held.red.push("forward");
    held.blue.push("forward");
    run.pause();
    red.act.mockClear();
    run.pause();
    expect([red.act.mock.calls, blue.act.mock.calls]).toEqual([[], [["forward", true]]]);
  });

  it("comes by itself when the window loses the focus, and does not end by that", () => {
    const { run, begin, host } = setup();
    run.lost();
    expect([run.phase, host.freeze.mock.calls]).toEqual(["grid", []]);
    begin();
    run.lost();
    run.lost();
    expect(run.phase).toBe("paused");
    expect(host.freeze.mock.calls).toEqual([[true], [true]]);
  });
});

describe("what a half says", () => {
  it("shows the vehicle: its speed, its health and its charge", () => {
    const { run, red, begin } = setup();
    begin();
    const reading = { share: 0.4, state: "active" } as const;
    red.play.session = { ...red.play.session, car: { ...red.play.car, speed: -10 } };
    red.play.boost = { gas: false, reading, step: (_car, input) => input };
    expect(run.hud(0).vehicle).toEqual({ speed: 36, health: 100, boost: reading });
    expect(run.hud(1).vehicle).toEqual({ speed: 0, health: 100, boost: undefined });
    // The gun of a tank loads (REQ-097).
    red.person.gauges.add("reload", () => ({ share: 0.2, state: "busy" }));
    expect(run.hud(0).vehicle?.reload?.share).toBe(0.2);
    expect(run.hud(1).vehicle?.reload).toBeUndefined();
    red.play.session = { ...red.play.session, wreck: 0 };
    expect(run.hud(0).vehicle).toBeUndefined();
    red.play.session = { ...red.play.session, wreck: undefined };
    red.play.mode = { ground: "walk", flying: false };
    expect(run.hud(0).vehicle).toBeUndefined();
  });

  it("says how to get out while the vehicle stands, and what is near on foot", () => {
    const { run, red, begin, door, host } = setup();
    const { play, taking, nearOwn } = red;
    expect(run.hud(0).prompts).toEqual([]);
    begin();
    expect(run.hud(0).prompts).toEqual(["leave"]);
    play.session = { ...play.session, car: { ...play.car, speed: 0.5 } };
    expect(run.hud(0).prompts).toEqual([]);
    play.mode = { ground: "walk", flying: false };
    expect(run.hud(0).prompts).toEqual([]);
    taking.offers = true;
    door.offers.mockReturnValue(true);
    expect(run.hud(0).prompts).toEqual(["enter", "garage"]);
    taking.offers = false;
    host.garage.mockReturnValue(undefined);
    expect(run.hud(0).prompts).toEqual([]);
    nearOwn.mockReturnValue(true);
    expect(run.hud(0).prompts).toEqual(["enter"]);
  });

  it("turns the camera after who walks, for there is no mouse", () => {
    const { red, blue, begin, steps } = setup();
    expect(red.play.orbit).toMatchObject({ pitch: 0.12, distance: 6.5 });
    begin();
    red.play.mode = { ground: "walk", flying: false };
    red.play.orbit = { ...red.play.orbit, yaw: 0 };
    red.play.walker = { ...red.play.walker, heading: 1, speed: 0 };
    steps(1);
    expect(red.play.orbit.yaw).toBe(0);
    red.play.walker = { ...red.play.walker, speed: 1.5 };
    steps(1);
    expect(red.play.orbit.yaw).toBeCloseTo((1.8 * Math.sin(1)) / 60, 9);
    steps(300);
    expect(red.play.orbit.yaw).toBeCloseTo(1, 2);
    expect(blue.play.orbit.yaw).toBe(0);
  });
});
