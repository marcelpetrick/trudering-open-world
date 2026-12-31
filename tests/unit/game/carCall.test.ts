// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071 (CR-12): the called car in the game: when it may be called, what the player reads, and how
// its drive moves the vehicle. The way that it takes is in call.test.ts.
import { describe, expect, it, vi } from "vitest";
import { FULL_HEALTH } from "../../../src/car/damage";
import { newCarSession } from "../../../src/car/session";
import { CALL } from "../../../src/game/call";
import { createCarCall, type CallGame, type CallOptions } from "../../../src/game/carCall";
import { distanceToCar, ENTER_DISTANCE } from "../../../src/game/mode";
import type { Play } from "../../../src/game/play";
import { STEP } from "../../../src/game/walker";
import { IDLE_PICNIC } from "../../../src/picnic/state";
import { say } from "../../../src/text/language";
import { LONG_NOTE_MS } from "../../../src/ui/notes";
import { straight } from "../npc/fixtures";
import { asVehicle, fakeVehicle, flatGame, heightAt } from "./flatGame";
import { comingParking, loadedParking, ticking, type FlatField } from "./flatParking";
import { wordsOf } from "../text/lines";

/** The player stands 3 m beside a street that leads north along x = 0; the car is far away. */
const PLAYER = { x: 3, z: -200 };

function setup(
  start: Partial<Play> = {},
  options: Partial<CallOptions> = {},
  field: FlatField = {},
) {
  const ride = vi.fn();
  const vehicle = Object.assign(fakeVehicle(), { ride });
  const base = flatGame({}, { vehicle: asVehicle(vehicle), ...start });
  const { play } = base;
  play.walker = { ...play.walker, ...PLAYER };
  const session = newCarSession({ x: 300, z: 300, heading: 0 });
  play.session = { ...session, damage: { ...FULL_HEALTH, health: 60 }, ...start.session };
  const police = { holds: false, impounded: false, tookVehicle: false };
  const takeAway = vi.fn();
  const give = vi.fn<CallGame["actions"]["give"]>(() => takeAway);
  const inHouse = vi.fn(() => false);
  const show = vi.fn();
  const parts = {
    ...{ graph: straight(), police, honk: vi.fn(), notes: { show }, place: vi.fn() },
    parking: loadedParking({ graph: straight(), inHouse, show, ...field }),
    house: vi.fn(() => false),
    ...options,
  };
  const game = {
    ...base,
    actions: { give },
    sight: { canSee: () => false },
  };
  const call = createCarCall(game, parts);
  const work = give.mock.calls[0]?.[1];
  const tap = () => work?.press?.();
  /** Puts the car so far beside the player, measured to its body. */
  const parkAt = (gap: number) => {
    const { width } = play.vehicle.spec;
    const x = PLAYER.x + gap + width / 2;
    play.session = { ...play.session, car: { ...play.car, x, z: PLAYER.z } };
  };
  /** Steps until the car stands; the most it may take is its longest drive. */
  const arrive = () => {
    let steps = 0;
    for (; steps <= CALL.seconds / STEP && call.drives(); steps++) call.step();
    return steps;
  };
  const gap = () => distanceToCar(play.walker, play.car, play.vehicle.spec);
  return {
    ...game,
    ...parts,
    police,
    call,
    work,
    tap,
    parkAt,
    arrive,
    gap,
    takeAway,
    inHouse,
    ride,
    vehicle,
  };
}

const said = ({ notes }: ReturnType<typeof setup>) => notes.show as ReturnType<typeof vi.fn>;

