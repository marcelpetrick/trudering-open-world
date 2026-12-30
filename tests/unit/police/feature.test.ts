// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: what the browser tests see of the police cars, and the hook that rams one.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import type { TestView } from "../../../src/game/debug";
import { policeFeature, quizOf } from "../../../src/police/feature";
import { fakePlayer, lawOf } from "../game/players";

const checks = vi.hoisted(() => vi.fn());
const bring = vi.hoisted(() => vi.fn());
vi.mock("../../../src/police/checks/feature", () => ({ speedChecks: checks }));
vi.mock("../../../src/police/tankOfficer", () => ({ bringTankOfficer: bring }));
const ask = vi.hoisted(() => vi.fn());
vi.mock("../../../src/police/quizScene", () => ({ bringQuiz: ask }));
afterEach(() => {
  vi.unstubAllGlobals();
  checks.mockClear();
});

function install(changes: object = {}, search = "") {
  vi.stubGlobal("location", { search });
  // As in a browser test: no question after a catch.
  vi.stubGlobal("navigator", { webdriver: true });
  const add = vi.fn<TestView["add"]>();
  const patrol = {
    ...{ incidents: 0, wanted: 0, land: vi.fn() },
    places: [undefined, { x: 1 }, { x: 2, dead: true }] as readonly unknown[],
  };
  const now: { patrol: typeof patrol | undefined } = { patrol };
  const police = lawOf({
    ...{ atTank: undefined, land: patrol.land },
    get patrol() {
      return now.patrol;
    },
    get places(): readonly unknown[] {
      return now.patrol?.places ?? [];
    },
    // The car with the number 3 stands there.
    boxes: [undefined, undefined, undefined, { x: 5, z: 6 }] as unknown[],
  });
  const late = { add: vi.fn<(name: string, load: () => Promise<void>) => void>() };
  const place = () => ({ x: 0, z: 0 });
  const players = [fakePlayer(0, { place })];
  const game = { scenes: false, lanes: "lanes", police, players, late, view: { add }, ...changes };
  policeFeature(game as unknown as Game);
  return { game, add, late, now, patrol, police, seen: () => add.mock.lastCall?.[0].police };
}

describe("the police in the test view (REQ-061)", () => {
  it("shows the counts and each place, and nothing of them before the first incident", () => {
    const { now, patrol, seen } = install();
    expect(seen()).toMatchObject({ incidents: undefined, wanted: undefined });
    expect(seen()?.slots).toEqual(["empty", "car", "dead"]);
    Object.assign(patrol, { incidents: 2, wanted: 5 });
    expect(seen()).toMatchObject({ incidents: 2, wanted: 5 });
    patrol.places = [undefined, undefined];
    expect(seen()?.slots).toBeUndefined();
    now.patrol = undefined;
    expect([seen()?.incidents, seen()?.wanted, seen()?.slots]).toEqual([
      ...[undefined, undefined, undefined],
    ]);
  });

  it("rams a car only for a test that asks for it", () => {
    expect(install().seen()?.ram).toBeUndefined();
    const { patrol, seen } = install({}, "?teleport");
    seen()?.ram?.(3);
    expect(patrol.land).toHaveBeenCalledExactlyOnceWith(3, 5);
    // Nothing is there.
    seen()?.ram?.(4);
    expect(patrol.land).toHaveBeenCalledOnce();
  });

  it("shows where the officer at a tank is (REQ-095)", () => {
    const { police, seen } = install();
    expect(seen()?.tank).toBeUndefined();
    Object.assign(police, { atTank: "run" });
    expect(seen()?.tank).toBe("run");
  });

  it("brings the officer at a tank after the first picture", async () => {
    const { game, late } = install();
    expect(late.add).toHaveBeenCalledOnce();
    expect(late.add.mock.lastCall?.[0]).toBe("officer at the tank");
    expect(bring).not.toHaveBeenCalled();
    await late.add.mock.lastCall?.[1]();
    expect(bring.mock.calls).toEqual([[game]]);
    expect(install({ scenes: true }).late.add).not.toHaveBeenCalled();
  });

  it("brings the question after a catch late, in a browser test only on demand (REQ-100)", async () => {
    expect(quizOf("", false)).toEqual({});
    expect(quizOf("?teleport", true)).toBeUndefined();
    expect(quizOf("?quiz=1", true)).toBeUndefined();
    expect(quizOf("?teleport&quiz=6x7", true)).toEqual({ first: { a: 6, b: 7 } });
    const { game, late } = install({}, "?quiz=6x7");
    expect(late.add.mock.calls.map(([name]) => name)).toEqual([
      ...["officer at the tank", "question after a catch"],
    ]);
    await late.add.mock.lastCall?.[1]();
    expect(ask.mock.calls).toEqual([[game, expect.any(Number), { a: 6, b: 7 }]]);
  });

  it("brings the speed checks, and changes nothing in the scenes of the tests", () => {
    const { game } = install();
    expect(checks.mock.calls).toEqual([[game]]);
    expect(install({ scenes: true }).add).not.toHaveBeenCalled();
    expect(install({ lanes: undefined }).add).not.toHaveBeenCalled();
  });
});
