// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  callPolice,
  hitKey,
  NO_CHASE,
  parkedCarAt,
  recordHit,
  recordIncident,
  stepChase,
  type ChaseState,
  type ChaseView,
} from "../../../src/police/chase";
import { POLICE, steps } from "../../../src/police/rules";

const on = () => true;
const off = () => false;
const inCar = { enabled: on, driving: true };

/** The player at the origin in a fast car, with the police car `distance` m away. */
function view(distance: number | undefined, changes: Partial<ChaseView> = {}): ChaseView {
  return {
    ...inCar,
    player: { x: 0, z: 0, speed: 20 },
    police: distance === undefined ? undefined : { x: 0, z: distance },
    ...changes,
  };
}

function run(state: ChaseState, count: number, seen: ChaseView): ChaseState {
  let next = state;
  for (let i = 0; i < count; i++) next = stepChase(next, seen);
  return next;
}

/** Hits `count` different objects in one step. */
function hits(state: ChaseState, count: number, first = 0): ChaseState {
  let next = state;
  for (let i = 0; i < count; i++) next = recordHit(next, `traffic:${first + i}`, inCar);
  return next;
}

const chasing = () => hits(NO_CHASE, 4);
const slow = { player: { x: 0, z: 0, speed: 0 } };

describe("the rules of the chase (REQ-051)", () => {
  it("keeps the agreed numbers", () => {
    expect(POLICE).toMatchObject({
      hitsToStart: 4,
      hitWindow: 30,
      sameObjectAgain: 5,
      spawnMin: 80,
      spawnMax: 150,
      directRange: 40,
      catchRange: 7,
      catchTime: 1.5,
      leaveCarRange: 15,
      holdTime: 5,
      quietTime: 20,
      escapeRange: 250,
      escapeTime: 15,
      chaseTime: 120,
    });
    expect(POLICE.maxSpeed * 3.6).toBeCloseTo(90, 9);
    expect(POLICE.catchSpeed * 3.6).toBeCloseTo(10, 9);
    expect(steps(1.5)).toBe(90);
  });
});

describe("the player rams a police car (REQ-061)", () => {
  it("the chase ends 120 s after the last one, not after its start", () => {
    const late = run(chasing(), steps(120) - 1, view(50));
    const rammed = recordIncident(late);
    expect(rammed).toMatchObject({ phase: "chasing", inPhase: 0, step: late.step });
    const almost = run(rammed, steps(120) - 1, view(50));
    expect(almost.phase).toBe("chasing");
    expect(stepChase(almost, view(50)).phase).toBe("leaving");
  });

  it("the time close to a police car and the time far away go on", () => {
    const close = run(chasing(), 60, view(5, slow));
    expect(recordIncident(close)).toMatchObject({ close: 60, inPhase: 0 });
    const far = run(chasing(), 60, view(300));
    expect(recordIncident(far)).toMatchObject({ far: 60 });
  });

  it("starts a chase, also in the quiet time and while the police drive off", () => {
    const parked = recordIncident({ ...hits(NO_CHASE, 2), quietUntil: 900 });
    expect(parked).toMatchObject({ phase: "chasing", hits: [], inPhase: 0, driving: true });
    const leaving = run(chasing(), steps(120), view(50));
    expect(leaving.phase).toBe("leaving");
    expect(recordIncident(leaving)).toMatchObject({ phase: "chasing", inPhase: 0 });
  });

  it("changes nothing while the police hold the player", () => {
    const caught = run(chasing(), steps(1.5), view(5, slow));
    expect(recordIncident(caught)).toBe(caught);
  });
});

