// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094: the rules of a speed check, on straight test streets.
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../../src/car/collision";
import type { ChasePhase } from "../../../../src/police/chase";
import {
  CHECK,
  createChecks,
  type CheckNews,
  type ChecksWorld,
  type Driven,
  type Motorist,
} from "../../../../src/police/checks/checks";
import { chooseSites, type CheckSite } from "../../../../src/police/checks/sites";
import { apart, type Spot } from "../../../../src/police/footpath";
import type { Solid } from "../../../../src/police/space";
import { createRng } from "../../../../src/rng";
import { flashOpacity } from "../../../../src/street/speedTrap";
import { graphOf, lane } from "../../npc/fixtures";
import { ALONE, newsOfOne, viewOfOne, type LoneView } from "../alone";
import { car, wall } from "../street";

type LoneNews = Omit<CheckNews, "who">;

const AWAY = { x: 0, z: 9000 };
const START = { x: 0, z: -100 };
const open = createCarCollisionGrid([]);

/** One lane to +z, so its right side is -x; the speed checks of a session there. */
function game({ kmh = 50, length = 200, changes = {} } = {}) {
  const points = [
    [0, 0],
    [0, length],
  ] as const;
  const world: ChecksWorld = {
    graph: graphOf([lane(points, kmh, [], { to: 0 })]),
    ...{ grid: () => open, contains: () => true, busStops: [], parked: [] },
    ...{ free: () => true, heightAt: () => 3 },
    ...changes,
  };
  const checks = createChecks(world, createRng(1), START);
  const base: LoneView = {
    ...{ driven: undefined, vehicles: () => [], people: () => [] },
    ...{ phase: "idle", eye: AWAY, canSee: () => true, hasPlace: true },
  };
  const step = (now: Partial<LoneView> = {}) =>
    newsOfOne(checks.step(viewOfOne({ ...base, ...now })));
  const run = (count: number, now: Partial<LoneView> = {}) =>
    Array.from({ length: count }, () => step(now)).filter((news) => news !== undefined);
  while (!checks.ready) step();
  const site = checks.sites[0] as CheckSite;
  /** The game's camera so far from the gate, behind it. */
  const eye = (away: number): Spot => ({ x: 0, z: site.z + away });
  return { world, checks, step, run, site, eye };
}

/** The same with the player near, and the check open. */
function opened(options: Parameters<typeof game>[0] = {}) {
  const made = game(options);
  const near = { eye: made.eye(210) };
  made.step(near);
  /**
   * The player drives through the gate from `from` to `to` metres behind it, `x` metres to the left
   * of the middle of the lane. `after` hears of each step.
   */
  const drive = (
    speedKmh: number,
    {
      from = -3,
      to = 3,
      x = 0,
      phase = "idle",
    }: { from?: number; to?: number; x?: number; phase?: ChasePhase } = {},
  ): LoneNews[] => {
    const speed = speedKmh / 3.6;
    const way = Math.sign(to - from);
    const news: LoneNews[] = [];
    for (let z = from; (to - z) * way > 0; z += (way * speed) / 60) {
      const before = made.site.z + z;
      const driven: Driven = {
        ...car(x, before + (way * speed) / 60, { heading: way > 0 ? 0 : Math.PI, speed }),
        from: { x, z: before, speed },
      };
      const heard = made.step({ ...near, phase, driven });
      if (heard) news.push(heard);
    }
    return news;
  };
  return { ...made, near, drive };
}
const tickets = (news: readonly LoneNews[]) => news.map(({ ticket }) => ticket);

