// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the camera behind the airplane, never in a house or below the ground.
import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { CHASE_BASE_FOV } from "../../../src/car/camera";
import { EYE_RADIUS } from "../../../src/game/eyeWay";
import { FAST_SPEED, SPEED } from "../../../src/plane/flight";
import { dropFrom } from "../../../src/throws/flight";
import {
  newPlaneCamera,
  showsPlane,
  turnPlaneCamera,
  updatePlaneCamera,
  zoomPlaneCamera,
  type PlaneCamera,
} from "../../../src/plane/camera";
import type { SolidSource } from "../../../src/plane/solids";
import { house, inBox, solidsOf } from "./fixtures";

const pose = (x: number, y: number, z: number, heading = 0) => ({
  x,
  y,
  z,
  heading,
  pitch: 0,
  bank: 0,
});
function settle(
  camera: PlaneCamera,
  at: ReturnType<typeof pose>,
  source: Partial<SolidSource> = {},
  frames = 240,
  moving = false,
) {
  const solids = solidsOf(source);
  solids.prepare(at.x, at.z);
  for (let i = 0; i < frames; i++) updatePlaneCamera(camera, at, 1 / 60, moving, solids);
  return camera;
}
const distance = ({ eye, target }: PlaneCamera) =>
  Math.hypot(eye.x - target.x, eye.y - target.y, eye.z - target.z);

