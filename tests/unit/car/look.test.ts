// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061, REQ-093, REQ-095: looking around from a vehicle, and back behind it.
import { describe, expect, it, vi } from "vitest";
import { updateChaseCamera } from "../../../src/car/camera";
import {
  AHEAD,
  freeTurn,
  lookView,
  restLook,
  stepLook,
  turnLook,
  type ChaseLook,
} from "../../../src/car/look";
import { bicycle } from "../../../src/car/bicycleSpec";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, tank } from "../../../src/car/spec";

const CAR = { x: 10, z: 20, heading: 0.3, speed: 0, steerAngle: 0 };
const REAR = updateChaseCamera(CAR, 2, 0);
const DRIVES = { seconds: 0.1, speed: 10, back: false, aside: 0, calm: false };
const STANDS = { ...DRIVES, speed: 0 };
const free = () => 0;
const run = (look: ChaseLook, now: typeof DRIVES, seconds: number) => {
  let next = look;
  for (let time = 0; time < seconds - 1e-9; time += now.seconds) next = stepLook(next, now);
  return next;
};
/** Where the eye stands round the car, from the way that the car looks. */
const bearing = ({ x, z }: { x: number; z: number }) => {
  const angle = Math.atan2(CAR.x - x, CAR.z - z) - CAR.heading;
  return Math.atan2(Math.sin(angle), Math.cos(angle));
};
const away = ({ x, z }: { x: number; z: number }) => Math.hypot(x - CAR.x, z - CAR.z);
const show = (look: ChaseLook, touch: (x: number, y: number, z: number) => number = free) =>
  lookView(REAR, CAR, look, 0.1, { touch });

describe("a drag round the vehicle", () => {
  it("turns a full circle, and only a little up and down", () => {
    const quarter = turnLook(AHEAD, 1.5, 0.2);
    expect(quarter).toMatchObject({ yaw: 1.5, pitch: 0.2, held: true, rested: 0 });
    // Within half a turn, so the view swings back the short way.
    expect(turnLook(turnLook(quarter, 1.5, 0), 1, 0).yaw).toBeCloseTo(4 - 2 * Math.PI, 9);
    expect(turnLook(quarter, 0, 9).pitch).toBe(0.6);
    expect(turnLook(quarter, 0, -9).pitch).toBe(-0.3);
  });

  it("stays while the finger is down, and 2 s longer; then it swings back softly", () => {
    const held = run(turnLook(AHEAD, 1, 0.2), DRIVES, 10);
    expect(held).toMatchObject({ yaw: 1, pitch: 0.2 });
    const waits = run(restLook(held), DRIVES, 1.9);
    expect(waits).toMatchObject({ yaw: 1, pitch: 0.2, held: false });
    const swings = run(waits, DRIVES, 0.5);
    expect(swings.yaw).toBeLessThan(0.9);
    expect(swings.yaw).toBeGreaterThan(0.4);
    expect(swings.pitch).toBeLessThan(0.2);
    expect(run(swings, DRIVES, 6)).toMatchObject({ yaw: 0, pitch: 0 });
  });

  it("stays while the vehicle stands or rolls at walking pace, and swings back when it reverses", () => {
    const look = restLook(turnLook(AHEAD, 1, 0));
    expect(run(look, STANDS, 30).yaw).toBe(1);
    expect(run(look, { ...DRIVES, speed: 1.4 }, 30).yaw).toBe(1);
    expect(run(look, { ...DRIVES, speed: 1.5 }, 30).yaw).toBe(0);
    expect(run(look, { ...DRIVES, speed: -3 }, 30).yaw).toBe(0);
  });

  it("jumps back without a swing with reduced motion", () => {
    const look = run(restLook(turnLook(AHEAD, 1, 0.2)), { ...DRIVES, calm: true }, 1.9);
    expect(look.yaw).toBe(1);
    expect(run(look, { ...DRIVES, calm: true }, 0.2)).toMatchObject({ yaw: 0, pitch: 0 });
  });
});

describe("the look back", () => {
  const BACK = { ...STANDS, back: true };
  const turned = ({ yaw, swing }: ChaseLook) => Math.cos(yaw + swing);

  it("swings to the front of the vehicle and home again, or jumps there with reduced motion", () => {
    const first = stepLook(AHEAD, BACK);
    expect(first.swing).toBeGreaterThan(1);
    expect(first.swing).toBeLessThan(Math.PI);
    const back = run(first, BACK, 2);
    expect(turned(back)).toBe(-1);
    expect(run(back, STANDS, 2).swing).toBe(0);
    expect(turned(stepLook(AHEAD, { ...BACK, calm: true }))).toBe(-1);
  });

  it.each([1, -1, 3, -3])("goes the short way from a view that is turned by %s", (yaw) => {
    const from = restLook(turnLook(AHEAD, yaw, 0));
    let look = from;
    for (let i = 0; i < 90; i++) {
      const next = stepLook(look, { ...BACK, speed: 10 });
      // The drag swings home below it, and never spins the view.
      expect(Math.abs(next.swing)).toBeLessThanOrEqual(Math.PI + 1e-9);
      look = next;
    }
    expect(look.yaw).toBe(0);
    expect(turned(look)).toBeCloseTo(-1, 9);
  });
});

