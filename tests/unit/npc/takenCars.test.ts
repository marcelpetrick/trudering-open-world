// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: the player takes a car of the traffic: its driver gets out and stays in the street.
import { describe, expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { FLIGHT_STEP } from "../../../src/cars/flight";
import { driverWords } from "../../../src/npc/drivers";
import { createNpcSimulation, TAKE_SPEED } from "../../../src/npc/simulation";
import { ONE, alone, type ViewOfOne } from "./alone";
import { hitAt, straight } from "./fixtures";

const none = { min: 0, max: 1, despawn: 200, target: 0 };

/** One car on a straight lane, and a player who stands far ahead of it at first. */
function street(target = 1) {
  const npc = createNpcSimulation(straight(1500), {
    carRing: { min: 20, max: 150, despawn: 3000, target },
    pedestrianRing: none,
    // Without a voice nobody notes what is said.
    onShout: () => undefined,
  });
  let view: ViewOfOne = { x: 0, z: 30, canSee: () => true };
  const run = (seconds: number, each: () => void = () => undefined) => {
    for (let t = 0; t < seconds - 1e-9; t += FLIGHT_STEP) {
      npc.step(FLIGHT_STEP, alone(view));
      each();
    }
  };
  run(FLIGHT_STEP);
  const [car] = npc.cars;
  if (!car) throw new Error("no car");
  const place = () => {
    const at = npc.states().cars.find(({ id }) => id === car.id);
    if (!at) throw new Error("the car is gone");
    return at;
  };
  const offers = (reach = 6) => npc.takeable(place().x, place().z, reach);
  return { npc, car, run, place, offers, look: (next: ViewOfOne) => (view = next) };
}

/** The car stands, and the player has it. */
function stopped() {
  const scene = street();
  scene.car.speed = 0;
  scene.car.stalled = 1;
  const [offer] = scene.offers();
  if (!offer) throw new Error("no car to take");
  return { ...scene, offer };
}

describe("REQ-098 a car of the traffic", () => {
  it("can be taken below 3 km/h only", () => {
    const { car, offers, npc, place } = street();
    car.speed = TAKE_SPEED;
    expect(offers()).toEqual([]);
    car.speed = TAKE_SPEED - 0.01;
    expect(offers()).toMatchObject([
      { id: car.id, variant: car.variant, paint: car.paint, health: 100 },
    ]);
    expect(npc.takeable(place().x, place().z + 10, 6)).toEqual([]);
  });

  it("waits while its driver gets out, who complains of the car", () => {
    const { npc, car, run, offer, place, look } = stopped();
    const before = place();
    look({ x: before.x + 3, z: before.z, canSee: () => true });
    npc.rob(offer.id, offer.box, ONE);
    npc.rob(offer.id, offer.box, ONE);
    run(4);
    expect(npc.aftermath.isOut(car.id)).toBe(true);
    expect(place()).toMatchObject({ x: before.x, z: before.z, speed: 0 });
    const lines = npc.events.flatMap(({ kind, line }) => (kind === "complain" ? [line] : []));
    expect(lines).toHaveLength(1);
    const about = (["driver.car", "driver.bro", "driver.lease", "driver.darn"] as const).map(
      driverWords,
    );
    expect(about).toContain(lines[0]);
  });

  it("is gone from the traffic once it is taken, and its driver goes home when nobody looks", () => {
    const { npc, car, run, offer, look } = stopped();
    npc.rob(offer.id, offer.box, ONE);
    run(3);
    npc.takeCar(car.id);
    expect(npc.cars.map(({ id }) => id)).not.toContain(car.id);
    expect(npc.takeable(offer.box.x, offer.box.z, 6)).toEqual([]);
    run(3);
    const driver = npc.states().drivers.find(({ id }) => id === car.id);
    if (!driver) throw new Error("no driver");
    // Far away, but in view.
    look({ x: driver.x + 70, z: driver.z, canSee: () => true });
    run(1);
    expect(npc.states().drivers.map(({ id }) => id)).toContain(car.id);
    look({ x: driver.x + 70, z: driver.z, canSee: () => false });
    run(1);
    expect(npc.states().drivers.map(({ id }) => id)).not.toContain(car.id);
  });

  it("is not in the way any more: the car behind it drives on over its place", () => {
    const npc = createNpcSimulation(straight(1500), {
      carRing: { min: 20, max: 150, despawn: 3000, target: 2 },
      pedestrianRing: none,
    });
    const view: ViewOfOne = { x: 0, z: 30, canSee: () => true };
    const run = (seconds: number, each: () => void = () => undefined) => {
      for (let t = 0; t < seconds - 1e-9; t += FLIGHT_STEP) {
        each();
        npc.step(FLIGHT_STEP, alone(view));
      }
    };
    run(FLIGHT_STEP);
    // The street leads to the north, so the one in front has the smaller z.
    const [front, behind] = [...npc.states().cars].sort((a, b) => a.z - b.z);
    const car = npc.cars.find(({ id }) => id === front?.id);
    if (!front || !behind || !car) throw new Error("no two cars");
    const zOf = (id: number) => npc.states().cars.find((one) => one.id === id)?.z ?? NaN;
    run(40, () => Object.assign(car, { speed: 0, stalled: 1 }));
    const place = zOf(front.id);
    expect(zOf(behind.id)).toBeGreaterThan(place + 4);
    const [offer] = npc.takeable(0, place, 12).filter(({ id }) => id === front.id);
    if (!offer) throw new Error("no car to take");
    npc.rob(offer.id, offer.box, ONE);
    run(3);
    npc.takeCar(offer.id);
    run(20);
    expect(zOf(behind.id)).toBeLessThan(place - 10);
  });

  it("drives on at once when its driver is not out yet", () => {
    const { npc, car, run, offer, place } = stopped();
    npc.rob(offer.id, offer.box, ONE);
    run(0.2);
    expect(npc.aftermath.isOut(car.id)).toBe(false);
    npc.letGo(car.id, ONE);
    const from = place();
    run(10);
    expect(npc.states().drivers).toEqual([]);
    expect(Math.hypot(place().x - from.x, place().z - from.z)).toBeGreaterThan(20);
  });

  it("drives on when the player lets go before the driver has even heard of it", () => {
    const { npc, car, run, offer, place } = stopped();
    npc.rob(offer.id, offer.box, ONE);
    npc.letGo(car.id, ONE);
    expect(npc.aftermath.isTaken(car.id)).toBe(false);
    const from = place();
    run(10);
    expect(npc.states().drivers).toEqual([]);
    expect(Math.hypot(place().x - from.x, place().z - from.z)).toBeGreaterThan(20);
  });

  it("belongs to the player who got the driver out, not to the next one (REQ-104)", () => {
    const [red, blue] = [{ id: 0 }, { id: 1 }];
    for (const [first, second] of [
      [red, blue],
      [blue, red],
    ] as const) {
      const { npc, car, run, offer } = stopped();
      expect(npc.rob(offer.id, offer.box, first)).toBe(true);
      expect(npc.rob(offer.id, offer.box, second)).toBe(false);
      expect(npc.rob(offer.id, offer.box, first)).toBe(true);
      run(3);
      // The other one goes away: the driver stays out.
      npc.letGo(car.id, second);
      expect([npc.aftermath.isTaken(car.id), npc.aftermath.isOut(car.id)]).toEqual([true, true]);
      npc.letGo(car.id, first);
      expect(npc.aftermath.isTaken(car.id)).toBe(false);
    }
  });

  it("drives on with its driver when the player goes away", () => {
    const { npc, car, run, offer, place } = stopped();
    npc.rob(offer.id, offer.box, ONE);
    run(3);
    npc.letGo(car.id, ONE);
    const from = place();
    run(40);
    expect(npc.states().drivers).toEqual([]);
    expect(Math.hypot(place().x - from.x, place().z - from.z)).toBeGreaterThan(20);
  });
});

describe("REQ-098 a hit car", () => {
  const hitAtSpeed = (kmh: number) => {
    const scene = street();
    const { x, z } = scene.place();
    scene.npc.throwCar(
      scene.car,
      0,
      {
        ...hitAt([x, z + 2.2], [0, 1], kmh),
        mass: redHatchback.mass,
      },
      true,
      ONE,
    );
    let body = scene.npc.wrecks[0]?.body;
    scene.run(5, () => (body = scene.npc.wrecks[0]?.body ?? body));
    if (!body) throw new Error("no wreck");
    return { ...scene, offers: scene.npc.takeable(body.x, body.z, 3) };
  };

  it("can be taken with its damage while it drives", () => {
    const { offers } = hitAtSpeed(20);
    expect(offers).toHaveLength(1);
    expect(offers[0]?.health).toBeLessThan(100);
    expect(offers[0]?.health).toBeGreaterThanOrEqual(1);
  });

  it("its driver leaves the damage for the player who takes the car, and complains once more", () => {
    const { npc, car, run, offers } = hitAtSpeed(20);
    run(4);
    const [offer] = offers;
    const driver = npc.aftermath.driverOf(car.id);
    if (!offer || !driver) throw new Error("nobody to rob");
    expect([driver.stage, npc.aftermath.isOut(car.id)]).toEqual(["look", true]);
    const complaints = () => npc.events.filter(({ kind }) => kind === "complain").length;
    const before = complaints();
    npc.rob(offer.id, offer.box, ONE);
    // The same person, where they stood, among those whose car is gone.
    expect(npc.aftermath.driverOf(car.id)).toBe(driver);
    expect(npc.aftermath.drivers).toEqual([driver]);
    run(4);
    expect(npc.aftermath.driverOf(car.id)).toBe(driver);
    expect(complaints()).toBe(before + 1);
  });

  it("cannot be taken when it does not drive any more", () => {
    expect(hitAtSpeed(110).offers).toEqual([]);
  });
});