describe("start of a chase (REQ-051)", () => {
  it("starts with the fourth hit, not with the third", () => {
    expect(hits(NO_CHASE, 3)).toMatchObject({ phase: "idle", hits: { length: 3 } });
    expect(hits(NO_CHASE, 4)).toMatchObject({ phase: "chasing", hits: [], inPhase: 0 });
  });

  it("counts hits of the last 30 s only", () => {
    const three = hits(NO_CHASE, 3);
    const inTime = run(three, steps(30), view(undefined));
    expect(recordHit(inTime, "lamp:1", inCar).phase).toBe("chasing");
    const late = run(three, steps(30) + 1, view(undefined));
    expect(late.hits).toEqual([]);
    expect(recordHit(late, "lamp:1", inCar)).toMatchObject({ phase: "idle", hits: { length: 1 } });
  });

  it("counts the same object once in 5 s", () => {
    const three = hits(NO_CHASE, 3);
    const early = run(three, steps(5) - 1, view(undefined));
    expect(recordHit(early, "traffic:0", inCar)).toBe(early);
    const again = run(three, steps(5), view(undefined));
    expect(recordHit(again, "traffic:0", inCar).phase).toBe("chasing");
  });

  it("measures the 5 s from the last counted hit of that object", () => {
    let state = recordHit(NO_CHASE, "lamp:1", inCar);
    state = recordHit(run(state, 300, view(undefined)), "lamp:1", inCar);
    state = run(state, 299, view(undefined));
    expect(recordHit(state, "lamp:1", inCar).hits).toHaveLength(2);
  });

  it("counts nothing on foot, on the pogo stick or without an object", () => {
    const three = hits(NO_CHASE, 3);
    expect(recordHit(three, "lamp:1", { enabled: on, driving: false })).toBe(three);
    expect(recordHit(three, undefined, inCar)).toBe(three);
  });

  it("counts no hit while chases are turned off, and forgets the hits before", () => {
    const three = hits(NO_CHASE, 3);
    expect(recordHit(three, "lamp:1", { enabled: off, driving: true })).toBe(three);
    const after = stepChase(three, view(undefined, { enabled: off }));
    expect(after).toMatchObject({ phase: "idle", hits: [], step: 1 });
    expect(recordHit(after, "lamp:1", inCar).phase).toBe("idle");
  });

  it("does not count hits during a chase or a hold", () => {
    const state = chasing();
    expect(recordHit(state, "lamp:1", inCar)).toBe(state);
    const caught = run(state, steps(1.5), view(5, slow));
    expect(caught.phase).toBe("caught");
    expect(recordHit(caught, "lamp:1", inCar)).toBe(caught);
  });

  it("starts no chase while the last police car drives off, but the hits count", () => {
    const leaving = run(chasing(), steps(120), view(50));
    expect(leaving.phase).toBe("leaving");
    const four = hits(leaving, 4);
    expect(four).toMatchObject({ phase: "leaving", hits: { length: 4 } });
    const gone = stepChase(four, view(undefined));
    expect(gone.phase).toBe("idle");
    expect(recordHit(gone, "lamp:9", inCar).phase).toBe("chasing");
  });
});

describe("a chase that somebody calls (REQ-094)", () => {
  it("starts at once, also in the quiet time after a catch, and uses up the hits", () => {
    const called = callPolice({ ...hits(NO_CHASE, 2), quietUntil: 900 }, on);
    expect(called).toMatchObject({ phase: "chasing", hits: [], inPhase: 0, driving: true });
  });

  it("does not start with chases turned off, nor while the police are there already", () => {
    expect(callPolice(NO_CHASE, off)).toBe(NO_CHASE);
    const caught = run(chasing(), steps(1.5), view(5, slow));
    const leaving = run(caught, steps(5), view(5, slow));
    for (const state of [chasing(), caught, leaving]) expect(callPolice(state, on)).toBe(state);
  });
});

