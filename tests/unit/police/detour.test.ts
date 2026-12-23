// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051, A-53: the search for a way ends, also when the police car is closed in and the ground
// around the player is open without a limit.
import { describe, expect, it } from "vitest";
import { createDetour, type DetourTask } from "../../../src/police/detour";
import { POLICE } from "../../../src/police/rules";

const task: DetourTask = {
  start: { x: 0, z: 40, heading: 0 },
  target: { x: 0, z: 0 },
  reach: 5,
  faces: () => true,
  free: () => true,
  open: () => true,
  price: () => 1,
};

describe("the search for a way off the lane (REQ-051)", () => {
  it("ends soon when the car is closed in on open ground", () => {
    const nearCar = ({ x, z }: { x: number; z: number }) => Math.hypot(x, z - 40) < 4;
    const search = createDetour({ ...task, open: (_, to) => !nearCar(to) });
    let steps = 1;
    while (search.look() === undefined && steps < 1000) steps++;
    expect(steps).toBeLessThanOrEqual(Math.ceil(POLICE.floodSquares / POLICE.floodShare) + 1);
  });

  it("finds the way over 75 m of open ground, as far as the police car looks", () => {
    const search = createDetour({ ...task, start: { x: 53, z: 53, heading: Math.PI } });
    let way = search.look();
    for (let i = 0; i < 1000 && way === undefined; i++) way = search.look();
    expect(way).toBeInstanceOf(Array);
  });
});
