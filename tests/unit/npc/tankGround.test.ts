// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-082: the tank climbs up on a car, tilts and comes down again behind it. The drawn tank stands
// on this ground; its way over the map does not change.
import { describe, expect, it } from "vitest";
import { tank } from "../../../src/car/spec";
import { createTankModel } from "../../../src/car/tankModel";
import { CAR_SHAPES, type CarShape } from "../../../src/cars/carShapes";
import { createBody } from "../../../src/cars/flight";
import { newPress, pressUnder } from "../../../src/cars/press";
import { tankGround } from "../../../src/npc/tankGround";

const SALOON = CAR_SHAPES[1] as CarShape;
const heightAt = (x: number, z: number) => 10 + 0.01 * x + 0.02 * z;

describe("the ground of a tank on a car (REQ-082)", () => {
  const saloon = () => ({
    body: createBody({ x: 5, z: 20, heading: 0, speed: 0 }, SALOON, heightAt(5, 20)),
  });
  const hull = { x: 5, z: 20, heading: 0 };

  it("is the road as long as no tank has touched a car", () => {
    expect(tankGround(hull, [], heightAt)).toBe(heightAt);
    expect(tankGround(hull, [saloon()], heightAt)).toBe(heightAt);
  });

  it("is higher on the car, under the tracks and under the belly, and the road beside it", () => {
    const ground = tankGround(hull, [{ ...saloon(), press: newPress(1) }], heightAt);
    expect(ground(5, 22.2) - heightAt(5, 22.2)).toBeGreaterThan(0.1);
    expect(ground(5, 20)).toBe(heightAt(5, 20));
    expect(ground(5, 23.5)).toBe(heightAt(5, 23.5));
  });

  it("the drawn tank rises, puts its nose up, then down, and stands on the road again", () => {
    const flat = () => 0;
    const car = { body: createBody({ x: 1, z: 20, heading: 0, speed: 0 }, SALOON, 0) };
    const press = newPress(1);
    const model = createTankModel();
    const speed = 15 / 3.6;
    const body = model.root.getObjectByName("body");
    if (!body) throw new Error("no hull");
    const pose = (z: number) => ({ x: 0, z, heading: 0, speed, steerAngle: 0 });
    const flatly = { y: 0, pitch: 0, roll: 0 };
    const seen: (typeof flatly)[] = [];
    for (let z = 5; z < 40; z += speed / 60) {
      pressUnder(press, { x: 1, z: 20, heading: 0 }, pose(z));
      model.place(pose(z), tankGround(pose(z), [{ ...car, press }], flat), 1 / 60);
      const { position, rotation } = body;
      seen.push({ y: model.root.position.y + position.y, pitch: rotation.x, roll: rotation.z });
    }
    const [first, last] = [seen[0] ?? flatly, seen.at(-1) ?? flatly];
    const top = seen.reduce((a, b) => (b.y > a.y ? b : a));
    expect(top.y - first.y).toBeGreaterThan(0.12);
    expect(top.y - first.y).toBeLessThan(0.7);
    // Nose up is a negative turn about x.
    const pitches = seen.map(({ pitch }) => pitch - first.pitch);
    expect(Math.min(...pitches)).toBeLessThan(-0.03);
    expect(Math.max(...pitches)).toBeGreaterThan(0.03);
    // The car is under its left track: that side is higher.
    expect(Math.max(...seen.map(({ roll }) => roll))).toBeGreaterThan(0.03);
    expect(last.y).toBeCloseTo(first.y, 2);
    // No jump from one picture to the next.
    const steps = seen.slice(1).map(({ y }, i) => Math.abs(y - (seen[i]?.y ?? 0)));
    expect(Math.max(...steps)).toBeLessThan(0.05);
    expect(tank.crushes).toBe(true);
  });
});