describe("the search for the places (REQ-073, REQ-094)", () => {
  it("does one step of the search in each step of the game, then has the same places", () => {
    const { world } = game();
    const search = chooseSites(world, createRng(1), START);
    let turns = 1;
    let result = search.next();
    for (; !result.done; result = search.next()) turns += 1;
    const checks = createChecks(world, createRng(1), START);
    const view = viewOfOne({
      ...{ driven: undefined, vehicles: () => [], people: () => [] },
      ...{ phase: "idle", eye: { x: 0, z: 0 }, canSee: () => false, hasPlace: true },
    });
    for (let i = 1; i < turns; i++) checks.step(view);
    // The player is near all the time, but without places nothing opens.
    expect([checks.ready, checks.sites, checks.live]).toEqual([false, [], undefined]);
    checks.step(view);
    expect(checks.ready).toBe(true);
    expect(checks.sites).toEqual(result.value);
    expect(checks.sites).toHaveLength(1);
  });
});

describe("when a speed check opens (REQ-094)", () => {
  it("is nearer than 250 m, and goes farther away than 260 m", () => {
    const { checks, step, eye, site } = game();
    step({ eye: eye(250.1) });
    expect(checks.live).toBeUndefined();
    step({ eye: eye(249.9) });
    expect(checks.live).toEqual({ site, index: 0, state: "open" });
    step({ eye: eye(259.9) });
    expect(checks.live?.state).toBe("open");
    step({ eye: eye(260.1) });
    expect([checks.live, checks.car, checks.draw(1)]).toEqual([undefined, undefined, undefined]);
  });

  it("waits while a dead police car has the place of its patrol car, and an open one stays", () => {
    const { checks, step, eye } = game();
    step({ eye: eye(210), hasPlace: false });
    expect([checks.live, checks.car]).toEqual([undefined, undefined]);
    step({ eye: eye(210) });
    expect(checks.live?.state).toBe("open");
    step({ eye: eye(210), hasPlace: false });
    expect(checks.live?.state).toBe("open");
  });

  it("does not appear in view nearer than 200 m, nor beside the player at all", () => {
    const at = (away: number, canSee: boolean) => {
      const { checks, step, eye } = game();
      step({ eye: eye(away), canSee: () => canSee });
      return checks.live !== undefined;
    };
    expect([at(200.1, true), at(199.9, true)]).toEqual([true, false]);
    expect([at(199.9, false), at(60.1, false), at(59.9, false)]).toEqual([true, true, false]);
  });

  it("asks for the camera, the officer and the car, whether the player sees one of them", () => {
    const { site } = game();
    for (const spot of [site.camera, site.officer, { x: -2.8, z: site.z - 14 }]) {
      const { checks, step, eye } = game();
      step({ eye: eye(100), canSee: (x, z) => apart(spot, { x, z }) < 0.1 });
      expect(checks.live).toBeUndefined();
    }
  });

  it("waits while a chase runs, and while something stands there now", () => {
    for (const phase of ["chasing", "caught", "leaving"] as const) {
      const { checks, step, eye } = game();
      step({ eye: eye(210), phase });
      expect(checks.live, phase).toBeUndefined();
    }
    const { checks, step, eye, site } = game();
    const now = { eye: eye(210) };
    step({ ...now, vehicles: () => [car(-2.8, site.z - 14)] });
    step({ ...now, people: () => [site.camera] });
    step({ ...now, driven: { ...car(-2.8, site.z - 14), from: { x: 0, z: 0, speed: 0 } } });
    expect(checks.live).toBeUndefined();
    step(now);
    expect(checks.live?.state).toBe("open");
    // A wall that came after the choice of the places.
    let grid = open;
    const walled = game({ changes: { grid: () => grid } });
    const { z } = walled.site;
    grid = createCarCollisionGrid([wall(-3, -2, z - 1, z + 1)]);
    walled.step({ eye: walled.eye(210) });
    expect(walled.checks.live).toBeUndefined();
  });

  it("asks for the vehicles and the people only when it needs them", () => {
    const { step, eye } = game();
    const [vehicles, people] = [vi.fn(() => []), vi.fn(() => [])];
    step({ vehicles, people });
    expect([vehicles.mock.calls.length, people.mock.calls.length]).toEqual([0, 0]);
    step({ vehicles, people, eye: eye(210) });
    expect([vehicles.mock.calls.length, people.mock.calls.length]).toEqual([1, 1]);
    step({ vehicles, people, eye: eye(210) });
    expect([vehicles.mock.calls.length, people.mock.calls.length]).toEqual([2, 1]);
  });

  it("has the patrol car beside its lane, 14 m before the gate, and an officer who looks at the traffic", () => {
    const { checks, site } = opened();
    expect(checks.car).toMatchObject({ y: 3, heading: 0, speed: 0 });
    expect(checks.car?.x).toBeCloseTo(-2.8, 9);
    expect(checks.car?.z).toBeCloseTo(site.z - 14, 9);
    const frame = checks.draw(1);
    expect(frame?.officer).toMatchObject({ ...site.officer, y: 3, shown: true, dizzy: false });
    expect(Math.cos(frame?.officer.heading ?? 0)).toBeCloseTo(-1, 6);
    expect(frame?.camera).toMatchObject({ ...site.camera, y: 3, facing: site.facing, fall: 0 });
    expect(frame?.lamp).toBe(false);
  });
});

