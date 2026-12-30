// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102, REQ-104: with two players the edge of the map is there for each of them: the line, the throw
// and the camera that flies along.
import { afterEach, expect, it, vi } from "vitest";
import { FLIGHT_STEPS } from "../../../src/border/arc";
import type { ChaseCameraState } from "../../../src/car/camera";
import { newCarSession } from "../../../src/car/session";
import type { Play } from "../../../src/game/play";
import { en } from "../../../src/text/en";
import { GROUND } from "../game/flatGame";
import { DRIVING, edgeGame, LINE_Z } from "./edgeGame";

afterEach(() => {
  vi.unstubAllGlobals();
});

const chaseAt = (x: number, z: number): ChaseCameraState => ({
  position: { x, y: GROUND + 3, z: z - 8 },
  lookAt: { x, y: GROUND + 1, z },
  fov: 60,
});
/** The player sits in their vehicle at this place, with the camera behind it. */
function drive(play: Play, x: number, z: number) {
  play.mode = DRIVING;
  play.session = newCarSession({ x, z, heading: 0 });
  play.chase = chaseAt(x, z);
}
/** Red drives in the middle of the map, and blue has joined. */
async function two() {
  const all = await edgeGame();
  drive(all.play, 0, 0);
  const blue = all.join();
  drive(blue.play, 50, 0);
  return { ...all, blue };
}

it("the second player who drives over the line flies back, and only they do", async () => {
  const { blue, run, edge, play, calls, camera } = await two();
  drive(blue.play, 50, LINE_Z + 1);
  run(1);
  expect(edge()).toMatchObject({ throws: 1, flying: true });
  expect([play.toss?.vehicle, blue.play.toss?.vehicle?.height]).toEqual([undefined, 0]);
  expect(calls.bump.mock.calls).toEqual([[1, blue.person]]);
  run(FLIGHT_STEPS / 2);
  expect(blue.play.toss?.vehicle?.height).toBeGreaterThan(10);
  // The camera of who flies goes along, and that of the other one stays with its own vehicle.
  expect(blue.play.chase?.lookAt).toMatchObject({ x: blue.play.car.x, z: blue.play.car.z });
  expect(blue.camera.position).toMatchObject(blue.play.chase?.position ?? {});
  expect(play.chase).toEqual(chaseAt(0, 0));
  expect(camera.position.length()).toBe(0);
  run(FLIGHT_STEPS / 2);
  expect(edge()).toMatchObject({ throws: 1, flying: false });
  const { x, z } = blue.play.car;
  const back = Math.hypot(x - 50, z - LINE_Z - 1);
  expect([back > 80, back < 120]).toEqual([true, true]);
  expect(play.car).toMatchObject({ x: 0, z: 0 });
});

it("both fly at once, each over their own way", async () => {
  const { blue, run, edge, play } = await two();
  drive(play, 0, LINE_Z + 1);
  drive(blue.play, 0, -LINE_Z - 1);
  run(FLIGHT_STEPS / 2);
  expect(edge()).toMatchObject({ throws: 2, flying: true });
  run(FLIGHT_STEPS);
  expect(edge()).toMatchObject({ throws: 2, flying: false });
  expect([play.car.z, blue.play.car.z]).toEqual([
    expect.closeTo(LINE_Z + 1 - 100, 6),
    expect.closeTo(-LINE_Z - 1 + 100, 6),
  ]);
});

it("two who fly at nearly the same time do not land in each other", async () => {
  // Beside each other over the line, and on foot too: both have the same best place.
  const { blue, run, play, edge } = await two();
  drive(play, 0, LINE_Z + 1);
  run(10);
  drive(blue.play, 0, LINE_Z + 1);
  run(FLIGHT_STEPS + 1);
  expect(edge()).toMatchObject({ throws: 2, flying: false });
  const [red, other] = [play.car, blue.play.car];
  expect(Math.hypot(red.x - other.x, red.z - other.z)).toBeGreaterThan(2.3);

  const { person } = blue;
  person.play.mode = { ground: "walk", flying: false };
  person.placeWalker({ x: 60, z: LINE_Z + 1 }, 0);
  drive(play, 60, LINE_Z + 1);
  run(FLIGHT_STEPS + 1);
  const { x, z } = person.play.walker;
  expect(Math.hypot(play.car.x - x, play.car.z - z)).toBeGreaterThan(1.2);
});

it("nobody lands on the vehicle of the other one, or on their own", async () => {
  const landing = LINE_Z + 1 - 100;
  for (const red of [true, false]) {
    const { blue, run, play } = await two();
    const [flies, stands] = red ? [play, blue.play] : [blue.play, play];
    drive(flies, 0, LINE_Z + 1);
    drive(stands, 0, landing);
    run(FLIGHT_STEPS + 1);
    const { x, z } = flies.car;
    expect(flies.toss?.vehicle).toBeUndefined();
    expect(Math.hypot(x, z - landing)).toBeGreaterThan(1.7);
    expect(Math.hypot(x, z - landing)).toBeLessThan(15);
  }
  // On foot the own vehicle is in the way too.
  const { blue, run } = await two();
  drive(blue.play, 0, landing);
  blue.play.mode = { ground: "walk", flying: false };
  blue.person.placeWalker({ x: 0, z: LINE_Z + 1 }, 0);
  run(FLIGHT_STEPS + 1);
  const { x, z } = blue.play.walker;
  expect(blue.play.toss?.figure).toBeUndefined();
  expect(Math.hypot(x, z - landing)).toBeGreaterThan(0.8);
  expect(Math.hypot(x, z - landing)).toBeLessThan(15);
});

it("the line shows where any of them is near it", async () => {
  const { blue, run, edge, play } = await two();
  run(1);
  expect(edge()?.posts).toBe(0);
  drive(blue.play, 0, LINE_Z - 30);
  run(1);
  const posts = edge()?.posts ?? 0;
  expect(posts).toBeGreaterThan(50);
  drive(play, 0, -LINE_Z + 30);
  run(1);
  expect(edge()?.posts).toBeGreaterThan(1.9 * posts);
});

it("each throw says the next line, to who is thrown", async () => {
  vi.stubGlobal("navigator", { webdriver: true });
  const { blue, run, calls, play } = await two();
  const { calls: shown } = vi.spyOn(blue.person.notes, "show").mock;
  drive(play, 0, LINE_Z + 1);
  drive(blue.play, 0, -LINE_Z - 1);
  run(1);
  expect([calls.note.mock.calls.length, shown.length]).toEqual([1, 1]);
  expect([calls.note.mock.calls[0]?.[1](), shown[0]?.[1]()]).toEqual(en.border.thrown.slice(0, 2));
});

it("an error puts both down, and the next throw works again (REQ-080)", async () => {
  const { blue, run, edge, play } = await two();
  drive(play, 0, LINE_Z + 1);
  drive(blue.play, 0, -LINE_Z - 1);
  run(60);
  blue.vehicle.ride.mockImplementationOnce(() => {
    throw new Error("no ride");
  });
  run(1);
  expect([play.car.flight, blue.play.car.flight]).toEqual([undefined, undefined]);
  expect([play.car.z, blue.play.car.z]).toEqual([
    expect.closeTo(LINE_Z + 1 - 100, 6),
    expect.closeTo(-LINE_Z - 1 + 100, 6),
  ]);
  drive(blue.play, 0, -LINE_Z - 1);
  run(1);
  expect(edge()).toMatchObject({ throws: 1, flying: true });
  expect(blue.play.toss?.vehicle).toBeDefined();
});
