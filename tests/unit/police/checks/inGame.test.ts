// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094, REQ-080: the speed checks in the game: the ticket, the flash, the picture, and an error.
import { Group, Mesh, type BufferGeometry, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../../src/car/collision";
import type { Moment, Work } from "../../../../src/game/frame";
import { STEP } from "../../../../src/game/walker";
import { RESTARTS } from "../../../../src/guard/parts";
import { FREE_ROAM } from "../../../../src/modes/rules";
import { bringChecks } from "../../../../src/police/checks/inGame";
import type { StreetChecks } from "../../../../src/police/scene";
import { flatGame, GROUND } from "../../game/flatGame";
import { gameOfOne } from "../../game/players";
import { graphOf, lane } from "../../npc/fixtures";
import { newsOfOne, viewOfOne, type LoneView } from "../alone";
import { car } from "../street";
import { wordsOf } from "../../text/lines";

const graph = graphOf([
  lane(
    [
      [0, 0],
      [0, 200],
    ],
    50,
    [],
    { to: 0 },
  ),
]);
const calm = { matches: false };
beforeEach(() => {
  calm.matches = false;
  vi.stubGlobal("matchMedia", () => calm);
});
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const flat = flatGame();
  let attached: StreetChecks | undefined;
  let drawing: Work | undefined;
  const view: { police?: { readonly checks?: unknown } }[] = [];
  const show = vi.fn();
  const groundAt = vi.fn(() => GROUND);
  const scene = new Group();
  const game = {
    ...flat,
    ...{ groundAt, grid: () => createCarCollisionGrid([]), notes: { show } },
    street: { busStops: [], parkedCars: [[500, 500, 0]] },
    police: {
      ...{ officer: undefined, free: () => true },
      attach(checks: StreetChecks) {
        attached = checks;
        return () => (attached = undefined);
      },
    },
    frame: {
      give(list: string, slot: string, work: Work) {
        expect([list, slot, drawing]).toEqual(["step", "checks", undefined]);
        drawing = work;
        return () => (drawing = undefined);
      },
    },
    view: { add: (values: (typeof view)[number]) => view.push(values) },
    join(group: Group) {
      scene.add(group);
      return () => scene.remove(group);
    },
  };
  const rules = { ...FREE_ROAM, police: true };
  bringChecks(Object.assign(gameOfOne(game), { rules }), graph, 1, { x: 0, z: -100 });
  const who = { notes: { show } as never };
  const step = (now: LoneView) => newsOfOne(attached?.step(viewOfOne(now, who)) ?? []);
  const near: LoneView = {
    ...{ driven: undefined, vehicles: () => [], people: () => [], phase: "idle" },
    ...{ eye: { x: 0, z: 9000 }, canSee: () => true, hasPlace: true },
  };
  const seen = () => view[0]?.police?.checks as Seen | undefined;
  const open = () => {
    while (!seen()?.ready) step(near);
    const site = (seen() as Seen).sites[0] as Seen["sites"][number];
    const eye = { x: 0, z: site.z + 210 };
    step({ ...near, eye });
    /** One step over the gate at so many km/h. */
    const pass = (kmh: number) =>
      step({
        ...{ ...near, eye },
        driven: {
          ...car(0, site.z + 0.1, { speed: kmh / 3.6 }),
          from: { x: 0, z: site.z - 0.1, speed: kmh / 3.6 },
        },
      });
    return { site, eye, pass };
  };
  const draw = (rest = 0) =>
    drawing?.guard?.run(() => {
      drawing?.run({ rest } as Moment);
    }, undefined);
  return {
    ...{ ...flat, scene, show, seen, open, draw, near, groundAt, rules, step, who },
    checks: () => attached as StreetChecks,
    gone: () => attached === undefined && drawing === undefined && scene.children.length === 0,
  };
}
interface Seen {
  readonly seed: number;
  readonly ready: boolean;
  readonly sites: readonly { readonly x: number; readonly z: number; readonly limit: number }[];
  readonly live: { readonly index: number; readonly state: string } | undefined;
  readonly car: { readonly x: number; readonly z: number } | undefined;
}

