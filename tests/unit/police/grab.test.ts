// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-095: an officer runs to a tank that stands and grabs the player, or goes back when it drives on.
import { describe, expect, it } from "vitest";
import { circleOutOfBox } from "../../../src/cars/collision";
import { tank as TANK } from "../../../src/car/spec";
import { OFFICER_RADIUS } from "../../../src/police/arrest";
import { arrestRoom } from "../../../src/police/arrestPlace";
import { NO_CHASE, stepChase, type ChaseState } from "../../../src/police/chase";
import type { PolicePose } from "../../../src/police/drive";
import { apart, LONGEST_WAY, type Spot } from "../../../src/police/footpath";
import { createGrab, GRAB, type GrabState } from "../../../src/police/grab";
import { HALF_WIDTH, type Solid } from "../../../src/police/space";
import { bodyOf } from "../../../src/police/squad";
import { createStandstill } from "../../../src/police/standstill";

const HULL = { halfLength: TANK.length / 2, halfWidth: TANK.width / 2 };
const police = (x: number, z: number, changes: Partial<PolicePose> = {}): PolicePose => ({
  ...{ x, y: 0, z, heading: 0, speed: 0 },
  ...changes,
});
/** So far to the right of a tank at the origin is a car whose rear left door is `way` m from the goal. */
const carFor = (way: number) =>
  way + HULL.halfWidth + GRAB.beside + HALF_WIDTH + OFFICER_RADIUS + 0.13;
/** A closed wall round a tank at the origin; the police cars stand outside it. */
const walledIn = (x: number, z: number) =>
  (Math.abs(x) > 4.5 || Math.abs(z) > 6) && Math.abs(x) < 5.5 && Math.abs(z) < 7;

type Standable = (x: number, z: number, radius: number) => boolean;

/** A tank at the origin that a test can drive, police cars, and the officer. */
function scene({
  cars = [police(8, 0)],
  vehicles = [],
  standable = () => true,
}: {
  cars?: (PolicePose | undefined)[];
  vehicles?: Solid[];
  standable?: Standable;
} = {}) {
  const now = {
    // The pedal is held against a wall: only the ground counts.
    tank: { x: 0, z: 0, heading: 0, speed: 3 },
    /** The way of the tank (m/s along its heading) and its turn (rad/s). */
    drive: 0,
    turn: 0,
    cars,
    vehicles,
    seen: true,
  };
  const bodies = () => [
    ...now.cars.flatMap((car) => (car ? [bodyOf(car)] : [])),
    ...now.vehicles,
    { ...now.tank, ...HULL },
  ];
  const room = arrestRoom(standable, bodies);
  const grab = createGrab({ free: room.free, heightAt: () => 2 });
  const standstill = createStandstill();
  const answers: (string | undefined)[] = [];
  const states: GrabState[] = [];
  const spots: (Spot | undefined)[] = [];
  let still = 0;
  const move = <T extends { x: number; z: number; heading: number }>(box: T, speed: number): T => ({
    ...box,
    x: box.x + (Math.sin(box.heading) * speed) / 60,
    z: box.z + (Math.cos(box.heading) * speed) / 60,
  });
  /** `count` steps; `until` ends them early. */
  const play = (count: number, until: () => boolean = () => false) => {
    const hurt: unknown[] = [];
    for (let i = 0; i < count && !until(); i++) {
      now.tank = { ...move(now.tank, now.drive), heading: now.tank.heading + now.turn / 60 };
      if (now.drive !== 0) now.tank.speed = now.drive;
      now.vehicles = now.vehicles.map((box) => move(box, box.speed));
      room.refresh();
      still = standstill.step(now.tank);
      const { tank, turn: yawRate } = now;
      const canSee = () => now.seen;
      const view = { tank, still, yawRate, vehicles: now.vehicles, cars: now.cars, canSee };
      answers.push(grab.step(view));
      states.push(grab.state);
      const officer = grab.officer;
      spots.push(officer && { x: officer.x, z: officer.z });
      if (!officer) continue;
      const { x, z } = officer;
      const inside = bodies().filter((box) => circleOutOfBox(x, z, OFFICER_RADIUS - 1e-6, box));
      // Through the door they are in their own car, and never in another vehicle.
      const own = now.cars[grab.from ?? -1];
      const through = own && ["door", "back"].includes(grab.state) ? [bodyOf(own)] : [];
      hurt.push(...inside.filter((box) => !through.some((car) => apart(car, box) === 0)));
    }
    expect(hurt).toEqual([]);
  };
  const inState = (state: GrabState) => () => grab.state === state;
  const done = () => answers.filter((answer) => answer === "done").length;
  /** Where the officer is now, seen from the middle of the tank. */
  const away = () => apart(grab.officer as Spot, now.tank);
  return { now, grab, play, answers, states, spots, inState, done, away };
}
/** The states in their order, each once in a row. */
const order = (states: readonly GrabState[]) =>
  states.filter((state, i) => i === 0 || state !== states[i - 1]);