describe("catch (REQ-051)", () => {
  it("needs 1.5 s", () => {
    const almost = run(chasing(), steps(1.5) - 1, view(7, slow));
    expect(almost).toMatchObject({ phase: "chasing", close: 89 });
    expect(stepChase(almost, view(7, slow))).toMatchObject({ phase: "caught", inPhase: 0 });
  });

  it("starts the 1.5 s again when the player gets away or speeds up", () => {
    const almost = run(chasing(), 89, view(7, slow));
    expect(stepChase(almost, view(7.01, slow))).toMatchObject({ phase: "chasing", close: 0 });
    const speed = POLICE.catchSpeed;
    for (const fast of [speed, -speed]) {
      const player = { x: 0, z: 0, speed: fast };
      expect(stepChase(almost, view(7, { player }))).toMatchObject({ phase: "chasing", close: 0 });
    }
    for (const crawl of [speed - 0.01, 0.01 - speed]) {
      const player = { x: 0, z: 0, speed: crawl };
      expect(stepChase(almost, view(7, { player })).phase).toBe("caught");
    }
  });

  it("catches a player who leaves the car within 15 m", () => {
    const driving = stepChase(chasing(), view(15));
    expect(stepChase(driving, view(15, { driving: false })).phase).toBe("caught");
    expect(stepChase(driving, view(15.01, { driving: false })).phase).toBe("chasing");
  });

  it("does not catch a player who was on foot before the police car came close", () => {
    const onFoot = stepChase(stepChase(chasing(), view(40)), view(40, { driving: false }));
    expect(stepChase(onFoot, view(14, { driving: false }))).toMatchObject({
      phase: "chasing",
      driving: false,
    });
  });

  it("holds for 5 s, then clears the hits and starts nothing new for 20 s", () => {
    const caught = run(chasing(), steps(1.5), view(5, slow));
    expect(run(caught, steps(5) - 1, view(5, slow)).phase).toBe("caught");
    const free = run(caught, steps(5), view(5, slow));
    expect(free).toMatchObject({ phase: "leaving", hits: [] });
    const quiet = hits(run(free, steps(20) - 1, view(undefined)), 4);
    expect(quiet).toMatchObject({ phase: "idle", hits: { length: 4 } });
    const over = hits(run(free, steps(20), view(undefined)), 4);
    expect(over.phase).toBe("chasing");
  });

  it("holds as long as the arrest scene runs, but never longer than 15 s (REQ-061)", () => {
    const caught = run(chasing(), steps(1.5), view(5, slow));
    const scene = view(5, { ...slow, scene: "on" });
    const long = run(caught, steps(15) - 1, scene);
    expect(long.phase).toBe("caught");
    expect(stepChase(long, scene).phase).toBe("leaving");
    // The end of the scene lets go at once, also before the 5 s are over.
    const early = stepChase(run(caught, 60, scene), view(5, { ...slow, scene: "over" }));
    expect(early).toMatchObject({ phase: "leaving", hits: [] });
    // A scene that did not begin leaves the 5 s as they are.
    expect(stepChase(run(caught, steps(5) - 1, scene), view(5, slow)).phase).toBe("leaving");
  });
});

describe("an officer at a tank that stands (REQ-095)", () => {
  it("catches in the step in which they have the player, once", () => {
    const caught = stepChase(chasing(), view(12, { ...slow, grab: "done" }));
    expect(caught).toMatchObject({ phase: "caught", inPhase: 0 });
    // Also when their car has gone.
    expect(stepChase(chasing(), view(undefined, { grab: "done" })).phase).toBe("caught");
    expect(run(caught, 9, view(12, { ...slow, grab: "done" }))).toMatchObject({
      phase: "caught",
      inPhase: 9,
    });
    for (const phase of ["idle", "leaving"] as const)
      expect(stepChase({ ...NO_CHASE, phase }, view(12, { grab: "done" })).phase).toBe(phase);
  });

  it("holds back the rule of the 1.5 s, which starts when nobody comes", () => {
    const waits = run(chasing(), steps(9), view(5, { ...slow, grab: "on" }));
    expect(waits).toMatchObject({ phase: "chasing", close: 0 });
    const almost = run(waits, steps(1.5) - 1, view(5, slow));
    expect(almost.phase).toBe("chasing");
    expect(stepChase(almost, view(5, slow)).phase).toBe("caught");
  });

  it("does not matter to a player who climbs out within 15 m", () => {
    const driving = stepChase(chasing(), view(14, { grab: "on" }));
    expect(stepChase(driving, view(14, { driving: false })).phase).toBe("caught");
  });
});

describe("a chase of the airplane (REQ-057, A-56)", () => {
  const air = { ...slow, driving: false, flying: true };

  it("never catches it in the air, however slow and close it is", () => {
    const above = run(chasing(), steps(20), view(0, air));
    expect(above).toMatchObject({ phase: "chasing", close: 0 });
  });

  it("does not take the start from the wheel for getting out", () => {
    const driving = stepChase(chasing(), view(5));
    expect(stepChase(driving, view(5, air)).phase).toBe("chasing");
  });

  it("gets away by distance or time, as the car does", () => {
    const almost = run(chasing(), steps(15) - 1, view(250.01, air));
    expect(almost.phase).toBe("chasing");
    expect(stepChase(almost, view(250.01, air)).phase).toBe("leaving");
    const long = run(chasing(), steps(120) - 1, view(50, air));
    expect(long.phase).toBe("chasing");
    expect(stepChase(long, view(50, air)).phase).toBe("leaving");
  });

  it("follows the normal rules after the landing, on foot and in the car", () => {
    const flown = run(chasing(), steps(20), view(5, air));
    for (const driving of [false, true]) {
      const landed = { ...slow, driving };
      const almost = run(flown, steps(1.5) - 1, view(5, landed));
      expect(almost).toMatchObject({ phase: "chasing", close: 89, driving });
      expect(stepChase(almost, view(5, landed)).phase).toBe("caught");
    }
  });
});

