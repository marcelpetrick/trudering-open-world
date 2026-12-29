// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "../helpers/test";
import { CAR_LENGTH } from "../../../src/car/spec";
import { captureSceneFailure, down, runScene, tap, up } from "../helpers/scene";
import { bodyDistance, carCorners, distance, insideFootprint, wallAt } from "../helpers/sceneWorld";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

// Wall midpoints in metres. They were sampled with the stride-97 unit test from the start
// circle; a wall is found by its midpoint, since the ring order changes when the world grows.
const walkWalls = [
  [-740.574, 328.04],
  [-678.146, -198.027],
  [-718.562, -250.151],
  [-722.025, 101.795],
  [-756.104, -221.64],
  [-629.47, 6.452],
  [-602.7, -508.048],
  [-823.27, 130.25],
  [74.795, 757.197],
  [162.579, 610.326],
] as const;

for (const [index, [x, z]] of walkWalls.entries()) {
  test(`REQ-005 walker stops at wall ${index + 1} (${x}, ${z})`, async ({ page }, info) => {
    const target = wallAt(x, z);
    const { trace, last, atTick } = await runScene(page, info, {
      mode: "walk",
      player: target.start(2),
      ticks: 180,
      inputs: [down("KeyW"), down("ShiftLeft")],
    });
    const contact = trace.find(({ contacts }) =>
      contacts.some(
        ({ actor, obstacle, incomingSpeedMps }) =>
          actor === "player" && obstacle === "wall" && incomingSpeedMps > 0,
      ),
    );
    expect(contact).toBeDefined();
    if (!contact) throw new Error("Expected walker contact.");
    expect(target.segmentDistance(contact.player)).toBeCloseTo(0.3, 3);
    expect(trace.filter(({ player }) => insideFootprint(player))).toEqual([]);
    expect(
      Math.min(...trace.map(({ player }) => target.normalDistance(player))),
    ).toBeGreaterThanOrEqual(0.299);
    expect(target.segmentDistance(last.player)).toBeLessThanOrEqual(0.35);
    expect(
      Math.abs(target.normalDistance(last.player) - target.normalDistance(atTick(179).player)),
    ).toBeLessThan(0.001);
  });
}

test("REQ-005 walks clear with the camera following behind", async ({ page }, info) => {
  const { first, last, trace } = await runScene(page, info, {
    mode: "walk",
    // The spawn's original heading leads into the parked car.
    player: { x: -80.01977188079285, z: -91.36709781989984, heading: -0.1015105130793572 },
    ticks: 120,
    inputs: [down("KeyW")],
  });
  expect(distance(first.player, last.player)).toBeGreaterThanOrEqual(2.5);
  expect(trace.every(({ mode, contacts }) => mode === "walk" && contacts.length === 0)).toBe(true);
  for (const { player, camera } of [first, last]) {
    const along =
      (camera.eye.x - player.x) * Math.sin(player.heading) +
      (camera.eye.z - player.z) * Math.cos(player.heading);
    expect(along).toBeLessThan(-5);
    expect(camera.eye.y - player.y).toBeGreaterThan(2);
  }
});

test("REQ-005 keeps the walker grounded uphill and downhill", async ({ page }, info) => {
  const { first, last, trace } = await runScene(page, info, {
    mode: "walk",
    player: { x: -60, z: -143, heading: (3 * Math.PI) / 2 },
    ticks: 180,
    inputs: [down("KeyW"), up("KeyW", 90), down("KeyS", 90)],
  });
  const peak = Math.max(...trace.map(({ player }) => player.y));
  expect(peak - first.player.y).toBeGreaterThanOrEqual(0.2);
  expect(peak - last.player.y).toBeGreaterThanOrEqual(0.2);
  expect(trace.flatMap(({ contacts }) => contacts)).toEqual([]);
});