describe("REQ-057 plane camera", () => {
  it("looks at the plane from behind and above", () => {
    const { eye, target } = settle(newPlaneCamera(0), pose(0, 50, 0));
    expect(target.x).toBe(0);
    expect(target.z).toBe(0);
    expect(eye.x).toBeCloseTo(0, 10);
    expect(eye.z).toBeLessThan(-5);
    expect(eye.y).toBeGreaterThan(51);
  });

  it("follows a turn a little later", () => {
    const camera = newPlaneCamera(0);
    settle(camera, pose(0, 50, 0, 1), {}, 6);
    const early = Math.atan2(-camera.eye.x, -camera.eye.z);
    expect(early).toBeGreaterThan(0.1);
    expect(early).toBeLessThan(0.7);
    settle(camera, pose(0, 50, 0, 1));
    expect(Math.atan2(-camera.eye.x, -camera.eye.z)).toBeCloseTo(1, 2);
  });

  it("turns with the drag and swings back behind the plane once it flies", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 1, 0.2);
    settle(camera, pose(0, 50, 0));
    expect(Math.atan2(-camera.eye.x, -camera.eye.z)).toBeCloseTo(1, 3);
    turnPlaneCamera(camera, 0, 0);
    settle(camera, pose(0, 50, 0), {}, 30, true);
    // Shortly after the drag the view stays, so the player can look around in flight.
    expect(Math.atan2(-camera.eye.x, -camera.eye.z)).toBeCloseTo(1, 3);
    settle(camera, pose(0, 50, 0), {}, 480, true);
    expect(Math.abs(camera.eye.x)).toBeLessThan(0.1);
    turnPlaneCamera(camera, 0, 9);
    settle(camera, pose(0, 50, 0));
    expect(camera.eye.z).toBeLessThan(0);
  });

  it("swings back the short way after more than half a turn", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 2 * Math.PI + 0.5, 0);
    settle(camera, pose(0, 50, 0), {}, 120, true);
    expect(camera.look.yaw).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  it("zooms between 4 m and 40 m", () => {
    const camera = newPlaneCamera(0);
    zoomPlaneCamera(camera, -10_000);
    expect(distance(settle(camera, pose(0, 90, 0)))).toBeCloseTo(4, 2);
    zoomPlaneCamera(camera, 100_000);
    expect(distance(settle(camera, pose(0, 90, 0), {}, 900))).toBeCloseTo(40, 1);
  });

  it("stays above the ground when it looks up from below", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 0, -9);
    const { eye } = settle(camera, pose(0, 1.1, 0));
    expect(eye.y).toBeGreaterThanOrEqual(EYE_RADIUS - 1e-3);
  });

  it("REQ-075 looks 45 degrees up at the sky in the air", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 0, -9);
    const { eye, target } = settle(camera, pose(0, 60, 0));
    expect(Math.atan2(target.y - eye.y, target.z - eye.z)).toBeCloseTo(Math.PI / 4, 9);
  });

  it("comes closer in front of a wall at once, and moves back slowly", () => {
    const wall = { x0: -10, x1: 10, z0: -9, z1: -3, top: 20 };
    const source = { houses: [house(wall)] };
    const camera = settle(newPlaneCamera(0), pose(0, 8, 40), source);
    const free = distance(camera);
    settle(camera, pose(0, 8, 0), source, 1);
    const { eye } = camera;
    expect(inBox(wall, eye.x, eye.y, eye.z)).toBe(false);
    expect(eye.z).toBeGreaterThan(-3);
    const near = distance(camera);
    expect(near).toBeLessThan(free - 2);
    settle(camera, pose(0, 8, 40), source, 1);
    expect(distance(camera)).toBeLessThan(near + 1);
    settle(camera, pose(0, 8, 40), source);
    expect(distance(camera)).toBeCloseTo(free, 1);
  });

  const back = (top: number) => house({ x0: -20, x1: 20, z0: -9, z1: -1.2, top });
  it("goes over a wall right behind the plane, and back when there is room again", () => {
    const source = { houses: [back(30)] };
    const camera = settle(newPlaneCamera(0), pose(0, 8, 0), source);
    expect(distance(camera)).toBeGreaterThanOrEqual(3);
    expect(camera.eye.y).toBeGreaterThan(10);
    expect(camera.eye.x).toBeCloseTo(0, 10);
    settle(camera, pose(0, 8, 40), source);
    expect(camera.detour).toEqual({ index: 0, yaw: 0, pitch: 0 });
    expect(distance(camera)).toBeCloseTo(7, 1);
  });

  it("goes beside the plane when a roof blocks the way over the wall", () => {
    const roof = house({ x0: -20, x1: 20, z0: -20, z1: 20, top: 0 }).translate(0, 11.7, 0);
    const source = { houses: [back(30), roof] };
    for (const solid of source.houses) solid.computeBoundingSphere();
    const camera = settle(newPlaneCamera(0), pose(0, 8, 0), source);
    expect(distance(camera)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(camera.eye.x)).toBeGreaterThan(2);
    // It stays on that side instead of swinging to and fro.
    const { index } = camera.detour;
    expect(index).toBeGreaterThan(3);
    for (let frame = 0; frame < 60; frame++) {
      settle(camera, pose(0, 8, frame / 100), source, 1);
      expect(camera.detour.index).toBe(index);
    }
  });

  it("takes the longest way when none has room, and hides the plane when that is too short", () => {
    const camera = newPlaneCamera(0);
    // A bare shell around the plane: the eye gets 1 m out, and 2.4 m straight up.
    const shell = {
      touch: (x: number, y: number, z: number) => (Math.hypot(x, z) > 0.9 || y > 10.9 ? 1 : 0),
    };
    for (let i = 0; i < 240; i++) updatePlaneCamera(camera, pose(0, 8, 0), 1 / 60, false, shell);
    expect(camera.detour.index).toBe(3);
    expect(showsPlane(camera)).toBe(true);
    const tight = { touch: (x: number, y: number, z: number) => Math.hypot(x, y - 8.4, z) - 1 };
    updatePlaneCamera(camera, pose(0, 8, 0), 1 / 60, false, tight);
    expect(distance(camera)).toBeLessThan(1.1);
    expect(showsPlane(camera)).toBe(false);
  });

  it("asks for no more places than before while the way behind the plane is free", () => {
    let asked = 0;
    const open = { touch: () => (asked++, 0) };
    updatePlaneCamera(newPlaneCamera(0), pose(0, 50, 0), 1 / 60, true, open);
    // 7 m in steps of 0.3 m.
    expect(asked).toBe(24);
  });
});