describe("a call", () => {
  it("takes the car from its place at once, and it drives up, honks and stops in reach", () => {
    const all = setup();
    const { play, call, tap, arrive, gap, honk, place, ride } = all;
    play.chase = {} as never;
    expect([call.drives(), call.coming]).toEqual([false, false]);
    tap();
    // The edge of the map does not throw it on its way (REQ-102).
    expect(call.coming).toBe(true);
    expect(Math.hypot(play.car.x - PLAYER.x, play.car.z - PLAYER.z)).toBeLessThan(CALL.to);
    expect(play.chase).toBeUndefined();
    expect(place).toHaveBeenCalledExactlyOnceWith(0);
    expect(ride).toHaveBeenLastCalledWith(play.car, heightAt);
    expect(call.drives()).toBe(true);
    call.step();
    expect(play.car.speed).toBeGreaterThan(0);
    expect(honk).not.toHaveBeenCalled();
    expect(arrive()).toBeLessThan(CALL.seconds / STEP);
    expect([play.car.speed, call.drives(), call.coming]).toEqual([0, false, false]);
    expect(gap()).toBeLessThanOrEqual(ENTER_DISTANCE);
    expect(honk).toHaveBeenCalledExactlyOnceWith({
      ...{ id: 0, variant: 0, pattern: "normal", seconds: 0.5 },
      ...{ x: play.car.x, z: play.car.z },
    });
    expect(play.session.damage.health).toBe(60);
    expect(said(all)).not.toHaveBeenCalled();
    // Nothing goes on after that.
    const { session } = play;
    call.step();
    expect(play.session).toBe(session);
  });

  it("works without the wheels that ride", () => {
    const vehicle = asVehicle(fakeVehicle());
    const { play, tap } = setup({ vehicle });
    tap();
    expect(play.car.x).toBeCloseTo(0, 9);
  });

  it("again while the car comes sends no second one, and says so", () => {
    const all = setup();
    all.tap();
    all.call.step();
    const { session } = all.play;
    all.tap();
    expect(all.play.session).toBe(session);
    expect(wordsOf(said(all))).toEqual([["call", say().call.coming]]);
  });

  it.each([
    ["police", ({ police }) => void Object.assign(police, { holds: true })],
    ["indoors", ({ house }) => void vi.mocked(house).mockReturnValue(true)],
    ["air", ({ play }) => void (play.chute = {} as never)],
    ["air", ({ play }) => void (play.flight = {} as never)],
    ["wreck", ({ play }) => void (play.session = { ...play.session, wreck: 1 })],
    [
      "near",
      ({ parkAt }) => {
        parkAt(CALL.near);
      },
    ],
  ] as [keyof ReturnType<typeof say>["call"], (all: ReturnType<typeof setup>) => void][])(
    "does not bring the car: %s",
    (problem, change) => {
      const all = setup();
      change(all);
      const { session } = all.play;
      all.tap();
      expect(all.play.session).toBe(session);
      expect(wordsOf(said(all))).toEqual([["call", say().call[problem]]]);
    },
  );

  it("does not bring an impounded car, and a new one only when the police had taken it (REQ-100)", () => {
    const all = setup();
    const { play, police, tap, call } = all;
    Object.assign(police, { impounded: true, tookVehicle: true });
    const { session } = play;
    tap();
    expect(play.session).toBe(session);
    expect(wordsOf(said(all))).toEqual([["call", say().call.impounded]]);
    // Another vehicle comes by itself after the time, but not when the old one stood in the street.
    Object.assign(police, { impounded: false, tookVehicle: false });
    call.bring();
    expect(play.session).toBe(session);
    police.tookVehicle = true;
    call.bring();
    expect(call.drives()).toBe(true);
    expect(Math.hypot(play.car.x - PLAYER.x, play.car.z - PLAYER.z)).toBeLessThan(CALL.to);
  });

  it("does not bring the new vehicle to where the player got on a borrowed bicycle: they sit in it (REQ-101)", () => {
    // The own one was in the pound, and its time is over.
    const all = setup({ mode: { ground: "car", flying: false } });
    all.police.tookVehicle = true;
    const { session } = all.play;
    all.call.bring();
    expect(all.play.session).toBe(session);
    expect(all.call.coming).toBe(false);
    expect(said(all)).not.toHaveBeenCalled();
  });

  it("brings the car that the player drove last while an older one is impounded (REQ-098)", () => {
    const all = setup();
    Object.assign(all.police, { impounded: true, tookVehicle: false });
    all.tap();
    expect(all.call.drives()).toBe(true);
    expect(said(all)).not.toHaveBeenCalled();
  });

  it("comes to the nearest free place after a search in parts, and says the street", () => {
    const streets = [
      {
        name: "Am Mitterfeld",
        points: [
          [-9, -300],
          [-9, 0],
        ] as const,
      },
    ];
    // No room within 30 m of the player.
    const all = setup({}, {}, { streets, now: ticking(1) });
    const { x, z } = PLAYER;
    const far = vi.fn((px: number, pz: number) => Math.hypot(px - x, pz - z) < 30);
    all.inHouse.mockImplementation(far as never);
    const { session } = all.play;
    all.tap();
    expect(said(all)).not.toHaveBeenCalled();
    // While it searches, the car keeps its own steps.
    expect(all.call.drives()).toBe(false);
    expect(all.play.session).toBe(session);
    for (let i = 0; i < 5000 && all.call.coming; i++) all.call.drives();
    expect(Math.hypot(all.play.car.x - x, all.play.car.z - z)).toBeGreaterThan(30);
    expect(Math.hypot(all.play.car.x - x, all.play.car.z - z)).toBeLessThan(40);
    expect(wordsOf(said(all))).toEqual([
      ["call", say().call.nearby({ street: "Am Mitterfeld" }), LONG_NOTE_MS],
    ]);
    expect(all.honk).toHaveBeenCalledOnce();
  });

  it("says when the car waits farther away than one can get in", () => {
    const all = setup();
    all.tap();
    all.call.step();
    // The player goes on while it comes.
    all.play.walker = { ...all.play.walker, x: PLAYER.x + ENTER_DISTANCE };
    all.arrive();
    expect(all.gap()).toBeGreaterThan(ENTER_DISTANCE);
    expect(wordsOf(said(all))).toEqual([["call", say().call.asNear]]);
    expect(all.honk).toHaveBeenCalledOnce();
  });

  it("ends where the car is when something else happens to the player", () => {
    const { call, tap, play } = setup();
    const { session } = play;
    call.cancel();
    expect(play.session).toBe(session);
    tap();
    for (let i = 0; i < 30; i++) call.step();
    const { x, z, speed } = play.car;
    expect(speed).toBeGreaterThan(1);
    call.cancel();
    expect(play.car).toMatchObject({ x, z, speed: 0 });
    expect(call.drives()).toBe(false);
  });

  it("ends while it is searched for, and a car that still rolls goes on", () => {
    const { call, tap, play, inHouse } = setup({}, {}, { now: ticking(1) });
    inHouse.mockReturnValue(true);
    play.session = { ...play.session, car: { ...play.car, speed: 5 } };
    tap();
    const { session } = play;
    call.cancel();
    expect(play.session).toBe(session);
    inHouse.mockReturnValue(false);
    expect(call.drives()).toBe(false);
  });
});