describe("the view of a look", () => {
  it("is exactly that of the chase camera without one", () => {
    const { eye, target, reach } = show(AHEAD);
    expect([eye, target, reach]).toEqual([REAR.position, REAR.lookAt, 1]);
  });

  it("stands beside, before and behind the car at the same distance and height", () => {
    for (const yaw of [Math.PI / 2, -Math.PI / 2, Math.PI, 0.4]) {
      const { eye, target } = show({ ...AHEAD, yaw });
      expect(Math.cos(bearing(eye) - yaw)).toBeCloseTo(1, 9);
      expect(away(eye)).toBeCloseTo(away(REAR.position), 9);
      expect([eye.y, target.y]).toEqual([REAR.position.y, REAR.lookAt.y]);
    }
  });

  it("looks past the car at speed, not away from it", () => {
    const fast = updateChaseCamera({ ...CAR, speed: 50 }, 2, 0);
    const { eye, target } = lookView(fast, CAR, { ...AHEAD, yaw: Math.PI }, 0.1, { touch: free });
    const ahead = [Math.sin(CAR.heading), Math.cos(CAR.heading)] as const;
    const along = (p: { x: number; z: number }) =>
      (p.x - CAR.x) * ahead[0] + (p.z - CAR.z) * ahead[1];
    expect(along(eye)).toBeGreaterThan(5);
    expect(along(target)).toBeLessThan(-10);
  });

  it("goes up and down round the car", () => {
    const high = show({ ...AHEAD, pitch: 0.6 }).eye;
    const low = show({ ...AHEAD, pitch: -0.3 }).eye;
    expect(high.y).toBeGreaterThan(REAR.position.y + 2);
    expect(low.y).toBeLessThan(REAR.position.y - 1);
    // Never below the point that it looks at.
    expect(low.y).toBeGreaterThan(REAR.lookAt.y);
    expect(away(high)).toBeLessThan(away(low));
  });

  /** The view after so many pictures of 0.1 s with the same look. */
  const settled = (look: ChaseLook, touch: Parameters<typeof show>[1], pictures = 30) => {
    let now = show(look, touch);
    for (let i = 1; i < pictures; i++) now = show({ ...look, reach: now.reach }, touch);
    return now;
  };

  it("stops before a wall, over the car, and moves out again softly", () => {
    // A wall 3 m to the side of the car.
    const wall = vi.fn((x: number) => (x < CAR.x - 3 ? 1 : 0));
    const look = { ...AHEAD, yaw: Math.PI / 2 - CAR.heading };
    const { eye, reach } = settled(look, wall);
    expect(eye.x).toBeGreaterThanOrEqual(CAR.x - 3);
    expect(eye.x).toBeLessThan(CAR.x - 2.5);
    expect(eye.y).toBe(REAR.position.y);
    const next = show({ ...look, reach });
    expect(next.reach).toBeGreaterThan(reach);
    expect(next.reach).toBeLessThan(0.75);
    // Behind the car no wall is asked for, as before; the rest of the way is soft too.
    wall.mockClear();
    const home = show({ ...AHEAD, reach }, wall);
    expect(wall).not.toHaveBeenCalled();
    expect(home.reach).toBe(next.reach);
    let last = home;
    for (let i = 0; i < 60; i++) last = show({ ...AHEAD, reach: last.reach });
    expect(last.eye).toEqual(REAR.position);
  });

  it("moves in fast before a wall that comes up, and does not jump", () => {
    const wall = (x: number) => (x < CAR.x - 1 ? 1 : 0);
    const look = { ...AHEAD, yaw: Math.PI / 2 - CAR.heading };
    const at = (seconds: number, reach: number) =>
      lookView(REAR, CAR, { ...look, reach }, seconds, { touch: wall }).reach;
    // The way gets 5 m shorter; at 60 pictures a second the first one takes less than 1 m of it.
    const first = at(1 / 60, 1);
    expect(first).toBeLessThan(1);
    expect((1 - first) * away(REAR.position)).toBeLessThan(1);
    let reach = first;
    for (let i = 0; i < 24; i++) reach = at(1 / 60, reach);
    expect(reach * away(REAR.position)).toBeLessThan(1.2);
  });

  it("is never right above the car, where it would have no direction", () => {
    const { eye } = settled({ ...AHEAD, yaw: 1 }, () => 1);
    expect(away(eye)).toBeGreaterThan(0.5);
  });

  it.each([redHatchback, buggy, tank, bus, bicycle])("shows the whole vehicle ($id)", (spec) => {
    const rear = updateChaseCamera(CAR, 2, 0, undefined, spec);
    for (const yaw of [Math.PI / 2, Math.PI]) {
      const look = { ...AHEAD, yaw, pitch: -0.3 };
      const { eye } = lookView(rear, CAR, look, 0.1, { touch: free });
      expect(away(eye)).toBeGreaterThan(spec.length / 2 + 1);
    }
  });
});

describe("the free side of a vehicle that stands (REQ-095)", () => {
  /** A crown round the place of the camera behind the car. */
  const crown = (radius: number) => (x: number, y: number, z: number, ball: number) =>
    Math.max(
      0,
      radius + ball - Math.hypot(x - REAR.position.x, y - REAR.position.y, z - REAR.position.z),
    );

  it("is behind it while nothing is in the way", () => {
    expect(freeTurn(REAR, CAR, { touch: free })).toBe(0);
  });

  it("is the nearest one without leaves in the picture", () => {
    const small = freeTurn(REAR, CAR, { touch: crown(1) });
    const large = freeTurn(REAR, CAR, { touch: crown(4) });
    expect(Math.abs(small)).toBeGreaterThan(0.2);
    expect(Math.abs(large)).toBeGreaterThan(Math.abs(small));
    const { eye } = show({ ...AHEAD, yaw: large });
    expect(crown(4)(eye.x, eye.y, eye.z, 1)).toBe(0);
  });

  it("stays behind it when no side is free", () => {
    expect(freeTurn(REAR, CAR, { touch: () => 1 })).toBe(0);
  });
});
