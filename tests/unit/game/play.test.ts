// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: the state that the parts of the game share, and the one word for where the player sits.
import { expect, it } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import { newCarSession } from "../../../src/car/session";
import { createPlay, figureOut, seatOf, type Play } from "../../../src/game/play";

const START = { x: 1, z: 2, heading: 0.5 };
const start = (more: Partial<Play> = {}) =>
  createPlay({ session: newCarSession(START), pogo: undefined, ...more } as Play);

it("has the car of the session of now, also after a new session", () => {
  const play = start();
  expect(play.car).toBe(play.session.car);
  expect(play.car).toMatchObject(START);
  play.session = newCarSession({ x: 7, z: 8, heading: 0 });
  expect(play.car).toBe(play.session.car);
  expect(play.car.x).toBe(7);
});

it("does not let anybody set another car than that of the session", () => {
  const play = start();
  expect(() => Object.assign(play, { car: newCarSession(START).car })).toThrow(TypeError);
});

it("is one object that all parts change, and not the one that it was made from", () => {
  const given = { session: newCarSession(START), pogo: undefined } as unknown as Play;
  const play = createPlay(given);
  play.pogo = undefined;
  play.orbit = { yaw: 1, pitch: 0, distance: 6 };
  expect(given.orbit).toBeUndefined();
});

it("shows the figure on foot only, not in a vehicle and not in the airplane", () => {
  const flight = {} as Play["flight"];
  const vehicle = {} as Play["vehicle"];
  const mode = (ground: "walk" | "car") => ({ ground, flying: false });
  expect(figureOut({ mode: mode("walk"), flight: undefined, vehicle })).toBe(true);
  expect(figureOut({ mode: mode("car"), flight: undefined, vehicle })).toBe(false);
  expect(figureOut({ mode: mode("walk"), flight, vehicle })).toBe(false);
});

it("shows the figure on a vehicle that has a saddle for it, but not from the airplane (REQ-093)", () => {
  const vehicle = { mount: () => undefined } as unknown as Play["vehicle"];
  const mode = { ground: "car", flying: false } as const;
  expect(figureOut({ mode, flight: undefined, vehicle })).toBe(true);
  expect(figureOut({ mode, flight: {} as Play["flight"], vehicle })).toBe(false);
});

it("names the seat of the player by one word", () => {
  const seats = (["foot", "picnic", "pogo", "chute", "inside", "plane"] as const).map((state) =>
    seatOf(state, "tank"),
  );
  expect(seats).toEqual(["walk", "walk", "pogo", "chute", "inside", "fly"]);
  expect(VEHICLES.map(({ id }) => seatOf("car", id))).toEqual(VEHICLES.map(({ id }) => id));
});