describe("REQ-096 the camera of the airplane looks at a balloon that falls", () => {
  /** How high a place is in the picture: -1 is the lower edge, 1 the upper one. */
  const heightInPicture = (
    { eye, target }: PlaneCamera,
    at: { x: number; y: number; z: number },
  ) => {
    const camera = new PerspectiveCamera(CHASE_BASE_FOV, 16 / 9, 0.2, 1000);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.lookAt(target.x, target.y, target.z);
    camera.updateMatrixWorld();
    return new Vector3(at.x, at.y, at.z).project(camera).y;
  };

  /** Drops a balloon so high up at 22 m/s; the plane flies on. Gives the camera when it bursts. */
  function dropped(height: number) {
    const [camera, solids] = [newPlaneCamera(0), solidsOf({})];
    const at = pose(0, height, 0);
    settle(camera, at);
    const ball = dropFrom({ ...at, vx: 0, vy: 0, vz: 22 }, "water", 0);
    let lowest = 1;
    while (ball.y > 0) {
      ball.vy -= 9.81 / 60;
      ball.y += ball.vy / 60;
      ball.z += ball.vz / 60;
      at.z += 22 / 60;
      camera.watched = [ball];
      solids.prepare(at.x, at.z);
      updatePlaneCamera(camera, at, 1 / 60, true, solids);
      lowest = Math.min(lowest, heightInPicture(camera, ball));
    }
    return { camera, at, ball, lowest, solids };
  }

  it.each([12, 30, 45, 60, 100, 200])(
    "from %i m up the balloon and the plane stay in view",
    (height) => {
      const { camera, at, lowest } = dropped(height);
      expect(lowest).toBeGreaterThan(-0.97);
      expect(heightInPicture(camera, at)).toBeLessThan(0.9);
    },
  );

  it("does not move for a balloon that is in view anyway", () => {
    const { camera } = dropped(12);
    expect(camera.dip).toBe(0);
  });

  it("looks ahead again when the balloon has burst", () => {
    const { camera, at, solids } = dropped(100);
    expect(camera.dip).toBeGreaterThan(0.2);
    camera.watched = [];
    for (let i = 0; i < 240; i++) updatePlaneCamera(camera, at, 1 / 60, true, solids);
    expect(camera.dip).toBe(0);
    expect(camera.target).toMatchObject({ x: at.x, y: at.y + 0.4, z: at.z });
  });

  /**
   * The same drop at another speed, until the view has come to rest: how the view turns after the
   * burst, and for how long (s) the splash is in the picture. The camera hears of it for 1.5 s.
   */
  function splashed(height: number, speed: number) {
    const [camera, solids] = [newPlaneCamera(0), solidsOf({})];
    const at = pose(0, height, 0);
    settle(camera, at);
    const ball = dropFrom({ ...at, vx: 0, vy: 0, vz: speed }, "water", 0);
    const dips = [camera.dip];
    /** The turn down (rad) while the splash was not in the picture before. */
    let blind = 0;
    let seconds = 0;
    const picture = (watched: PlaneCamera["watched"]) => {
      at.z += speed / 60;
      camera.watched = watched;
      updatePlaneCamera(camera, at, 1 / 60, true, solids);
      dips.push(camera.dip);
    };
    for (;;) {
      ball.vy -= 9.81 / 60;
      ball.y += ball.vy / 60;
      ball.z += ball.vz / 60;
      // As in the game: from the step of the burst on there is only the splash.
      if (ball.y <= 0) break;
      picture([ball]);
    }
    const atBurst = camera.dip;
    const splash = { x: 0, y: 0, z: ball.z, on: "ground" };
    const seen = () => Math.abs(heightInPicture(camera, splash)) < 1;
    for (let i = 0; i < 90; i++) {
      const [before, was] = [camera.dip, seen()];
      picture([splash]);
      if (!was) blind += Math.max(0, camera.dip - before);
      if (seen()) seconds += 1 / 60;
    }
    for (let i = 0; i < 300; i++) picture([]);
    const turns = dips.slice(1).map((dip, i) => dip - (dips[i] as number));
    const ways = turns.filter(Boolean).map(Math.sign);
    const changes = ways.filter((way, i) => i > 0 && way !== ways[i - 1]).length;
    return { atBurst, most: Math.max(...dips), blind, seconds, turns, changes, end: camera.dip };
  }
  const HEIGHTS = [12, 25, 40, 60, 120, 200];
  /** Backwards at full speed, hovering, ahead, and with Shift. */
  const SPEEDS = [-8, 0, SPEED, FAST_SPEED];
  const DROPS = HEIGHTS.flatMap((height) => SPEEDS.map((speed) => [height, speed] as const));

  it.each(DROPS)("from %i m at %d m/s it never turns down for a splash out of view", (...drop) => {
    const { blind, changes, turns, most, end } = splashed(...drop);
    // One frame may pass until the camera knows.
    expect(blind).toBeLessThan(0.01);
    // Down once and up once, softly: at most 40 degrees in a second.
    expect(changes).toBeLessThanOrEqual(1);
    expect(Math.max(...turns.map(Math.abs))).toBeLessThan((40 * Math.PI) / 180 / 60);
    expect(most).toBeLessThanOrEqual(0.4);
    expect(end).toBe(0);
  });

  it.each(SPEEDS)("from a low height the view stays as it is, at %d m/s", (speed) => {
    for (const height of [12, 25]) expect(splashed(height, speed).most).toBe(0);
  });

  it("goes on down with the splash of a high drop, about 1 s in view", () => {
    const { seconds, atBurst, most } = splashed(60, SPEED);
    expect(seconds).toBeGreaterThan(0.9);
    expect(most).toBeGreaterThan(atBurst + 0.1);
    // Hovering, it sees the splash to its end.
    for (const height of HEIGHTS) expect(splashed(height, 0).seconds).toBeCloseTo(1.5, 5);
  });

  it("does not follow a splash that has left the picture at the side or behind", () => {
    const place = { x: 0, y: 0, z: 40 };
    const camera = newPlaneCamera(0);
    camera.watched = [place];
    const { dip } = settle(camera, pose(0, 60, 0));
    expect(dip).toBeGreaterThan(0.1);
    camera.watched = [{ ...place, on: "ground" }];
    expect(settle(camera, pose(0, 60, 0)).dip).toBe(dip);
    // It is lost for good, also when the view comes back to it.
    settle(camera, pose(0, 60, 0, Math.PI / 2));
    expect(camera.dip).toBe(0);
    expect(settle(camera, pose(0, 60, 0)).dip).toBe(0);
  });

  it("turns only the view: the eye stays where it was, and the view as long", () => {
    const [camera, plain] = [newPlaneCamera(0), newPlaneCamera(0)];
    camera.watched = [{ x: 0, y: 0, z: 40 }];
    settle(camera, pose(0, 100, 0));
    settle(plain, pose(0, 100, 0));
    expect(camera.eye).toEqual(plain.eye);
    expect(distance(camera)).toBeCloseTo(distance(plain), 9);
    expect(camera.target.x).toBeCloseTo(0, 9);
    expect(camera.target.y).toBeLessThan(plain.target.y - 1);
  });

  it("turns nothing while the eye has no room at all", () => {
    const camera = newPlaneCamera(0);
    camera.watched = [{ x: 0, y: 0, z: 40 }];
    settle(camera, pose(0, 100, 0));
    camera.boom = 0;
    const shut = { ...solidsOf({}), touch: () => 1 };
    updatePlaneCamera(camera, pose(0, 100, 0), 1 / 60, false, shut);
    expect(camera.boom).toBe(0);
    expect(camera.target).toEqual({ x: 0, y: 100.4, z: 0 });
  });

  it("does not look for a balloon behind it", () => {
    const camera = newPlaneCamera(0);
    camera.watched = [{ x: 0, y: 0, z: -40 }];
    expect(settle(camera, pose(0, 100, 0)).dip).toBe(0);
  });
});
