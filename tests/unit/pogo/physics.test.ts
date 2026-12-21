// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { STEP, type WalkerWorld } from "../../../src/game/walker";
import {
  AIR_CONTROL,
  BIG_HEIGHT,
  CHARGE_SECONDS,
  CONTACT_TICKS,
  GRAVITY,
  GROUND_CONTROL,
  HOP_HEIGHT,
  POGO_RUN_SPEED,
  POGO_SPEED,
  blendPogo,
  jumpHeight,
  mountPogo,
  pogoVelocity,
  springCompression,
  stepCharge,
  stepPogo,
  takeoffSpeed,
  type PogoInput,
  type PogoState,
} from "../../../src/pogo/physics";

const flat: WalkerWorld = { resolve: (_px, _pz, x, z) => ({ x, z }), heightAt: () => 2 };
const still: PogoInput = { forward: 0, strafe: 0, run: false, jump: false };
const ahead: PogoInput = { forward: 1, strafe: 0, run: true, jump: true };

function mounted(world = flat, x = 0, z = 0): PogoState {
  return mountPogo({ x, z, heading: 0, vx: 0, vz: 0 }, world);
}

/** Steps until the next takeoff (returns the state of that tick). */
function untilTakeoff(state: PogoState, input: PogoInput, world = flat): PogoState {
  let next = state;
  for (let i = 0; i < 1000; i++) {
    next = stepPogo(next, input, 0, world);
    if (next.bounces > state.bounces) return next;
  }
  throw new Error("No takeoff.");
}

/** Steps from a takeoff to the landing; returns the landing state and the highest tip. */
function flight(state: PogoState, input: PogoInput, world = flat, yaw = 0) {
  let next = state;
  let peak = state.y;
  let ticks = 0;
  do {
    next = stepPogo(next, input, yaw, world);
    peak = Math.max(peak, next.y);
    ticks++;
  } while (next.airborne && ticks < 1000);
  return { landing: next, peak, ticks };
}

describe("constants", () => {
  it("hops 0.5 m, jumps 2.5 m charged, under 9.81 m/s² gravity", () => {
    expect([GRAVITY, HOP_HEIGHT, BIG_HEIGHT, CHARGE_SECONDS, CONTACT_TICKS]).toEqual([
      9.81, 0.5, 2.5, 0.5, 6,
    ]);
  });
  it("moves 2.5 m/s, 5.6 m/s with Shift, and steers less in the air than on the ground", () => {
    expect([POGO_SPEED, POGO_RUN_SPEED, AIR_CONTROL, GROUND_CONTROL]).toEqual([2.5, 5.6, 1.5, 8]);
  });
});

describe("jumpHeight and takeoffSpeed", () => {
  it("blends the hop into the big jump by the charge, clamped to 0..1", () => {
    expect([-1, 0, 0.5, 1, 2].map(jumpHeight)).toEqual([0.5, 0.5, 1.5, 2.5, 2.5]);
  });
  it("gives the upward speed that reaches the height", () => {
    expect(takeoffSpeed(2.5)).toBeCloseTo(Math.sqrt(2 * 9.81 * 2.5), 12);
    expect(takeoffSpeed(0.5) ** 2 / (2 * GRAVITY)).toBeCloseTo(0.5, 12);
  });
});

describe("stepCharge", () => {
  it("fills in 0.5 s while held, stays full, and empties when released", () => {
    let charge = 0;
    for (let i = 0; i < 15; i++) charge = stepCharge(charge, true, STEP);
    expect(charge).toBeCloseTo(0.5, 12);
    for (let i = 0; i < 30; i++) charge = stepCharge(charge, true, STEP);
    expect(charge).toBe(1);
    expect(stepCharge(0.8, false, STEP)).toBe(0);
  });
});

describe("pogoVelocity", () => {
  it("is zero without input and follows the camera yaw like walking", () => {
    expect(pogoVelocity(still, 1)).toEqual({ x: 0, z: 0 });
    const forward = pogoVelocity({ ...still, forward: 1 }, 0);
    expect(forward.x).toBeCloseTo(0, 12);
    expect(forward.z).toBeCloseTo(2.5, 12);
    const fast = pogoVelocity({ ...still, strafe: 1, run: true }, 0);
    expect(fast.x).toBeCloseTo(-5.6, 12);
    expect(fast.z).toBeCloseTo(0, 12);
  });
});