describe("a speed check in the game (REQ-094)", () => {
  it("writes the speed and the limit on a ticket, and flashes; at the limit it does neither", () => {
    const { checks, open, show, who } = setup();
    const { pass } = open();
    expect(pass(50)).toBeUndefined();
    expect([show.mock.calls, checks().flash(who)]).toEqual([[], 0]);
    const { pass: again } = open();
    expect(again(64)?.ticket).toEqual({ kmh: 64, limit: 50, site: 0 });
    expect(wordsOf(show)).toEqual([["ticket", "Ticket: 64 km/h, 50 allowed"]]);
    expect(checks().flash(who)).toBe(0.6);
    calm.matches = true;
    expect(checks().flash(who)).toBeCloseTo(0.25, 9);
  });

  it("measures nobody where the rules have no police (REQ-104)", () => {
    const { open, rules, show } = setup();
    const { pass } = open();
    rules.police = false;
    expect(pass(64)).toBeUndefined();
    rules.police = true;
    expect(pass(64)?.ticket).toMatchObject({ kmh: 64 });
    expect(show).toHaveBeenCalledOnce();
  });

  it("knocks a camera over without a ticket", () => {
    const { step, open, show, near } = setup();
    const { site, eye } = open();
    const driven = { ...car(-2.6, site.z, { speed: 5 }), from: { x: -2.6, z: site.z, speed: 5 } };
    expect(step({ ...near, eye, driven })).toEqual({ ticket: undefined, felled: true });
    expect(show).not.toHaveBeenCalled();
  });

  it("has a patrol car that a chase takes, and is closed again after an error elsewhere", () => {
    const { checks, open, seen } = setup();
    expect(checks().officer?.()).toBeUndefined();
    const { site } = open();
    expect(checks().officer?.()).toMatchObject({ x: expect.any(Number) as number });
    expect(checks().car).toMatchObject({ y: GROUND, speed: 0 });
    expect(checks().takeCar()).toMatchObject({ shift: -2.8 });
    expect(checks().car).toBeUndefined();
    expect(seen()).toMatchObject({ seed: 1, live: { index: 0, state: "open" } });
    expect(seen()?.sites).toEqual([
      expect.objectContaining({ x: site.x, z: site.z, limit: 50, heading: 0 }),
    ]);
    checks().clear();
    expect([seen()?.live, seen()?.car]).toEqual([undefined, undefined]);
  });

  it("is drawn once out of sight when it has joined, and then where it stands", () => {
    const { draw, open, scene } = setup();
    const group = scene.children[0] as Object3D;
    const body = group.children[0] as Object3D;
    expect(group.visible).toBe(false);
    draw();
    expect([group.visible, body.position.y < GROUND - 10]).toEqual([true, true]);
    draw();
    expect(group.visible).toBe(false);
    open();
    draw(STEP / 2);
    expect([group.visible, body.position.y]).toEqual([true, GROUND]);
    expect(body.position.x).toBeCloseTo(-2.6, 9);
  });
});

describe("an error in the speed checks (REQ-080)", () => {
  it("stays in them: they go out of the game, free what they made and come again", () => {
    const { parts, scene, checks, open, near, seen, who } = setup();
    open();
    const freed: string[] = [];
    const old = scene.children[0] as Object3D;
    old.traverse((one) => {
      if (!(one instanceof Mesh)) return;
      (one.geometry as BufferGeometry).addEventListener("dispose", () => freed.push(one.name));
    });
    const before = checks();
    parts.breakNext("speed checks");
    expect(before.step(viewOfOne(near))).toEqual([]);
    expect(parts.caught).toMatchObject([{ part: "speed checks", count: 1 }]);
    expect(freed).toEqual(expect.arrayContaining(["speed camera", "lamp of the speed camera"]));
    expect(scene.children).toHaveLength(1);
    expect([scene.children[0] === old, checks() === before, seen()?.ready]).toEqual([
      ...[false, false, false],
    ]);
    // The old ones say nothing any more.
    expect([before.takeCar(), before.flash(who)]).toEqual([undefined, 0]);
    // The same places again.
    expect(open().site).toBeDefined();
  });

  it("stays in them when their picture fails", () => {
    const { parts, scene, open, draw, groundAt, seen } = setup();
    open();
    const old = scene.children[0];
    groundAt.mockImplementationOnce(() => {
      throw new Error("no ground");
    });
    expect(draw).not.toThrow();
    expect(parts.caught).toMatchObject([{ part: "speed checks", message: "no ground" }]);
    expect([scene.children[0] === old, seen()?.live]).toEqual([false, undefined]);
  });

  it("takes them out for good after the last restart", () => {
    const { parts, draw, gone, seen } = setup();
    for (let i = 0; i <= RESTARTS; i++) {
      parts.breakNext("speed checks");
      draw();
    }
    expect([gone(), seen()?.live]).toEqual([true, undefined]);
  });
});