describe("an officer and a tank that stands (REQ-095)", () => {
  it("sends one out of the car after exactly 2 s, also with the pedal held against a wall", () => {
    const { grab, play } = scene();
    // The first step sets the place: 119 more are 1.98 s.
    play(120);
    expect([grab.state, grab.officer, grab.from, grab.holds]).toEqual([
      "watch",
      undefined,
      undefined,
      undefined,
    ]);
    play(1);
    expect([grab.state, grab.from, grab.holds]).toEqual(["door", 0, 0]);
    expect(grab.officer?.shown).toBe(false);
  });

  it("lets them get out in 0.5 s, run to the hull and catch the player exactly once in 60 s", () => {
    const { grab, play, answers, states, inState, done, spots } = scene();
    play(3600);
    expect(order(states)).toEqual(["watch", "door", "run", "pull"]);
    expect(states.filter((state) => state === "door")).toHaveLength(30);
    expect(done()).toBe(1);
    const at = answers.indexOf("done");
    expect(answers.slice(0, at).every((answer) => answer === "on")).toBe(true);
    expect(answers.slice(at + 1).every((answer) => answer === undefined)).toBe(true);
    expect(inState("pull")()).toBe(true);
    // Beside the hull, on the side of their car, where they stay until the reset.
    const { x, z } = spots[at] as Spot;
    expect(x).toBeGreaterThan(HULL.halfWidth + GRAB.beside - 0.01);
    expect(x).toBeLessThan(HULL.halfWidth + GRAB.beside + 0.16);
    expect(Math.abs(z)).toBeLessThan(HULL.halfLength);
    expect(spots.at(-1)).toEqual({ x, z });
    expect(grab.from).toBe(0);
    grab.reset();
    expect([grab.state, grab.officer, grab.from]).toEqual(["watch", undefined, undefined]);
  });

  it("draws them out of the door: from the seat to the street, upright at the end", () => {
    const { grab, play, inState } = scene();
    play(200, inState("door"));
    play(1);
    const first = grab.officer;
    expect(first).toMatchObject({ y: 2, shown: true, dizzy: false, line: undefined });
    // The seat is 0.45 m from the middle of the car at x = 8.
    expect(Math.abs((first?.x ?? 0) - 8)).toBeCloseTo(0.45, 1);
    const crouched = first?.pose.pelvis.y ?? 0;
    play(29);
    const last = grab.officer;
    expect(Math.abs((last?.x ?? 0) - 8)).toBeCloseTo(HALF_WIDTH + 0.43, 6);
    expect(last?.pose.pelvis.y ?? 0).toBeGreaterThan(crouched + 0.2);
    play(10);
    const [a, b] = [grab.drawOfficer(0)?.x ?? 0, grab.drawOfficer(1)?.x ?? 0];
    expect(a - b).toBeGreaterThan(0.02);
    expect(grab.officer?.x).toBe(b);
  });

  it("is there within 6.8 s from the farthest car, and no officer comes from farther away", () => {
    const far = scene({ cars: [police(carFor(LONGEST_WAY - 0.01), 0)] });
    far.play(600);
    expect(far.done()).toBe(1);
    expect(far.answers.indexOf("done") / 60).toBeLessThanOrEqual(6.84);
    expect(far.answers.indexOf("done") / 60).toBeGreaterThan(6.7);
    const tooFar = scene({ cars: [police(carFor(LONGEST_WAY + 0.01), 0)] });
    tooFar.play(900);
    expect(order(tooFar.states)).toEqual(["watch"]);
    // Nor does the plain rule catch, because that car is not close.
    expect(tooFar.answers.every((answer) => answer === "on")).toBe(true);
  });

  it("sends the officer of the nearest car that stands", () => {
    const cars = [police(10, 0), undefined, police(-7, 0), police(6, 0, { speed: 0.5 })];
    const { grab, play } = scene({ cars });
    play(121);
    expect(grab.from).toBe(2);
    const slow = scene({ cars: [police(10, 0), police(6, 0, { speed: -0.49 })] });
    slow.play(121);
    expect(slow.grab.from).toBe(1);
  });

  it("sends one of the next car when nobody gets out of the nearest one", () => {
    // Walls round the car on the right.
    const standable: Standable = (x) => x < 4.5;
    const { grab, play } = scene({ cars: [police(7, 0), police(-9, 0)], standable });
    play(121);
    expect(grab.from).toBe(1);
  });

  it("goes round the tank when the near side is blocked", () => {
    // A wall along the right side of the hull, 0.3 m away.
    const standable: Standable = (x, z, radius) =>
      x + radius < 2.15 || x - radius > 2.4 || Math.abs(z) - radius > 3;
    const { grab, play, done } = scene({ standable, cars: [police(6, 0)] });
    play(600);
    expect(done()).toBe(1);
    expect(grab.officer?.x).toBeLessThan(-HULL.halfWidth);
  });

  it("uses the front or the rear only when both sides are blocked", () => {
    const standable: Standable = (x, _z, radius) => Math.abs(x) + radius < 2.2;
    const { grab, play, done } = scene({ standable, cars: [police(0, 10)] });
    play(600);
    expect(done()).toBe(1);
    expect(Math.abs(grab.officer?.x ?? 9)).toBeLessThan(0.16);
    expect(grab.officer?.z).toBeGreaterThan(HULL.halfLength + 0.4);
  });
});

