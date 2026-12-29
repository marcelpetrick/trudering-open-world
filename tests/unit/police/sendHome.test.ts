// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-100: the way back to the start after a wrong answer.
import { expect, it, vi } from "vitest";
import { newCarSession, type CarPose } from "../../../src/car/session";
import { IDLE_PICNIC } from "../../../src/picnic/state";
import { POUND } from "../../../src/police/quiz";
import { createWayHome } from "../../../src/police/sendHome";
import { flatGame } from "../game/flatGame";

const HOME: CarPose = { x: -80, z: -90, heading: 1.2 };

function setup(start: Parameters<typeof flatGame>[1] = {}) {
  const game = flatGame({}, { mode: { ground: "car", flying: false }, ...start });
  const order: string[] = [];
  const said = (name: string) => vi.fn(() => void order.push(name));
  const streets = {
    update: vi.fn(() => Promise.resolve()),
    settled: vi.fn(() => Promise.resolve()),
  };
  const look = { settled: vi.fn(() => Promise.resolve()) };
  const options = {
    ...{ home: HOME, streets, look, placeCar: vi.fn() },
    ...{ failErrand: said("errand"), leaveHouse: said("house"), leavePogo: said("pogo") },
    resetCar: vi.fn((pose: CarPose) => {
      order.push("car");
      game.play.session = newCarSession(pose);
    }),
  };
  return { ...game, order, options, streets, look, way: createWayHome(game, options) };
}

it("REQ-100 puts the player at the start on foot, and the vehicle off the map", () => {
  const { way, play, order, options } = setup({
    chute: {} as never,
    picnic: { ...IDLE_PICNIC, phase: "sitting" } as never,
  });
  way.go();
  expect(play.mode).toEqual({ ground: "walk", flying: false });
  expect(play.walker).toMatchObject({ x: HOME.x, z: HOME.z, heading: HOME.heading });
  expect(play.car).toMatchObject({ x: POUND.x, z: POUND.z, speed: 0 });
  expect(options.placeCar).toHaveBeenCalledExactlyOnceWith(0);
  expect([play.chute, play.picnic]).toEqual([undefined, IDLE_PICNIC]);
  expect(play.orbit).toMatchObject({ yaw: HOME.heading, pitch: 0.35 });
  // The start is the goal of many errands: the errand ends before the player gets there.
  expect(order[0]).toBe("errand");
  expect(order).toEqual(["errand", "house", "pogo", "car"]);
});

it("REQ-101 takes the own vehicle off the map, not the borrowed bicycle", () => {
  const { way, play, options, setMode } = setup();
  way.go();
  // On foot first: that gives the bicycle back.
  const [onFoot] = setMode.mock.invocationCallOrder;
  const [gone] = options.resetCar.mock.invocationCallOrder;
  expect(onFoot).toBeLessThan(gone as number);
  expect(play.car.x).toBe(POUND.x);
});

it("REQ-100 waits for the ground and the look around the camera, also without a look", async () => {
  const { way, camera, streets, look, options, ...game } = setup();
  camera.position.set(-82, 5, -95);
  let done = false;
  let finish: () => void = () => undefined;
  look.settled.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const settled = way.settled().then(() => (done = true));
  await vi.waitFor(() => {
    expect(look.settled).toHaveBeenCalledOnce();
  });
  expect(streets.update).toHaveBeenLastCalledWith(-82, -95);
  expect(done).toBe(false);
  finish();
  await settled;
  expect(done).toBe(true);
  await createWayHome({ ...game, camera }, { ...options, look: undefined }).settled();
});