describe("a call before its code has loaded (REQ-073)", () => {
  function early() {
    const { parking, come } = comingParking({ graph: straight() });
    return { ...setup({}, { parking }), come };
  }

  it("waits for it and then brings the car; until then the car keeps its own steps", async () => {
    const all = early();
    const { play, call, tap, come, arrive, gap } = all;
    const { session } = play;
    tap();
    expect([call.coming, call.drives(), play.session]).toEqual([true, false, session]);
    call.step();
    expect(play.session).toBe(session);
    tap();
    expect(wordsOf(said(all))).toEqual([["call", say().call.coming]]);
    await come();
    expect(call.drives()).toBe(true);
    arrive();
    expect(gap()).toBeLessThanOrEqual(ENTER_DISTANCE);
    expect(all.honk).toHaveBeenCalledOnce();
  });

  it("looks again then: the police may hold the player", async () => {
    const all = early();
    const { session } = all.play;
    all.tap();
    all.police.holds = true;
    await all.come();
    expect(all.play.session).toBe(session);
    expect(all.call.coming).toBe(false);
    expect(wordsOf(said(all))).toEqual([["call", say().call.police]]);
  });

  it("brings nothing when something else has ended the call", async () => {
    const all = early();
    const { session } = all.play;
    all.tap();
    all.call.cancel();
    expect(all.call.coming).toBe(false);
    await all.come();
    expect([all.play.session, all.call.coming]).toEqual([session, false]);
    expect(said(all)).not.toHaveBeenCalled();
  });

  it("brings one car when the player calls, ends the call and calls again", async () => {
    const all = early();
    all.tap();
    all.call.cancel();
    all.tap();
    await all.come();
    expect(all.call.drives()).toBe(true);
    expect(all.place).toHaveBeenCalledOnce();
    expect(said(all)).not.toHaveBeenCalled();
  });

  it("says that it did not load, and the car stays", async () => {
    const all = early();
    const { session } = all.play;
    all.tap();
    await all.come(false);
    expect([all.play.session, all.call.coming]).toEqual([session, false]);
    expect(wordsOf(said(all))).toEqual([["call", say().call.notLoaded]]);
  });

  it("does nothing after an error while it was made (REQ-080)", async () => {
    const all = early();
    all.parts.breakNext("car call");
    const { session } = all.play;
    all.tap();
    await all.come();
    expect(all.takeAway).toHaveBeenCalledOnce();
    all.police.tookVehicle = true;
    all.call.bring();
    await Promise.resolve();
    await Promise.resolve();
    expect([all.play.session, all.call.coming]).toEqual([session, false]);
    expect(said(all)).not.toHaveBeenCalled();
  });
});