describe("an officer and a tank that drives on (REQ-095)", () => {
  it("goes back into the car, whose door is free again, and nobody is caught", () => {
    const { now, grab, play, states, done, inState } = scene();
    play(600, inState("run"));
    play(20);
    now.drive = 5;
    play(400);
    expect(done()).toBe(0);
    expect(order(states)).toEqual(["watch", "door", "run", "back", "watch"]);
    expect([grab.officer, grab.from, grab.holds]).toEqual([undefined, undefined, undefined]);
  });

  it("goes on running while the tank moves half a metre at most", () => {
    const { now, play, states, done, inState } = scene();
    play(600, inState("run"));
    now.drive = 2.9;
    play(10);
    now.drive = 0;
    play(300);
    expect(order(states)).not.toContain("back");
    expect(done()).toBe(1);
  });

  it("turns round in the door already", () => {
    const { now, play, states, inState, spots } = scene();
    play(600, inState("door"));
    play(15);
    now.drive = 5;
    play(60);
    expect(order(states)).toEqual(["watch", "door", "back", "watch"]);
    // They never came farther than the door.
    const out = spots.flatMap((spot) => (spot ? [8 - spot.x] : []));
    expect(Math.max(...out)).toBeLessThan(HALF_WIDTH + 0.44);
  });

  it("runs at 3 m/s and back at 5 m/s", () => {
    const { now, play, spots, inState } = scene({ cars: [police(14, 0)] });
    play(600, inState("run"));
    play(100);
    const [a, b] = spots.slice(-2) as [Spot, Spot];
    expect(apart(a, b) * 60).toBeCloseTo(GRAB.run, 6);
    now.drive = -8;
    play(10);
    expect(inState("back")()).toBe(true);
    const [c, d] = spots.slice(-2) as [Spot, Spot];
    expect(apart(c, d) * 60).toBeCloseTo(GRAB.back, 6);
  });

  it("runs again when the tank stands for another 2 s, and catches once", () => {
    const { now, grab, play, states, done, inState } = scene({ cars: [police(14, 0)] });
    play(600, inState("run"));
    play(100);
    now.drive = 3;
    play(12);
    now.drive = 0;
    play(600);
    expect(done()).toBe(1);
    expect(order(states).filter((state) => state !== "watch")).toEqual([
      "door",
      "run",
      "back",
      "door",
      "run",
      "pull",
    ]);
    expect(grab.from).toBe(0);
  });

  it("runs again from where they are when the tank stands for another 2 s", () => {
    // They ran 11.5 m, so after 2 s at 5 m/s they are not at the car yet.
    const { now, play, states, done, inState } = scene({ cars: [police(16, 0)] });
    play(600, inState("run"));
    play(230);
    now.drive = 5;
    play(7);
    now.drive = 0;
    play(600);
    expect(done()).toBe(1);
    expect(order(states)).toEqual(["watch", "door", "run", "back", "run", "pull"]);
  });

  it("comes out again when the tank stands for 2 s while they get in", () => {
    // 9 m back take 1.8 s, and the door 0.5 s.
    const { now, play, states, done, inState } = scene({ cars: [police(16, 0)] });
    play(600, inState("run"));
    play(180);
    now.drive = 5;
    play(7);
    now.drive = 0;
    play(600);
    expect(done()).toBe(1);
    expect(order(states)).toEqual(["watch", "door", "run", "back", "door", "run", "pull"]);
    const [first, second] = [states.indexOf("door"), states.lastIndexOf("door")];
    expect(states.slice(first, second + 1).filter((state) => state === "door").length).toBeLessThan(
      60,
    );
  });

  it("is never inside the tank or a car, however the tank drives and turns", () => {
    const drives = [
      [5, 0],
      [-4, 0],
      [4, 0.6],
      [-3, -0.66],
      [0, 0.66],
      [0.45, 0.66],
    ] as const;
    for (const [drive, turn] of drives) {
      for (const wait of [20, 45, 70]) {
        const { now, play, inState, done } = scene();
        play(600, inState("run"));
        play(wait);
        [now.drive, now.turn] = [drive, turn];
        play(240);
        expect({ drive, turn, wait, done: done() }).toEqual({ drive, turn, wait, done: 0 });
      }
    }
  });

  it("finds a new way also when a car stands so near that they have no margin", () => {
    const { now, grab, play, done, states, inState } = scene({ cars: [police(12, 0)] });
    play(600, inState("run"));
    play(30);
    const { x, z } = grab.officer as Spot;
    now.vehicles = [
      { x, z: z - 0.9 - 0.33, heading: Math.PI / 2, speed: 0, halfLength: 2, halfWidth: 0.9 },
    ];
    // The hull turned, so the old way does not count any more.
    now.tank.heading = 0.06;
    play(300);
    expect(done()).toBe(1);
    expect(states).not.toContain("back");
  });

  it("lets a car of the traffic pass between the police car and the tank", () => {
    const { now, play, done, inState } = scene({ cars: [police(12, 0)] });
    play(600, inState("run"));
    now.vehicles = [{ x: 6, z: -25, heading: 0, speed: 14, halfLength: 2.2, halfWidth: 0.9 }];
    play(600);
    expect(done()).toBe(1);
  });
});

