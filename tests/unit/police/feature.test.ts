// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: what the browser tests see of the police cars, and the hook that rams one.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import type { TestView } from "../../../src/game/debug";
import { policeFeature } from "../../../src/police/feature";

const checks = vi.hoisted(() => vi.fn());
const bring = vi.hoisted(() => vi.fn());
vi.mock("../../../src/police/checks/feature", () => ({ speedChecks: checks }));
vi.mock("../../../src/police/tankOfficer", () => ({ bringTankOfficer: bring }));
afterEach(() => {
  vi.unstubAllGlobals();
  checks.mockClear();
});

function install(changes: object = {}, search = "") {
  vi.stubGlobal("location", { search });
  const add = vi.fn<TestView["add"]>();
  const patrol = {
    ...{ incidents: 0, wanted: 0, land: vi.fn() },
    places: [undefined, { x: 1 }, { x: 2, dead: true }] as readonly unknown[],
  };
  const police = { patrol: patrol as typeof patrol | undefined };
  const late = { add: vi.fn<(name: string, load: () => Promise<void>) => void>() };
  const game = { scenes: false, lanes: "lanes", police, late, view: { add }, ...changes };
  policeFeature(game as unknown as Game);
  return { game, add, late, patrol, police, seen: () => add.mock.lastCall?.[0].police };
}

describe("the police in the test view (REQ-061)", () => {
  it("shows the counts and each place, and nothing of them before the first incident", () => {
    const { patrol, police, seen } = install();
    expect(seen()).toMatchObject({ incidents: undefined, wanted: undefined });
    expect(seen()?.slots).toEqual(["empty", "car", "dead"]);
    Object.assign(patrol, { incidents: 2, wanted: 5 });
    expect(seen()).toMatchObject({ incidents: 2, wanted: 5 });
    patrol.places = [undefined, undefined];
    expect(seen()?.slots).toBeUndefined();
    police.patrol = undefined;
    expect([seen()?.incidents, seen()?.wanted, seen()?.slots]).toEqual([
      ...[undefined, undefined, undefined],
    ]);
  });

  it("rams a car only for a test that asks for it", () => {
    expect(install().seen()?.ram).toBeUndefined();
    const { patrol, police, seen } = install({}, "?teleport");
    seen()?.ram?.(3);
    expect(patrol.land).toHaveBeenCalledExactlyOnceWith(3, 5);
    police.patrol = undefined;
    seen()?.ram?.(3);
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

  it("brings the speed checks, and changes nothing in the scenes of the tests", () => {
    const { game } = install();
    expect(checks.mock.calls).toEqual([[game]]);
    expect(install({ scenes: true }).add).not.toHaveBeenCalled();
    expect(install({ lanes: undefined }).add).not.toHaveBeenCalled();
  });
});
