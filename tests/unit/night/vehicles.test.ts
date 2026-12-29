// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the lamps of the player's vehicle, on all five kinds.
import { Box3, Vector3, type Mesh, type MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { FULL_HEALTH, type DamageState } from "../../../src/car/damage";
import { VEHICLES } from "../../../src/car/spec";
import { frontBroken, LAMPS_OF, playerLamps } from "../../../src/night/vehicles";
import { createAnyVehicle } from "../car/anyVehicle";

const IDS = VEHICLES.map(({ id }) => id);
const damaged = (hinge: number, health = 60): DamageState => ({
  ...FULL_HEALTH,
  health,
  wear: { panels: { frontBumper: { dent: 0.2, hinge } }, glass: {}, wheels: {}, scratches: [] },
});
const strengthOf = (root: { getObjectByName(name: string): unknown }, name: string) =>
  ((root.getObjectByName(name) as Mesh).material as MeshStandardMaterial).emissiveIntensity;

describe("REQ-075 where the lamps are", () => {
  it("knows every kind of vehicle", () => {
    expect(Object.keys(LAMPS_OF).sort()).toEqual([...IDS].sort());
  });

  it.each(IDS.filter((id) => id !== "bicycle"))("has them on the glass of the %s", (id) => {
    const { root } = createAnyVehicle(id);
    const { front, rear } = LAMPS_OF[id];
    for (const [names, [aside, high, ahead]] of [
      [["headlight", "lenses"], front],
      [["taillight"], rear],
    ] as const) {
      const mesh = names.map((name) => root.getObjectByName(name)).find(Boolean) as Mesh;
      const places = mesh.geometry.getAttribute("position");
      const lamp = new Box3();
      const point = new Vector3();
      // The corners of the glass around the left lamp.
      for (let i = 0; i < places.count; i++) {
        point.fromBufferAttribute(places, i);
        if (point.distanceTo(new Vector3(aside, high, ahead)) < 0.3) lamp.expandByPoint(point);
      }
      const middle = lamp.getCenter(new Vector3());
      expect(Math.abs(middle.x - aside), `${id} ${names[0]} x`).toBeLessThan(0.03);
      expect(Math.abs(middle.y - high), `${id} ${names[0]} y`).toBeLessThan(0.03);
      expect(Math.abs(middle.z - ahead), `${id} ${names[0]} z`).toBeLessThan(0.06);
    }
  });
});

describe("REQ-075 a badly damaged front", () => {
  it("is one with a bumper that has come loose, or a wreck", () => {
    expect(frontBroken(FULL_HEALTH)).toBe(false);
    expect(frontBroken(damaged(0))).toBe(false);
    expect(frontBroken(damaged(0.49))).toBe(false);
    expect(frontBroken(damaged(0.5))).toBe(true);
    expect(frontBroken({ ...FULL_HEALTH, health: 0 })).toBe(true);
  });
});

describe("REQ-075 the lamps of the player", () => {
  const drive = { driven: true, broken: false, braking: false };

  it.each(IDS)("shine ahead of the %s, wherever it stands", (id) => {
    const { root } = createAnyVehicle(id);
    root.position.set(100, 13, -50);
    root.rotation.y = Math.PI / 2;
    const { show } = playerLamps();
    const lamps = show(root, id, drive);
    const { front } = LAMPS_OF[id];
    // Heading a quarter turn: ahead is +x.
    expect(lamps?.at.x).toBeCloseTo(100 + front[2], 1);
    expect(lamps?.at.y).toBeCloseTo(13 + front[1], 1);
    expect(lamps?.at.z).toBeCloseTo(-50, 1);
    expect(lamps?.ahead.x).toBeGreaterThan(0.99);
    expect(lamps?.ahead.length()).toBeCloseTo(1, 6);
    expect(lamps?.fronts).toHaveLength(id === "bicycle" ? 1 : 2);
    expect(lamps?.rears).toHaveLength(id === "bicycle" ? 1 : 2);
    for (const { x } of lamps?.rears ?? []) expect(x).toBeLessThan(100);
  });

  it("light their glass while somebody drives, and leave it as it was", () => {
    const { root } = createAnyVehicle("hatchback");
    const day = ["headlight", "taillight"].map((name) => strengthOf(root, name));
    const { show, rest } = playerLamps();
    show(root, "hatchback", drive);
    const [front, rear] = ["headlight", "taillight"].map((name) => strengthOf(root, name));
    expect(front).toBeGreaterThan(5 * (day[0] as number));
    expect(rear).toBeGreaterThan(2 * (day[1] as number));
    // The fog lamps have the same glass, so it is written once and comes back.
    rest();
    expect(["headlight", "taillight"].map((name) => strengthOf(root, name))).toEqual(day);
    rest();
    expect(["headlight", "taillight"].map((name) => strengthOf(root, name))).toEqual(day);
  });

  it("have brighter tail lamps while the driver brakes", () => {
    const { root } = createAnyVehicle("buggy");
    const { show, rest } = playerLamps();
    show(root, "buggy", drive);
    const rolling = strengthOf(root, "taillight");
    rest();
    show(root, "buggy", { ...drive, braking: true });
    expect(strengthOf(root, "taillight")).toBeGreaterThan(2 * rolling);
  });

  it("go dark in front when that is broken, and the tail lamps stay", () => {
    const { root } = createAnyVehicle("bus");
    const { show } = playerLamps();
    const lamps = show(root, "bus", { ...drive, broken: true });
    expect(lamps?.fronts).toEqual([]);
    expect(lamps?.rears).toHaveLength(2);
    expect(strengthOf(root, "lenses")).toBeLessThan(0.05);
    expect(strengthOf(root, "taillight")).toBeGreaterThan(1);
  });

  it("are dark while the vehicle is parked", () => {
    const { root } = createAnyVehicle("tank");
    const { show } = playerLamps();
    expect(show(root, "tank", { ...drive, driven: false })).toBeUndefined();
    expect(strengthOf(root, "lenses")).toBeLessThan(0.05);
    expect(strengthOf(root, "taillight")).toBeLessThan(0.05);
  });
});