describe("an officer and a tank that turns on the spot (REQ-095)", () => {
  it("waits 4.8 m from its middle and gets to the hull when it stands", () => {
    const { now, play, away, done, inState } = scene();
    play(600, inState("run"));
    now.turn = 0.66;
    play(300);
    expect(away()).toBeGreaterThanOrEqual(GRAB.clear);
    expect(away()).toBeLessThan(GRAB.clear + 0.06);
    expect(done()).toBe(0);
    now.turn = 0;
    play(200);
    expect(done()).toBe(1);
  });

  it("steps back from the hull when the turn begins", () => {
    const { now, play, away, done, inState } = scene();
    play(600, inState("run"));
    play(20);
    play(600, () => away() < 3);
    now.turn = -0.5;
    play(90);
    expect(away()).toBeCloseTo(GRAB.clear, 1);
    expect(done()).toBe(0);
    now.turn = 0;
    play(200);
    expect(done()).toBe(1);
  });

  it("does not step back into a wall", () => {
    const standable: Standable = (x, _z, radius) => x + radius < 3.6 || x - radius > 5;
    const cars = [police(-8, 0)];
    const { now, play, away, inState, spots } = scene({
      cars,
      standable: (x, z, radius) => standable(-x, z, radius) || Math.abs(z) > 5,
    });
    play(900, () => inState("run")() && away() < 3);
    now.turn = 0.5;
    play(60);
    expect(
      spots.every((spot) => !spot || spot.x > -3.31 || Math.abs(spot.z) > 5 || spot.x < -5),
    ).toBe(true);
  });

  it("still catches at 0.3 rad/s, at a place that turns with the hull", () => {
    const { now, grab, play, done, inState } = scene();
    play(600, inState("run"));
    now.turn = GRAB.turning;
    play(300, inState("pull"));
    expect(done()).toBe(1);
    const { heading } = now.tank;
    expect(heading).toBeGreaterThan(0.4);
    const faster = scene();
    faster.play(600, faster.inState("run"));
    faster.now.turn = GRAB.turning + 0.01;
    faster.play(300);
    expect(faster.done()).toBe(0);
    expect(grab.state).toBe("pull");
  });
});