describe("the measured speed (REQ-022, REQ-094)", () => {
  it("is the rounded one of the dial, without a tolerance", () => {
    const at = (limit: number, kmh: number) => tickets(opened({ kmh: limit }).drive(kmh));
    for (const limit of [30, 50]) {
      expect(at(limit, limit - 10)).toEqual([]);
      expect(at(limit, limit)).toEqual([]);
      // The dial still shows the limit.
      expect(at(limit, limit + 0.4)).toEqual([]);
      expect(at(limit, limit + 0.6)).toEqual([{ kmh: limit + 1, limit, site: 0 }]);
    }
    expect(at(50, 87.4)).toEqual([{ kmh: 87, limit: 50, site: 0 }]);
  });

  it("counts in both directions, up to 10 m beside the middle of the lane", () => {
    const back = { from: 3, to: -3, x: 3 };
    expect(tickets(opened().drive(60, back))).toEqual([{ kmh: 60, limit: 50, site: 0 }]);
    expect(opened().drive(50, back)).toEqual([]);
    expect(opened().drive(60, { x: 9.9 })).toHaveLength(1);
    expect(opened().drive(60, { x: 10.1 })).toEqual([]);
  });

  it("gives one ticket for a pass, also to those who turn, stand or wait there", () => {
    const { drive, run, near, checks } = opened();
    expect(drive(60)).toHaveLength(1);
    run(400, near);
    // Back and forth within 30 m, long after the pause of 3 s.
    expect([drive(60, { from: 20, to: -20 }), drive(60, { from: -20, to: 20 })]).toEqual([[], []]);
    // Without a chase the check stays, and the next pass counts again.
    expect(checks.live?.state).toBe("open");
    drive(60, { from: 20, to: 35 });
    expect(drive(60, { from: 35, to: -3 })).toHaveLength(1);
  });

  it("does not take a slow pass for the ticket of the fast one that follows", () => {
    const { drive } = opened();
    expect(drive(50.3, { from: -3, to: 10 })).toEqual([]);
    expect(tickets(drive(70, { from: 10, to: -3 }))).toEqual([{ kmh: 70, limit: 50, site: 0 }]);
  });

  it("does not measure who does not drive, nor a jump over the gate", () => {
    const { step, near, site } = opened();
    const speed = 30;
    const over = (by: number): Driven => ({
      ...car(0, site.z + by / 2, { speed }),
      from: { x: 0, z: site.z - by / 2, speed },
    });
    expect(step(near)).toBeUndefined();
    expect(step({ ...near, driven: over(20.1) })).toBeUndefined();
    expect(step({ ...near, driven: over(19.9) })?.ticket?.kmh).toBe(108);
  });
});

