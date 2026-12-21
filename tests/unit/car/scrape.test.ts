// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { Mesh, Vector3 } from "three";
import { FULL_HEALTH, stepDamage, type DamageState } from "../../../src/car/damage";
import {
  createCarModel,
  groundCarModel,
  syncCarDamage,
  updateCarModel,
} from "../../../src/car/model";
import { stepRepair } from "../../../src/car/repair";
import { DRAG_POINTS, scrapeSources, scrapeVoice, sparkRate } from "../../../src/car/scrape";
import type { RoadSurface } from "../../../src/roads/height";

const kmh = (value: number) => value / 3.6;
const pose = { x: 0, z: 0, heading: 0 };
const front = { kind: "car", point: [0, 2.05], normal: [0, -1] } as const;
const rear = { kind: "car", point: [0, -2.05], normal: [0, 1] } as const;
const hit = (contact: typeof front | typeof rear, speed: number, state = FULL_HEALTH) =>
  stepDamage(state, { ...contact, impactSpeed: kmh(speed) }, 0, "car", pose).state;
const asphalt = (): RoadSurface => "carriageway";

test("REQ-038 spark rate: none at 9 or 10 km/h, more at 50 and most at 100, only on asphalt", () => {
  expect([9, 10, 10.01, 50, 100].map((speed) => sparkRate(kmh(speed), "carriageway"))).toEqual([
    0,
    0,
    expect.closeTo(0.09, 9),
    360,
    810,
  ]);
  expect(sparkRate(kmh(-50), "carriageway")).toBe(360);
  for (const surface of ["sidewalk", "other"] as const) {
    expect([9, 10, 50, 100].map((speed) => sparkRate(kmh(speed), surface))).toEqual([0, 0, 0, 0]);
  }
});

test("REQ-038 scrape sound follows speed; off the asphalt it grinds duller without the ring", () => {
  expect(scrapeVoice(0, "carriageway")).toEqual({ gain: 0, grindHz: 0, ringGain: 0, ringHz: 0 });
  expect(scrapeVoice(kmh(0.99), "carriageway").gain).toBe(0);
  const slow = scrapeVoice(kmh(30), "carriageway");
  expect(slow).toEqual({
    gain: expect.closeTo(0.225, 12) as number,
    grindHz: 1800,
    ringGain: expect.closeTo(0.1125, 12) as number,
    ringHz: 3260,
  });
  const fast = scrapeVoice(kmh(-90), "carriageway");
  expect(fast).toEqual({
    gain: expect.closeTo(0.45, 12) as number,
    grindHz: 3600,
    ringGain: expect.closeTo(0.225, 12) as number,
    ringHz: 3980,
  });
  expect(scrapeVoice(kmh(30), "other")).toEqual({
    gain: expect.closeTo(0.135, 12) as number,
    grindHz: 900,
    ringGain: 0,
    ringHz: 3260,
  });
});

test("REQ-038 a loose bumper drags its low corner; torn off or repaired, it stops", () => {
  const moving = { ...pose, speed: kmh(50) };
  expect(scrapeSources(FULL_HEALTH, moving, asphalt)).toEqual([]);
  const loose = hit(front, 44);
  const [source] = scrapeSources(loose, moving, asphalt);
  expect(source).toEqual({
    panel: "frontBumper",
    x: DRAG_POINTS.frontBumper[0],
    z: DRAG_POINTS.frontBumper[1],
    heading: 0,
    speed: kmh(50),
    surface: "carriageway",
    rate: 360,
  });
  const both = hit(rear, 44, stepDamage(loose, undefined, 1).state);
  expect(scrapeSources(both, moving, asphalt).map(({ panel }) => panel)).toEqual([
    "frontBumper",
    "rearBumper",
  ]);
  const torn = hit(front, 44, stepDamage(loose, undefined, 1).state);
  expect(scrapeSources(torn, moving, asphalt)).toEqual([]);
  let repaired: DamageState = loose;
  for (let step = 0; step < 6 && scrapeSources(repaired, moving, asphalt).length; step++) {
    repaired = stepRepair(repaired, 0, 0.1, true).damage;
  }
  expect(repaired.health).toBeLessThan(100);
  expect(scrapeSources(repaired, moving, asphalt)).toEqual([]);
  expect(scrapeSources(loose, { ...moving, speed: 0 }, asphalt)[0]?.rate).toBe(0);
});

test("REQ-038 the drag point turns with the car and reads the surface under the corner", () => {
  const loose = hit(front, 44);
  const seen: [number, number][] = [];
  const [source] = scrapeSources(
    loose,
    { x: 10, z: -4, heading: Math.PI / 2, speed: kmh(60) },
    (x, z) => {
      seen.push([x, z]);
      return "sidewalk";
    },
  );
  const [side, along] = DRAG_POINTS.frontBumper;
  expect(source?.x).toBeCloseTo(10 + along, 12);
  expect(source?.z).toBeCloseTo(-4 - side, 12);
  expect(source).toMatchObject({ surface: "sidewalk", rate: 0 });
  expect(seen).toHaveLength(1);
});

/** The lowest vertex of a panel in car space, with the car on flat ground at height 0. */
function lowest(model: ReturnType<typeof createCarModel>, panel: "frontBumper" | "rearBumper") {
  model.root.updateMatrixWorld(true);
  let low = new Vector3(0, Infinity, 0);
  const point = new Vector3();
  model.damageRig.panels[panel].hinge.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const position = (child as Mesh).geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
      if (point.y < low.y) low = point.clone();
    }
  });
  return low;
}

test("REQ-038 the low corner of a loose bumper rests on the ground at its drag point", () => {
  const model = createCarModel();
  const both = hit(rear, 44, stepDamage(hit(front, 44), undefined, 1).state);
  syncCarDamage(model, both, 0);
  groundCarModel(model, () => 0);
  for (const panel of ["frontBumper", "rearBumper"] as const) {
    const low = lowest(model, panel);
    const [side, along] = DRAG_POINTS[panel];
    expect(low.y).toBeGreaterThanOrEqual(-0.005);
    expect(low.y).toBeLessThanOrEqual(0.015);
    expect(Math.hypot(low.x - side, low.z - along)).toBeLessThan(0.03);
  }
  // Driving shakes the bumper; it bounces up from the ground and never digs in.
  const heights: number[] = [];
  for (let step = 0; step < 90; step++) {
    updateCarModel(model, { ...pose, speed: kmh(40), steerAngle: 0 }, 1 / 60);
    syncCarDamage(model, both, 1 / 60);
    groundCarModel(model, () => 0);
    heights.push(lowest(model, "frontBumper").y);
  }
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(-0.03);
  expect(Math.max(...heights)).toBeGreaterThan(0.02);
});

test("REQ-038 hard braking dips the nose, and the dragging corner still stays on the road", () => {
  const model = createCarModel();
  const both = hit(rear, 44, stepDamage(hit(front, 44), undefined, 1).state);
  const lows: number[] = [];
  let speed = kmh(60);
  for (let step = 0; step < 100; step++) {
    speed = Math.max(0, speed - 9 / 60);
    updateCarModel(model, { ...pose, speed, steerAngle: 0 }, 1 / 60);
    groundCarModel(model, () => 0);
    syncCarDamage(model, both, 1 / 60);
    lows.push(Math.min(lowest(model, "frontBumper").y, lowest(model, "rearBumper").y));
  }
  expect(model.body.rotation.x).not.toBe(0);
  expect(Math.min(...lows)).toBeGreaterThanOrEqual(-0.015);
});