describe("escape (REQ-051)", () => {
  it("needs more than 250 m for 15 s in a row", () => {
    const almost = run(chasing(), steps(15) - 1, view(250.01));
    expect(almost).toMatchObject({ phase: "chasing", far: 899 });
    expect(stepChase(almost, view(250)).far).toBe(0);
    expect(stepChase(almost, view(250.01))).toMatchObject({ phase: "leaving", inPhase: 0 });
  });

  it("ends every chase after 120 s", () => {
    const almost = run(chasing(), steps(120) - 1, view(50));
    expect(almost.phase).toBe("chasing");
    expect(stepChase(almost, view(50)).phase).toBe("leaving");
  });

  it("ends after 120 s also when no place for the police car was found", () => {
    const almost = run(chasing(), steps(120) - 1, view(undefined, slow));
    expect(almost).toMatchObject({ phase: "chasing", close: 0, far: 0 });
    const left = stepChase(almost, view(undefined));
    expect(left.phase).toBe("leaving");
    expect(stepChase(left, view(undefined)).phase).toBe("idle");
  });

  it("waits until the police car has gone", () => {
    const leaving = run(chasing(), steps(120), view(50));
    expect(run(leaving, 1000, view(80)).phase).toBe("leaving");
    expect(stepChase(leaving, view(undefined)).phase).toBe("idle");
  });
});

describe("chases turned off (REQ-052)", () => {
  it("ends a chase, a hold and a police car that drives off at once", () => {
    const caught = run(chasing(), steps(1.5), view(5, slow));
    const leaving = run(caught, steps(5), view(5, slow));
    for (const state of [chasing(), caught, leaving]) {
      expect(stepChase(state, view(5, { enabled: off }))).toMatchObject({
        phase: "idle",
        hits: [],
        step: state.step + 1,
        quietUntil: state.quietUntil,
      });
    }
  });
});

describe("hiding in a house (REQ-065, A-64)", () => {
  const hidden = { ...slow, driving: false, flying: true, hidden: true };
  const wait = steps(POLICE.hideTime);

  it("keeps the agreed numbers", () => {
    expect(POLICE).toMatchObject({ hideTime: 20, hideRange: 30 });
  });

  it("makes the police wait at the door for 20 s and then give up", () => {
    const before = run(chasing(), wait - 1, view(6, hidden));
    expect(before.phase).toBe("chasing");
    expect(stepChase(before, view(6, hidden)).phase).toBe("leaving");
  });

  it("counts the time only while the police car is near the house", () => {
    const far = run(chasing(), wait, view(POLICE.hideRange + 1, hidden));
    expect([far.phase, far.hidden]).toEqual(["chasing", 0]);
    expect(run(far, wait, view(POLICE.hideRange, hidden)).phase).toBe("leaving");
  });

  it("starts again when the player comes out and hides once more", () => {
    const almost = run(chasing(), wait - 1, view(20, hidden));
    const out = stepChase(almost, view(20, { ...slow, driving: false }));
    expect([out.phase, out.hidden]).toEqual(["chasing", 0]);
    expect(run(out, wait - 1, view(20, hidden)).phase).toBe("chasing");
  });
});

describe("what counts as a hit (REQ-051)", () => {
  it("names cars, signs, lamps and traffic lights, and leaves bollards out", () => {
    expect(hitKey("traffic", 7)).toBe("traffic:7");
    expect(hitKey("parked", 7)).toBe("parked:7");
    for (const kind of ["sign", "streetName", "lamp", "signal"] as const) {
      expect(hitKey(kind, 3)).toBe(`post:3`);
    }
    expect(hitKey("bollard", 3)).toBeUndefined();
  });

  it("counts a speed camera, which is no post (REQ-094)", () => {
    expect(hitKey("camera", 3)).toBe("camera:3");
  });

  it("finds the parked car whose outline a crash touched", () => {
    const boxes = [
      { x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1 },
      { x: 10, z: 0, heading: Math.PI / 2, halfLength: 2, halfWidth: 1 },
    ];
    expect(parkedCarAt(boxes, [1, 0.5])).toBe(0);
    expect(parkedCarAt(boxes, [8, 0.5])).toBe(1);
    expect(parkedCarAt(boxes, [1.019, 0.5])).toBe(0);
    // A house wall beside a parked car is no hit.
    expect(parkedCarAt(boxes, [1.021, 0.5])).toBeUndefined();
    expect(parkedCarAt([], [0, 0])).toBeUndefined();
  });
});