describe("a short tap of S", () => {
  it("calls only from farther away than one can get in, and without a picnic or the police", () => {
    const { work, parkAt, play, police } = setup();
    expect(work?.tap?.()).toBe(true);
    parkAt(ENTER_DISTANCE);
    expect(work?.tap?.()).toBe(false);
    parkAt(ENTER_DISTANCE + 0.01);
    expect(work?.tap?.()).toBe(true);
    play.picnic = { ...IDLE_PICNIC, phase: "sitting" } as never;
    expect(work?.tap?.()).toBe(false);
    play.picnic = IDLE_PICNIC;
    police.holds = true;
    expect(work?.tap?.()).toBe(false);
  });
});

describe("the button Call car", () => {
  it("shows from 8 m on, and not for a wreck", () => {
    const { work, parkAt, play } = setup();
    parkAt(CALL.near);
    expect(work?.button?.("callCar")).toBe(false);
    parkAt(CALL.near + 0.01);
    expect(work?.button?.("callCar")).toBe(true);
    play.session = { ...play.session, wreck: 1 };
    expect(work?.button?.("callCar")).toBe(false);
  });
});

describe("without the lanes, or after an error (REQ-080)", () => {
  it("there is no call at all", () => {
    const { actions, call, play } = setup({}, { graph: undefined });
    expect(actions.give).not.toHaveBeenCalled();
    const { session } = play;
    call.step();
    call.cancel();
    call.bring();
    expect([call.drives(), play.session]).toEqual([false, session]);
  });

  it("the car stops, and the key and the button go", () => {
    const { parts, call, tap, play, takeAway } = setup();
    tap();
    for (let i = 0; i < 30; i++) call.step();
    parts.breakNext("car call");
    call.step();
    expect(takeAway).toHaveBeenCalledOnce();
    expect([play.car.speed, call.drives()]).toEqual([0, false]);
    const { session } = play;
    call.step();
    tap();
    expect(play.session).toBe(session);
  });

  it("while it is searched for, the car stays in its own steps", () => {
    const { parts, call, tap, play, takeAway, inHouse } = setup({}, {}, { now: ticking(1) });
    inHouse.mockReturnValue(true);
    tap();
    const { session } = play;
    parts.breakNext("car call");
    expect(call.drives()).toBe(false);
    expect(takeAway).toHaveBeenCalledOnce();
    expect(play.session).toBe(session);
  });
});