describe("mountPogo", () => {
  it("stands the stick on the ground at the walker, keeping its heading and ground speed", () => {
    expect(mountPogo({ x: 1, z: -3, heading: 0.3, vx: 1, vz: -0.5 }, flat)).toEqual({
      x: 1,
      y: 2,
      z: -3,
      vx: 1,
      vy: 0,
      vz: -0.5,
      heading: 0.3,
      airborne: false,
      contact: 0,
      charge: 0,
      bounces: 0,
      lastJump: 0,
    });
  });
});

describe("the jump arc", () => {
  it("takes off after the spring contact with the hop speed", () => {
    let state = mounted();
    for (let i = 1; i < CONTACT_TICKS; i++) {
      state = stepPogo(state, still, 0, flat);
      expect(state).toMatchObject({ airborne: false, contact: i, y: 2, vy: 0, bounces: 0 });
    }
    state = stepPogo(state, still, 0, flat);
    expect(state).toMatchObject({ airborne: true, contact: 0, y: 2, bounces: 1, lastJump: 0.5 });
    expect(state.vy).toBe(takeoffSpeed(0.5));
  });

  it("hops about 0.5 m high and lands on the ground again, over and over", () => {
    let state = mounted();
    for (let jump = 0; jump < 5; jump++) {
      state = untilTakeoff(state, still);
      const { landing, peak, ticks } = flight(state, still);
      expect(peak - 2).toBeGreaterThan(0.49);
      expect(peak - 2).toBeLessThanOrEqual(0.5);
      // 2 v0 / g = 0.639 s: 39 ticks of 1/60 s.
      expect(ticks).toBe(39);
      expect(landing).toMatchObject({ airborne: false, contact: 0, y: 2, vy: 0 });
      state = landing;
    }
    expect(state.bounces).toBe(5);
  });

  it("follows the ballistic arc exactly between the ticks", () => {
    const start = untilTakeoff(mounted(), still);
    const next = stepPogo(start, still, 0, flat);
    expect(next.y).toBeCloseTo(2 + start.vy * STEP - 0.5 * GRAVITY * STEP * STEP, 12);
    expect(next.vy).toBeCloseTo(start.vy - GRAVITY * STEP, 12);
  });
});

describe("the charged jump", () => {
  it("jumps about 2.5 m high after holding Space for 0.5 s", () => {
    let state = mounted();
    for (let i = 0; i < 30; i++) state = stepPogo(state, { ...still, jump: i < 29 }, 0, flat);
    // Released one tick before the takeoff: the charge is gone, so it is only a hop.
    state = untilTakeoff(state, still);
    expect(state.lastJump).toBe(0.5);
    state = untilTakeoff(state, { ...still, jump: true });
    expect(state.lastJump).toBe(2.5);
    const { peak } = flight(state, { ...still, jump: true });
    expect(peak - 2).toBeGreaterThan(2.48);
    expect(peak - 2).toBeLessThanOrEqual(2.5);
  });

  it("covers about 8 m at full speed", () => {
    const running: PogoState = { ...mounted(), vz: POGO_RUN_SPEED, charge: 1 };
    const takeoff = untilTakeoff(running, ahead);
    expect(takeoff.lastJump).toBe(2.5);
    const { landing, ticks } = flight(takeoff, ahead);
    // 2 v0 / g = 1.428 s: 86 ticks.
    expect(ticks).toBe(86);
    expect(landing.z - takeoff.z).toBeCloseTo(86 * STEP * POGO_RUN_SPEED, 9);
    expect(landing.z - takeoff.z).toBeGreaterThan(7.9);
    expect(landing.z - takeoff.z).toBeLessThan(8.1);
  });
});

describe("air control", () => {
  const left: PogoInput = { ...still, strafe: -1 };
  it("steers with the air rate while flying", () => {
    const flying = untilTakeoff(mounted(), still);
    const next = stepPogo(flying, left, 0, flat);
    expect(next.vx).toBeCloseTo(2.5 * (1 - Math.exp(-AIR_CONTROL * STEP)), 9);
    expect(next.vz).toBe(0);
  });
  it("steers with the stronger ground rate on the spring", () => {
    const next = stepPogo(mounted(), left, 0, flat);
    expect(next.vx).toBeCloseTo(2.5 * (1 - Math.exp(-GROUND_CONTROL * STEP)), 9);
  });
  it("keeps most of its speed in the air without input", () => {
    const flying = { ...untilTakeoff(mounted(), still), vz: 4 };
    const next = stepPogo(flying, still, 0, flat);
    expect(next.vz).toBeCloseTo(4 * Math.exp(-AIR_CONTROL * STEP), 9);
  });
});