describe("the police car of the officer (REQ-095)", () => {
  /** An officer who runs, 100 steps after the door, and a tank that drives off. */
  function abandoned() {
    const all = scene({ cars: [police(14, 0)] });
    all.play(600, all.inState("run"));
    all.play(100);
    all.now.drive = -6;
    all.play(10);
    expect(all.grab.state).toBe("back");
    return all;
  }

  it("waits at most 5 s for them", () => {
    const { now, grab, play, inState } = scene({ cars: [police(14, 0)] });
    play(600, inState("run"));
    play(100);
    now.drive = -6;
    play(600, inState("back"));
    // A wall of cars keeps them from their door.
    now.vehicles = [0, 1, 2, 3].map((i) => ({
      ...{ x: 11.5, z: 9 * i - 13.5, heading: 0, speed: 0 },
      ...{ halfLength: 4.4, halfWidth: 0.5 },
    }));
    play(299);
    expect([grab.state, grab.holds]).toEqual(["back", 0]);
    play(1);
    expect([grab.state, grab.holds, grab.from]).toEqual(["back", undefined, 0]);
    // They still get in when they can.
    now.vehicles = [];
    play(200);
    expect(grab.state).toBe("watch");
  });

  it("leaves them behind when it is gone: they go when nobody has seen them for 1 s", () => {
    for (const cars of [[undefined], [police(14, 0.51)]]) {
      const { now, grab, play } = abandoned();
      now.cars = cars;
      now.drive = 0;
      now.tank.speed = 0;
      play(1);
      expect([grab.state, grab.from, grab.holds]).toEqual(["back", undefined, undefined]);
      now.drive = -6;
      play(20);
      now.seen = false;
      play(59);
      now.seen = true;
      play(1);
      now.seen = false;
      play(59);
      expect(grab.officer?.shown).toBe(true);
      play(1);
      expect([grab.state, grab.officer]).toEqual(["watch", undefined]);
    }
  });

  it("has not gone when it only shook a little", () => {
    const { now, grab, play } = abandoned();
    now.cars = [police(14, 0.49)];
    play(1);
    expect(grab.from).toBe(0);
  });

  it("leaves them behind: they also go when the tank is more than 60 m away", () => {
    const { now, grab, play, away } = abandoned();
    now.cars = [undefined];
    play(900, () => away() > 59.8);
    expect(grab.state).toBe("back");
    play(6);
    expect(grab.state).toBe("watch");
  });

  it("does not matter any more once they run: they catch without it", () => {
    const { now, grab, play, done, inState } = scene();
    play(600, inState("run"));
    now.cars = [undefined];
    play(300);
    expect(done()).toBe(1);
    expect(grab.from).toBeUndefined();
  });
});

describe("after the catch without an arrest scene (REQ-095)", () => {
  it("the officer waits at the hull until they may go, and gets into their car again", () => {
    const { now, grab, play, inState } = scene();
    // Without a catch there is nothing to let go.
    grab.release();
    play(200);
    grab.release();
    expect(grab.state).not.toBe("back");
    play(600, inState("pull"));
    play(60);
    expect(grab.state).toBe("pull");
    // The player is free and drives off.
    now.drive = 6;
    play(10);
    grab.release();
    expect([grab.state, grab.holds]).toEqual(["back", 0]);
    play(600, inState("watch"));
    expect(grab.officer).toBeUndefined();
  });
});