test("REQ-006 car stops or rebounds when it hits a wall at 30 km/h", async ({ page }, info) => {
  const target = wallAt(32.334, 9.69);
  const { trace, first } = await runScene(page, info, {
    mode: "car",
    car: { ...target.start(CAR_LENGTH / 2 + 0.6), speedMps: 30 / 3.6 },
    ticks: 90,
    inputs: [],
  });
  expect(first.car.speed).toBe(30 / 3.6);
  const impact = trace.find(({ contacts }) =>
    contacts.some(({ actor, obstacle }) => actor === "car" && obstacle === "wall"),
  );
  if (!impact) throw new Error("Expected car contact at the sampled wall.");
  const incoming =
    (impact.contacts.find(({ obstacle }) => obstacle === "wall")?.incomingSpeedMps ?? NaN) * 3.6;
  expect(incoming).toBeGreaterThanOrEqual(29);
  expect(incoming).toBeLessThanOrEqual(31);
  expect(impact.car.speed).toBeLessThanOrEqual(0);
  expect(impact.car.speed).toBeGreaterThanOrEqual(-0.75);
  const corners = trace.flatMap(({ car }) => carCorners(car));
  expect(
    corners.filter((point) => target.normalDistance(point) < -1e-6 || insideFootprint(point)),
  ).toEqual([]);
  expect(Math.min(...carCorners(impact.car).map(target.normalDistance))).toBeCloseTo(0, 5);
});

test("REQ-006 car stops at a tree trunk", async ({ page }, info) => {
  // Zero-based trees.bin row 8082. The approach is clear of mapped fences and posts.
  const trunk = { x: -84.5, z: -94.9 };
  const { trace } = await runScene(page, info, {
    mode: "car",
    car: { x: trunk.x, z: trunk.z - 7, heading: 0 },
    ticks: 180,
    inputs: [down("KeyW")],
  });
  const impact = trace.find(({ contacts }) =>
    contacts.some(({ actor, obstacle }) => actor === "car" && obstacle === "trunk"),
  );
  if (!impact) throw new Error("Expected car contact at the sampled trunk.");
  expect(
    impact.contacts.find(({ obstacle }) => obstacle === "trunk")?.incomingSpeedMps,
  ).toBeGreaterThan(4);
  expect(impact.car.speed).toBeLessThanOrEqual(0);
  expect(bodyDistance(impact.car, trunk)).toBeCloseTo(0.25, 5);
  expect(Math.min(...trace.map(({ car }) => bodyDistance(car, trunk)))).toBeGreaterThanOrEqual(
    0.25 - 1e-6,
  );
});

test("REQ-006 enters with F, drives on Turnerstraße and gets out with F", async ({
  page,
}, info) => {
  const { first, last, trace, atTick } = await runScene(page, info, {
    mode: "walk",
    ticks: 210,
    inputs: [...tap("KeyF"), down("KeyW"), up("KeyW", 150), ...tap("KeyF", 150)],
  });
  expect(first.mode).toBe("walk");
  expect(trace.slice(1, 151).every(({ mode }) => mode === "car")).toBe(true);
  expect(trace.slice(151).every(({ mode }) => mode === "walk")).toBe(true);
  expect(distance(first.car, last.car)).toBeGreaterThan(3);
  expect(last.car.speed).toBe(0);
  expect(trace.flatMap(({ contacts }) => contacts)).toEqual([]);
  const exit = atTick(151);
  expect(bodyDistance(exit.car, exit.player)).toBeCloseTo(0.5, 1);
  expect(insideFootprint(exit.player)).toBe(false);
  // Surveyed orthophoto corridor along the manifest spawn heading, before the next junction.
  const origin = { x: -83.16047013745579, z: -88.89093815658724 };
  const heading = -0.9087856784207163;
  const road = trace
    .flatMap(({ car }) => carCorners(car))
    .map(({ x, z }) => {
      const dx = x - origin.x;
      const dz = z - origin.z;
      return {
        side: dx * Math.cos(heading) - dz * Math.sin(heading),
        along: dx * Math.sin(heading) + dz * Math.cos(heading),
      };
    });
  expect(
    road.filter(({ side, along }) => Math.abs(side) > 1.5 || along < -2.1 || along > 20),
  ).toEqual([]);
});