describe("the flash (REQ-022, REQ-094)", () => {
  it("is on the screen for 0.4 s and in the lamp for 0.1 s", () => {
    const { checks, drive, run, near } = opened();
    expect(checks.flash(ALONE)).toBe(0);
    // The drive ends in the step after the gate.
    expect(drive(60, { from: -0.1, to: 0.1 })).toHaveLength(1);
    expect(checks.flash(ALONE)).toBe(flashOpacity(0));
    expect(checks.flash(ALONE, true)).toBeCloseTo(0.25, 9);
    expect(checks.draw(1)?.lamp).toBe(true);
    run(5, near);
    expect(checks.draw(1)?.lamp).toBe(true);
    run(1, near);
    expect(checks.draw(1)?.lamp).toBe(false);
    run(6, near);
    expect(checks.flash(ALONE)).toBeCloseTo(flashOpacity(200), 9);
    run(12, near);
    expect(checks.flash(ALONE)).toBe(0);
  });
});

describe("REQ-104 a speed check for two players", () => {
  /** Red and blue, each with a camera so far behind the gate; `turned` has blue first in the list. */
  function pair({ red = 210, blue = 5000, turned = false } = {}) {
    const made = game();
    const [RED, BLUE] = [{ ...ALONE }, { ...ALONE }];
    const step = (now: { red?: Partial<Motorist>; blue?: Partial<Motorist> } = {}, seen = true) => {
      const players = [
        { who: RED, driven: undefined, phase: "idle", eye: made.eye(red), ...now.red },
        { who: BLUE, driven: undefined, phase: "idle", eye: made.eye(blue), ...now.blue },
      ] as const;
      return made.checks.step({
        players: turned ? players.toReversed() : players,
        ...{ vehicles: () => [], people: () => [], hasPlace: true, canSee: () => seen },
      });
    };
    /** In the middle of the gate at so many km/h. */
    const over = (kmh: number): Driven => ({
      ...car(0, made.site.z + 0.1, { speed: kmh / 3.6 }),
      from: { x: 0, z: made.site.z - 0.1, speed: kmh / 3.6 },
    });
    return { ...made, RED, BLUE, step, over };
  }

  it.each([false, true])("opens near one of them, but in nobody's sight (turned %s)", (turned) => {
    const { checks, step } = pair({ turned });
    step();
    expect(checks.live?.state).toBe("open");
    const close = pair({ blue: 150, turned });
    close.step();
    expect(close.checks.live).toBeUndefined();
    close.step({}, false);
    expect(close.checks.live?.state).toBe("open");
  });

  it("opens for whom nobody chases, and goes when both have gone", () => {
    const { checks, step, eye } = pair();
    step({ red: { phase: "chasing" } });
    expect(checks.live).toBeUndefined();
    step({ red: { phase: "chasing" }, blue: { eye: eye(240) } });
    expect(checks.live).toBeDefined();
    step({ red: { eye: eye(261) }, blue: { eye: eye(259) } });
    expect(checks.live).toBeDefined();
    step({ red: { eye: eye(261) }, blue: { eye: eye(261) } });
    expect(checks.live).toBeUndefined();
  });

  it.each([false, true])("measures each one on their own (turned %s)", (turned) => {
    const { checks, step, over, RED, BLUE } = pair({ turned });
    step();
    const news = step({ red: { driven: over(60) }, blue: { driven: over(80) } });
    expect(news).toHaveLength(2);
    expect(news.find(({ who }) => who === RED)?.ticket?.kmh).toBe(60);
    expect(news.find(({ who }) => who === BLUE)?.ticket?.kmh).toBe(80);
    for (let i = 0; i < 60; i++) step();
    // Red had a ticket a moment ago, and this one is for blue only.
    const later = pair({ turned });
    later.step();
    expect(later.step({ blue: { driven: later.over(70) } })).toMatchObject([
      { who: later.BLUE, felled: false },
    ]);
    expect([later.checks.flash(later.RED), later.checks.flash(later.BLUE)]).toEqual([
      0,
      flashOpacity(0),
    ]);
    expect(later.checks.draw(1)?.lamp).toBe(true);
    expect(checks.flash(RED)).toBe(0);
  });

  it("does not measure who is chased already, while the other one is far from their police", () => {
    const { step, over, RED } = pair();
    step();
    const chased = { driven: over(90), phase: "chasing" } as const;
    expect(step({ red: { driven: over(60) }, blue: chased })).toMatchObject([{ who: RED }]);
  });

  it("knows whose vehicle has knocked the camera over", () => {
    const { step, site, BLUE, over } = pair();
    step();
    const driven = { ...over(20), x: -2.6 };
    expect(site.camera.x).toBeCloseTo(-2.6, 1);
    expect(step({ blue: { driven } })).toEqual([{ who: BLUE, ticket: undefined, felled: true }]);
  });
});