describe("landings follow the ground", () => {
  for (const slope of [0.1, -0.1]) {
    it(`lands on the ground height on a slope of ${slope}`, () => {
      const hill: WalkerWorld = { ...flat, heightAt: (_x, z) => slope * z };
      let state = mounted(hill);
      for (let jump = 0; jump < 4; jump++) {
        state = untilTakeoff(state, { ...still, forward: 1 }, hill);
        state = flight(state, { ...still, forward: 1 }, hill).landing;
        expect(state.y).toBe(slope * state.z);
      }
      expect(state.z).toBeGreaterThan(4);
    });
  }

  it("rises onto higher ground while climbing and lands on it", () => {
    const kerb: WalkerWorld = { ...flat, heightAt: (_x, z) => (z > 1 ? 0.3 : 0) };
    const rising: PogoState = { ...mounted(kerb), z: 0.99, vz: 5, y: 0.1, vy: 3, airborne: true };
    const next = stepPogo(rising, still, 0, kerb);
    expect(next).toMatchObject({ y: 0.3, airborne: true });
    expect(next.vy).toBeCloseTo(3 - GRAVITY * STEP, 12);
    const { landing } = flight(next, still, kerb);
    expect(landing).toMatchObject({ y: 0.3, airborne: false });
  });
});

describe("walls", () => {
  it("stop the stick and its speed into the wall, also in the air", () => {
    const walled: WalkerWorld = {
      ...flat,
      resolve: (_px, _pz, x, z) => ({ x, z: Math.min(z, 3) }),
    };
    let state = mounted(walled);
    for (let i = 0; i < 300; i++) state = stepPogo(state, ahead, 0, walled);
    expect(state.z).toBe(3);
    expect(state.vz).toBe(0);
  });
});

describe("heading", () => {
  it("turns to the steering direction and keeps it without input", () => {
    let state = mounted();
    for (let i = 0; i < 60; i++) state = stepPogo(state, { ...still, strafe: 1 }, 0, flat);
    expect(state.heading).toBeCloseTo(-Math.PI / 2, 2);
    const kept = stepPogo(state, still, 0, flat);
    expect(kept.heading).toBe(state.heading);
  });
  it("turns the short way across ±π", () => {
    const facing = { ...mounted(), heading: Math.PI - 0.1 };
    const next = stepPogo(facing, { ...still, forward: 1 }, -Math.PI + 0.1, flat);
    expect(next.heading).toBeGreaterThan(Math.PI - 0.1);
    const back = { ...mounted(), heading: -Math.PI + 0.1 };
    const other = stepPogo(back, { ...still, forward: 1 }, Math.PI - 0.1, flat);
    expect(other.heading).toBeLessThan(-Math.PI + 0.1);
  });
});

describe("springCompression", () => {
  it("is 0 in the air and swells to 1 in the middle of the contact", () => {
    const flying = untilTakeoff(mounted(), still);
    expect(springCompression(flying)).toBe(0);
    expect([0, 3, 6].map((contact) => springCompression({ ...mounted(), contact }))).toEqual([
      0,
      1,
      Math.sin(Math.PI),
    ]);
  });
});

describe("blendPogo", () => {
  it("blends the position, the spring and the heading between two ticks", () => {
    const a = { ...mounted(), x: 0, y: 1, z: 0, heading: Math.PI - 0.1, contact: 0 };
    const b = { ...a, x: 2, y: 3, z: -4, heading: -Math.PI + 0.1, contact: 3 };
    const frame = blendPogo(a, b, 0.5);
    expect(frame).toMatchObject({ x: 1, y: 2, z: -2, spring: 0.5 });
    expect(Math.abs(frame.heading)).toBeCloseTo(Math.PI, 12);
    const out = { x: 0, y: 0, z: 0, heading: 0, spring: 0 };
    expect(blendPogo(a, b, 1, out)).toBe(out);
    expect(out).toMatchObject({ x: 2, y: 3, z: -4, spring: 1 });
    // The heading turns on across ±π rather than back the long way.
    expect(out.heading).toBeCloseTo(Math.PI + 0.1, 12);
  });
});