test("REQ-006 F leaves the car parked when the player is 4.10 m away", async ({ page }, info) => {
  const { first, trace } = await runScene(page, info, {
    mode: "walk",
    player: { x: -78.30960921805439, z: -92.67136780685507, heading: -0.9087856784207163 },
    ticks: 30,
    inputs: tap("KeyF"),
  });
  expect(bodyDistance(first.car, first.player)).toBeCloseTo(4.1, 6);
  expect(insideFootprint(first.player)).toBe(false);
  expect(trace.map(({ mode }) => mode)).toEqual(Array(31).fill("walk"));
  expect(trace.map(({ car }) => car)).toEqual(Array(31).fill(first.car));
});

/** V twice: up with the airplane, forward, and out of it high up, then time to come down. */
const UP_AND_OUT = [...tap("KeyV"), down("KeyW"), up("KeyW", 45), ...tap("KeyV", 45)];
const DOWN_AGAIN = 300;
const underParachute = (tick: number) => tick > 45;
/** How far up (radians) the camera looks. */
const lookingUp = ({ camera: { eye, target } }: SceneState) =>
  Math.atan2(target.y - eye.y, Math.hypot(target.x - eye.x, target.z - eye.z));

test("REQ-005 REQ-071 flies up and returns to a grounded walker with V", async ({ page }, info) => {
  const { first, last, trace, atTick } = await runScene(
    page,
    info,
    {
      mode: "walk",
      player: { x: -60, z: -143, heading: (3 * Math.PI) / 2 },
      walkPitch: -0.35,
      ticks: DOWN_AGAIN,
      inputs: UP_AND_OUT,
    },
    undefined,
    "",
    underParachute,
  );
  const fly = trace.slice(1, 46);
  expect(fly.every(({ mode }) => mode === "fly")).toBe(true);
  expect(fly.map(({ player }) => player)).toEqual(Array(45).fill(first.player));
  expect(atTick(45).camera.eye.y - first.camera.eye.y).toBeGreaterThanOrEqual(3);
  expect(trace.slice(46).every(({ mode }) => mode === "walk")).toBe(true);
  // High up when V is pressed, on its feet at the end.
  expect(atTick(46).player.y - atTick(46).player.groundY).toBeGreaterThan(3);
  expect(last.player.y).toBeCloseTo(last.player.groundY, 6);
  // REQ-075: the ground stops the camera, so the point that it looks at rises above the 1.5 m of the
  // figure, and the view keeps the 0.35 radians up. The flight changes nothing in it.
  expect(lookingUp(first)).toBeCloseTo(0.35, 6);
  expect(lookingUp(last)).toBeCloseTo(0.35, 6);
  const { eye, target } = last.camera;
  expect(Math.hypot(target.x - last.player.x, target.z - last.player.z)).toBeCloseTo(0, 6);
  expect(target.y - last.player.y).toBeGreaterThan(1.5);
  expect(Math.hypot(target.x - eye.x, target.y - eye.y, target.z - eye.z)).toBeCloseTo(6, 6);
  expect(last.camera.eye.y).toBeGreaterThan(last.player.y);
});

test("REQ-006 REQ-071 flies up from the car and comes back on foot with V", async ({
  page,
}, info) => {
  const { first, last, trace, atTick } = await runScene(
    page,
    info,
    { mode: "car", ticks: DOWN_AGAIN, inputs: UP_AND_OUT },
    undefined,
    "",
    underParachute,
  );
  expect(trace.slice(1, 46).every(({ mode }) => mode === "fly")).toBe(true);
  expect(atTick(45).camera.eye.y - first.camera.eye.y).toBeGreaterThanOrEqual(3);
  expect(trace.slice(46).every(({ mode }) => mode === "walk")).toBe(true);
  expect(atTick(46).player.y - atTick(46).player.groundY).toBeGreaterThan(3);
  expect(last.player.y).toBeCloseTo(last.player.groundY, 6);
  expect(last.camera.target.y - last.player.y).toBeCloseTo(1.5, 6);
  // The car stays where it was left.
  expect(trace.map(({ car }) => car)).toEqual(Array(DOWN_AGAIN + 1).fill(first.car));
});