describe("the chase after a ticket (REQ-094)", () => {
  it("leaves the check as it is while the player allows no chases", () => {
    const { checks, drive, run, near } = opened();
    expect(drive(60)).toHaveLength(1);
    run(600, near);
    expect(checks.live?.state).toBe("open");
    expect(checks.car).toBeDefined();
  });

  it("takes the parked car over where it stands, once", () => {
    const { checks, site, step, near } = opened();
    const pose = checks.car;
    expect(checks.takeCar()).toEqual({ pose, at: site.car, shift: -2.8 });
    expect([checks.car, checks.takeCar()]).toEqual([undefined, undefined]);
    step({ ...near, phase: "chasing" });
    // The officer stays.
    expect(checks.live?.state).toBe("chasing");
    expect(checks.draw(1)?.officer.shown).toBe(true);
    expect(game().checks.takeCar()).toBeUndefined();
  });

  it("measures nobody while it runs", () => {
    const { checks, drive } = opened();
    expect(drive(90, { phase: "chasing" })).toEqual([]);
    expect([checks.live?.state, checks.flash(ALONE)]).toEqual(["chasing", 0]);
    // Nor after it, until the check has gone.
    expect(drive(90, { from: 3, to: -3 })).toEqual([]);
  });

  it("goes when the chase is over and nobody has looked for 2 s", () => {
    const { checks, run, eye, near } = opened();
    const unseen = { eye: eye(100), canSee: () => false };
    run(1, { ...near, phase: "chasing" });
    run(300, { ...unseen, phase: "leaving" });
    expect(checks.live?.state).toBe("chasing");
    run(1, near);
    run(119, unseen);
    run(1, near);
    run(119, unseen);
    expect(checks.live?.state).toBe("chasing");
    run(1, unseen);
    expect(checks.live).toBeUndefined();
  });

  it("comes back, after the player has gone away from it", () => {
    const { checks, run, eye, near } = opened();
    const unseen = { eye: eye(100), canSee: () => false };
    run(1, { ...near, phase: "chasing" });
    run(120, unseen);
    expect(checks.live).toBeUndefined();
    run(100, unseen);
    run(1, { eye: eye(259.9) });
    run(1, near);
    expect(checks.live).toBeUndefined();
    run(1, { eye: eye(260.1) });
    run(1, near);
    expect(checks.live?.state).toBe("open");
    expect(checks.car).toBeDefined();
  });

  it("goes in a chase as well when the player is far away", () => {
    const { checks, step, eye, near } = opened();
    step({ ...near, phase: "chasing" });
    step({ eye: eye(260.1), phase: "chasing" });
    expect(checks.live).toBeUndefined();
  });
});

