// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: a red car, a buggy or a school bus after a hit: folded, dark, with broken lamps and without
// what has come off, but still the same vehicle.
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { BUGGY, BUS, RED_CAR as RED } from "../../../src/cars/carShapes";
import { newDamage, type CarDamage } from "../../../src/cars/crashDamage";
import { fromBodyFrame, stepBody } from "../../../src/cars/flight";
import { createMenuWrecks, type MenuWreck } from "../../../src/cars/menuWrecks";
import { createPileup, type Wreck } from "../../../src/cars/pileup";
import { newPress, pressUnder } from "../../../src/cars/press";
import { HAZARD_PERIOD } from "../../../src/cars/wreck";
import { hitAt } from "../npc/fixtures";

const flat = { groundAt: () => 0 };

/** A vehicle that stands at 0, 0 and faces +z, hit in its left side. */
function hit(variant: number, kmh = 50) {
  const pileup = createPileup(flat);
  pileup.throwCar(
    { id: 1, variant, paint: 0x2d5a96, speed: 0 },
    { x: 0, z: 0, heading: 0 },
    hitAt([-0.8, 0], [-1, 0], kmh),
  );
  const wreck = pileup.wrecks[0] as Wreck;
  const shatter = vi.fn();
  const wrecks = createMenuWrecks(shatter);
  wrecks.sync([wreck]);
  const item = () => [...wrecks.all()][0] as MenuWreck;
  return { wreck, wrecks, shatter, item };
}
/** The damage of a car with these things broken. */
function broken(change: (damage: CarDamage) => void): CarDamage {
  const damage = newDamage();
  change(damage);
  return damage;
}