describe("the plain rule when nobody gets to the hull (REQ-095)", () => {
  /** The chase with the answers of the grab: "on" stops the rule of the slow vehicle. */
  function caughtAt(
    all: ReturnType<typeof scene>,
    seconds: number,
    before = (): unknown => undefined,
  ) {
    let chase: ChaseState = { ...NO_CHASE, phase: "chasing", driving: true };
    for (let i = 0; i < seconds * 60; i++) {
      before();
      all.play(1);
      const speed = all.answers.at(-1) === "on" ? 20 : 0;
      chase = stepChase(chase, {
        ...{ enabled: () => true, driving: true, longer: 1.8 },
        player: { ...all.now.tank, speed },
        police: all.now.cars[0],
      });
      if (chase.phase === "caught") return i / 60;
    }
    return undefined;
  }

  it("catches after 10 s when walls keep the officer away", () => {
    const all = scene({ standable: (x, z) => !walledIn(x, z) });
    expect(caughtAt(all, 20)).toBeCloseTo(10, 1);
    expect(all.done()).toBe(0);
    expect(order(all.states)).toEqual(["watch"]);
  });

  it("catches after 10 s when the tank does not stop turning", () => {
    const all = scene();
    all.now.turn = 0.66;
    expect(caughtAt(all, 20)).toBeCloseTo(10, 1);
    expect(all.done()).toBe(0);
  });

  it("does not catch with the police car just out of its reach, 8.8 m", () => {
    const at = (x: number) =>
      caughtAt(scene({ cars: [police(x, 0)], standable: (a, b) => !walledIn(a, b) }), 20);
    expect(at(8.79)).toBeCloseTo(10, 1);
    expect(at(8.81)).toBeUndefined();
  });

  it("counts from the start again when the tank moves or the police car leaves", () => {
    const all = scene({ standable: (x, z) => !walledIn(x, z) });
    all.play(480);
    all.now.drive = 2.8;
    all.play(20);
    all.now.drive = 0;
    all.play(400);
    expect(all.answers.every((answer) => answer === "on")).toBe(true);
    all.play(200);
    expect(all.answers.at(-1)).toBeUndefined();
    all.now.cars = [undefined];
    all.play(1);
    expect(all.answers.at(-1)).toBe("on");
  });

  it("catches a tank that creeps along beside a police car after 10 s", () => {
    const caught = (kmh: number) => {
      const one = scene();
      one.now.drive = kmh / 3.6;
      // The police car keeps beside it.
      const beside = () => (one.now.cars = [police(8, one.now.tank.z)]);
      return [caughtAt(one, 20, beside), one.done()];
    };
    expect(caught(1.8)).toEqual([expect.closeTo(10, 1), 0]);
    expect(caught(-9.9)).toEqual([expect.closeTo(10, 1), 0]);
    // From 10 km/h on it gets away, as from the plain rule.
    expect(caught(10.1)).toEqual([undefined, 0]);
  });

  it("catches a tank that rocks to and fro after 10 s", () => {
    const all = scene();
    let step = 0;
    const rock = () => (all.now.drive = step++ % 144 < 72 ? 0.6 : -0.6);
    expect(caughtAt(all, 20, rock)).toBeCloseTo(10, 1);
    expect(all.done()).toBe(0);
  });

  it("looks for a way again every half second, and finds it when it opens", () => {
    let shut = true;
    const all = scene({ standable: (x, z) => !shut || !walledIn(x, z) });
    all.play(300);
    expect(all.grab.state).toBe("watch");
    shut = false;
    all.play(45);
    expect(["door", "run"]).toContain(all.grab.state);
  });

  it("costs little while nobody gets to the hull", () => {
    let asked = 0;
    const cars = [police(8, 0), police(-8, 0), police(8, 6), police(-8, 6)];
    const standable: Standable = (x, z) => {
      asked += 1;
      return !walledIn(x, z);
    };
    const all = scene({ cars, standable });
    all.play(121);
    let most = 0;
    let sum = 0;
    for (let i = 0; i < 300; i++) {
      asked = 0;
      all.play(1);
      most = Math.max(most, asked);
      sum += asked;
    }
    expect(order(all.states)).toEqual(["watch"]);
    // 294 and 34 places on 2026-12-27; the mean is 122 when no place is kept for the next search.
    expect(most).toBeLessThan(400);
    expect(sum / 300).toBeLessThan(60);
  });

  it("sends the officer back when the last way to the hull closes", () => {
    let shut = false;
    const all = scene({
      cars: [police(12, 0)],
      standable: (x, z, radius) => !shut || Math.abs(Math.hypot(x, z) - 5.6) > 0.4 + radius,
    });
    all.play(600, all.inState("run"));
    all.play(10);
    shut = true;
    all.play(400);
    expect(all.done()).toBe(0);
    expect(all.states).toContain("back");
  });
});