describe("the speed camera on its tripod (REQ-094)", () => {
  /** A vehicle whose front is `gap` metres before the middle of the camera. */
  const before = ({ camera }: CheckSite, gap: number, changes: Partial<Solid> = {}) =>
    car(camera.x, camera.z - 2 - gap, { speed: 5, ...changes });

  it("falls the way the vehicle goes that touches it", () => {
    const { checks, step, run, site, near } = opened();
    expect(step({ ...near, vehicles: () => [before(site, 0.36)] })).toBeUndefined();
    expect(checks.live?.state).toBe("open");
    // Traffic did it, so it is no news for the player.
    expect(step({ ...near, vehicles: () => [before(site, 0.34)] })).toBeUndefined();
    expect(checks.live?.state).toBe("broken");
    expect(checks.draw(1)?.camera).toMatchObject({ fall: 0, fallsTo: 0 });
    run(12, near);
    expect(checks.draw(1)?.camera.fall).toBeCloseTo(0.5, 9);
    expect(checks.draw(0)?.camera.fall).toBeLessThan(0.5);
    run(12, near);
    expect(checks.draw(1)?.camera.fall).toBe(1);
    // The patrol car and the officer stay.
    expect(checks.car).toBeDefined();
  });

  it("falls backwards before a vehicle that backs off", () => {
    const { checks, step, site, near } = opened();
    step({ ...near, vehicles: () => [before(site, 0.3, { heading: Math.PI, speed: -5 })] });
    expect(Math.cos(checks.draw(1)?.camera.fallsTo ?? NaN)).toBeCloseTo(1, 9);
  });

  it("is a hit of the player once, and measures nobody any more", () => {
    const { checks, step, drive, run, site, near } = opened();
    const { x, z } = site.camera;
    const driven = { ...before(site, 0.3), from: { x, z: z - 3, speed: 5 } };
    expect(step({ ...near, driven })).toEqual({ ticket: undefined, felled: true });
    expect(step({ ...near, driven })).toBeUndefined();
    expect(drive(90)).toEqual([]);
    run(120, { ...near, canSee: () => false });
    expect(checks.live).toBeUndefined();
  });

  it("stays broken in a chase", () => {
    const { checks, step, site, near } = opened();
    step({ ...near, vehicles: () => [before(site, 0.3)] });
    step({ ...near, phase: "chasing" });
    expect(checks.live?.state).toBe("broken");
  });
});

describe("the officer of a check (REQ-094)", () => {
  it("talks into the radio for 3 s after a ticket, and all the time in a chase", () => {
    const { checks, drive, run, near } = opened();
    const elbow = () => checks.draw(1)?.officer.pose.arms[0].elbow ?? NaN;
    const down = elbow();
    expect(down).toBeLessThan(1);
    drive(60, { from: -0.1, to: 0.1 });
    run(60, near);
    expect(elbow()).toBeGreaterThan(1.8);
    run(180, near);
    expect(elbow()).toBeCloseTo(down, 1);
    run(600, { ...near, phase: "chasing" });
    expect(elbow()).toBeGreaterThan(1.8);
  });
});

describe("the end of a session or a restart (REQ-080, REQ-094)", () => {
  it("closes the check and keeps the places", () => {
    const { checks, drive, run, near, step } = opened();
    const { sites } = checks;
    drive(60, { from: -0.1, to: 0.1 });
    run(1, { ...near, phase: "chasing" });
    checks.clear();
    expect([checks.live, checks.car, checks.draw(1)]).toEqual([undefined, undefined, undefined]);
    expect(checks.flash(ALONE)).toBe(0);
    expect(checks.sites).toBe(sites);
    step(near);
    expect(checks.live?.state).toBe("open");
  });

  it("forgets which checks have ended", () => {
    const { checks, run, near, step, eye } = opened();
    run(1, { ...near, phase: "chasing" });
    run(120, { eye: eye(100), canSee: () => false });
    checks.clear();
    step(near);
    expect(checks.live?.state).toBe("open");
  });
});

it("a session has one open check at most, the one near the player", () => {
  const { checks, step } = game({ length: 1500 });
  expect(checks.sites.length).toBeGreaterThan(1);
  for (const [index, { x, z }] of checks.sites.entries()) {
    step({ eye: { x, z: z + 210 } });
    // The check before has gone in this step or the next one opens now.
    step({ eye: { x, z: z + 210 } });
    expect(checks.live?.index).toBe(index);
  }
  expect(CHECK.closes).toBeGreaterThan(CHECK.opens);
});