describe("REQ-103 a hit vehicle of the menu", () => {
  it("is where its body is, and goes with it", () => {
    const { wreck, wrecks, item } = hit(BUS);
    for (let i = 0; i < 20; i++) stepBody(wreck.body, flat);
    wrecks.sync([wreck]);
    const { body } = wreck;
    const [place, turn, size] = [new Vector3(), new Quaternion(), new Vector3()];
    item().place.decompose(place, turn, size);
    fromBodyFrame(body, 0, -body.halfHeight, 0).forEach((value, i) =>
      expect(place.getComponent(i)).toBeCloseTo(value, 9),
    );
    expect(Math.abs(turn.dot(new Quaternion(body.qx, body.qy, body.qz, body.qw)))).toBeCloseTo(
      1,
      9,
    );
    expect(size.toArray().map((value) => Number(value.toFixed(9)))).toEqual([1, 1, 1]);
    expect(item()).toMatchObject({ id: 1, variant: BUS, paint: 0x2d5a96 });
    expect(wrecks.has(1)).toBe(true);
    wrecks.sync([]);
    expect([wrecks.has(1), [...wrecks.all()]]).toEqual([false, []]);
  });

  it("is low where a tank has pressed it, and whole where not (REQ-082)", () => {
    const { wreck, wrecks, item } = hit(BUS);
    expect(item().harm.left).toEqual([1, 1, 1, 1]);
    const press = newPress(BUS);
    // The tank stands on its front end.
    pressUnder(press, { x: 0, z: 0, heading: 0 }, { x: 0, z: 5, heading: 0 });
    wrecks.sync([{ ...wreck, press }]);
    const [rear, , , front] = item().harm.left;
    expect(rear).toBe(1);
    expect(front).toBeLessThan(0.2);
    // It keeps its shape in all other ways, and what is broken stays broken.
    expect(new Vector3().setFromMatrixScale(item().place).y).toBeCloseTo(1, 9);
    wrecks.dent(1, { speed: 20 });
    wrecks.wear(1, newDamage());
    wrecks.sync([{ ...wreck, press }]);
    expect(item().harm).toMatchObject({
      broken: 1 << 8,
      left: [1, expect.anything(), expect.anything(), front],
    });
  });

  it("folds and gets dark with the speed of its hits, up to 90 km/h together", () => {
    const { wrecks, item } = hit(BUGGY);
    expect(item().harm).toEqual({ wear: 0, broken: 0, left: [1, 1, 1, 1] });
    expect(
      wrecks.wear(
        1,
        broken((damage) => (damage.wear = 45)),
      ),
    ).toEqual([]);
    expect(item().harm.wear).toBe(0.5);
    wrecks.wear(
      1,
      broken((damage) => (damage.wear = 200)),
    );
    expect(item().harm.wear).toBe(1);
  });

  it("loses the glass once, from 30 km/h on", () => {
    const { wrecks, shatter, item } = hit(BUS);
    wrecks.dent(1, { speed: 29 / 3.6 });
    expect([shatter.mock.calls.length, item().harm.broken]).toEqual([0, 0]);
    wrecks.dent(1, { speed: 31 / 3.6 });
    wrecks.dent(1, { speed: 60 / 3.6 });
    expect(shatter).toHaveBeenCalledOnce();
    const [spot, body, id] = shatter.mock.lastCall as [Vector3, object, number];
    expect(item().harm.broken).toBe(1 << 8);
    expect([body, id]).toEqual([item().body, 1]);
    // In the middle of the bus, at the height of its windows.
    expect(spot.x).toBeCloseTo(item().body.x, 6);
    expect(spot.y).toBeCloseTo(2.1, 1);
  });

  it("loses lamps and wheels at their corners, each once", () => {
    const { wrecks, item } = hit(BUS);
    const damage = broken(({ lamps, wheels }) => {
      lamps[0] = lamps[3] = true;
      wheels[1] = wheels[2] = true;
    });
    const parts = wrecks.wear(1, damage);
    // Front left, front right, rear left, rear right, as the shader counts them.
    expect(item().harm.broken).toBe((1 << 0) | (1 << 3) | (1 << 5) | (1 << 6));
    const { body } = item();
    const near = parts.map(({ kind, x, z, length }) => [
      ...[kind, Math.sign(x - body.x), Math.sign(z - body.z), Number(length.toFixed(2))],
    ]);
    expect(near).toEqual([
      ["glass", 1, 1, 0],
      ["wheel", -1, 1, 0.96],
      ["wheel", 1, -1, 0.96],
      ["glass", -1, -1, 0],
    ]);
    expect(wrecks.wear(1, damage)).toEqual([]);
  });

  it("loses the bumpers of the red car only, those of the others are a part of the body", () => {
    const lost = broken(({ bumpers }) => {
      bumpers[0] = "lost";
      bumpers[1] = "hanging";
    });
    const red = hit(RED);
    const parts = red.wrecks.wear(1, lost);
    expect(parts).toMatchObject([{ kind: "bumper" }]);
    expect(parts[0]?.length).toBeCloseTo(2 * red.item().body.halfWidth, 9);
    expect(parts[0]?.z).toBeGreaterThan(red.item().body.z + 1.9);
    expect(red.item().harm.broken).toBe(1 << 9);
    expect(red.wrecks.wear(1, lost)).toEqual([]);
    lost.bumpers[1] = "lost";
    expect(red.wrecks.wear(1, lost)[0]?.z).toBeLessThan(red.item().body.z - 1.9);
    expect(red.item().harm.broken).toBe((1 << 9) | (1 << 10));
    for (const type of [BUGGY, BUS]) {
      const { wrecks, item } = hit(type);
      expect([wrecks.wear(1, lost), item().harm.broken]).toEqual([[], 0]);
    }
  });

  it("knows only its own vehicles", () => {
    const { wrecks, shatter } = hit(RED);
    wrecks.dent(2, { speed: 20 });
    expect(shatter).not.toHaveBeenCalled();
    expect(wrecks.wear(2, newDamage())).toEqual([]);
  });

  it("blinks while it waits, rolls on its wheels, and shows who sits in it", () => {
    const { wreck, wrecks, item } = hit(BUGGY, 20);
    const { body } = wreck;
    Object.assign(body, { vx: 0, vz: 3, face: "wheels" });
    wrecks.update(
      0.1,
      () => true,
      () => 0,
    );
    expect(item().pose).toMatchObject({ left: 1, right: 1, driver: 0 });
    // 0.3 m along its heading on wheels of the buggy.
    const turned = item().pose.turn;
    expect(turned).toBeGreaterThan(0.5);
    wrecks.update(
      HAZARD_PERIOD / 2,
      () => true,
      () => 1,
    );
    expect(item().pose).toMatchObject({ left: 0, right: 0, driver: 1 });
    wrecks.update(
      HAZARD_PERIOD / 2,
      () => false,
      () => 2,
    );
    expect(item().pose).toMatchObject({ left: 0, right: 0, driver: 2 });
    // On its side the wheels stand still.
    const before = item().pose.turn;
    body.face = "side";
    wrecks.update(
      0.1,
      () => false,
      () => 1,
    );
    expect(item().pose.turn).toBe(before);
    expect(item().place).toBeInstanceOf(Matrix4);
  });
});
