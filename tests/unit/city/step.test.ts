// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-026: one step of the city for everybody at the keyboard.
import { PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { stepPeople, stepStreets, type PeopleCity } from "../../../src/city/step";
import { PICNIC_HALF_SIZE } from "../../../src/picnic/placement";
import { VIEW } from "../../../src/police/arrestView";
import { fakePlayer } from "../game/players";

/** Somebody at (x, 0) with a walker and a car of their own. */
function person(id: number, x: number, more: object = {}, state = "foot") {
  const play = {
    ...{ walker: { name: `walker ${id}` }, car: { name: `car ${id}` }, picnic: { phase: "idle" } },
    ...{ vehicle: { spec: id === 0 ? redHatchback : tank }, mode: { ground: "walk" } },
    ...more,
  };
  return fakePlayer(id, { place: () => ({ state, x, z: 0 }), play });
}

function setup(more: object = {}) {
  const order: string[] = [];
  const update = vi.fn<(...given: unknown[]) => void>(() => void order.push("people"));
  const patrol = { boxes: ["police car"] };
  const city = {
    npcs: { now: { update } },
    breakables: { lying: () => ["trunk"] },
    police: { patrol, films: false },
    policeModel: { ownShapes: 3 },
    moveHorns: vi.fn(() => void order.push("horns")),
    ...more,
  };
  const camera = new PerspectiveCamera();
  camera.position.set(1, 2, 3);
  const now = { seconds: 0.5, focus: { x: 0, z: 0 }, cast: ["officer"], camera };
  const step = (players = [person(0, 0)], other: object = {}) => {
    stepPeople(
      city as unknown as PeopleCity,
      { ...now, players, ...other } as unknown as Parameters<typeof stepPeople>[1],
    );
    return update.mock.calls.at(-1)?.[1];
  };
  return { city, camera, update, order, step };
}

describe("the step of the people and the traffic", () => {
  it("tells them who and what is in the street, and the horns follow", () => {
    const { step, update, camera, order } = setup();
    expect(step()).toEqual({
      ...{ x: 0, z: 0, walker: { name: "walker 0" }, car: { name: "car 0" } },
      ...{ vehicle: redHatchback, police: ["police car", "officer"], dentedPolice: 3 },
      ...{ lying: ["trunk"], picnic: undefined },
    });
    expect(update).toHaveBeenCalledExactlyOnceWith(0.5, expect.anything(), camera, 0);
    // The picture asks where the camera is now.
    expect(camera.matrixWorld.elements.slice(12, 15)).toEqual([1, 2, 3]);
    expect(order).toEqual(["people", "horns"]);
  });

  it("takes the player nearest to the place that they follow, in every order of the list", () => {
    const { step, update } = setup();
    const [red, blue] = [person(0, 40), person(1, 5)];
    for (const players of [
      [red, blue],
      [blue, red],
    ]) {
      expect(step(players)).toMatchObject({ walker: { name: "walker 1" }, vehicle: tank });
      expect(step(players, { focus: { x: 39, z: 0 } })).toMatchObject({
        ...{ x: 39, walker: { name: "walker 0" }, vehicle: redHatchback },
      });
    }
    // One step for the city, however many they are.
    expect(update).toHaveBeenCalledTimes(4);
  });

  it("has nobody on foot in a vehicle, and no car in the way that flies over all heads", () => {
    const { step } = setup();
    expect(step([person(0, 0, {}, "car")])).toMatchObject({ walker: undefined });
    const thrown = (height: number) => step([person(0, 0, { toss: { vehicle: { height } } })]);
    expect(thrown(4)).toMatchObject({ car: { name: "car 0" } });
    expect(thrown(4.1)).toMatchObject({ car: undefined });
    expect(step([person(0, 0, { toss: {} })])).toMatchObject({ car: { name: "car 0" } });
  });

  it("goes round the blanket of the picnic", () => {
    const site = { x: 7, z: 8, yaw: 0.5 };
    const { step } = setup();
    expect(step([person(0, 0, { picnic: { phase: "sitting", site } })])).toMatchObject({
      picnic: { x: 7, z: 8, yaw: 0.5, halfSize: PICNIC_HALF_SIZE },
    });
  });

  it("keeps the view of an arrest free, and does without the police", () => {
    const films = setup({ police: { patrol: undefined, films: true }, policeModel: undefined });
    expect(films.step()).toMatchObject({ police: undefined, dentedPolice: undefined });
    expect(films.update.mock.calls[0]?.[3]).toBe(VIEW.clear);
  });

  it("does nothing without people, not even with the horns", () => {
    const { step, city } = setup({ npcs: { now: undefined } });
    step();
    expect(city.moveHorns).not.toHaveBeenCalled();
  });
});

describe("the step of the streets", () => {
  const eye = { x: 0, y: 2, z: 0 };
  const now = { eye, seconds: 12, now: 3400, clock: 99 };
  it("shows the name of the street of the player nearest to the eye, and the lights", () => {
    const signs = { update: vi.fn() };
    const streetLife = { update: vi.fn() };
    const flying = person(1, 1, { flight: { plane: "plane 1" } });
    stepStreets({ signs, streetLife }, { ...now, players: [person(0, 9), flying] });
    expect(signs.update.mock.calls).toEqual([
      [eye, "walk", { name: "walker 1" }, { name: "car 1" }, "plane 1", 99],
    ]);
    expect(streetLife.update.mock.calls).toEqual([[12, 3400]]);
  });

  it("has the names without the street life, and no plane on the ground", () => {
    const signs = { update: vi.fn() };
    stepStreets({ signs, streetLife: undefined }, { ...now, players: [person(0, 9)] });
    expect(signs.update.mock.calls[0]?.[4]).toBeUndefined();
  });
});
