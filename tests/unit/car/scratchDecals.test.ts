// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: a scratch is cut from the body of the car only when it or its panel changes.
import { beforeEach, expect, test, vi } from "vitest";
import type { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from "three";
import {
  CLEAN_WEAR,
  FULL_HEALTH,
  restoreWear,
  type DamageState,
  type PanelName,
  type Scratch,
  type WearState,
} from "../../../src/car/damage";
import {
  createCarModel,
  dentCarModel,
  restoreCarModel,
  syncCarDamage,
  type CarModel,
} from "../../../src/car/model";

/** Every decal that was cut, and which of them were freed again. */
const cut: BufferGeometry[] = [];
const freed = new Set<BufferGeometry>();
vi.mock("three/addons/geometries/DecalGeometry.js", async (original) => {
  const { DecalGeometry } =
    await original<typeof import("three/addons/geometries/DecalGeometry.js")>();
  class Counted extends DecalGeometry {
    constructor(...values: ConstructorParameters<typeof DecalGeometry>) {
      super(...values);
      cut.push(this);
      this.addEventListener("dispose", () => freed.add(this));
    }
  }
  return { DecalGeometry: Counted };
});

const damageOf = (scratches: readonly Scratch[], change: Partial<WearState> = {}): DamageState => ({
  ...FULL_HEALTH,
  wear: { ...CLEAN_WEAR, scratches, ...change },
});

/** What these tests look at in the mesh of a scratch. */
type Decal = Pick<Mesh<BufferGeometry, MeshBasicMaterial>, "geometry" | "material">;

function decalsOn(model: CarModel, name?: PanelName) {
  const { panels } = model.damageRig;
  const groups = name ? [panels[name]] : Object.values(panels);
  return groups.flatMap(({ scratch }) => scratch.children as unknown as Decal[]);
}

const PLACES: readonly PanelName[] = [
  ...(["frontLeft", "frontRight", "rearLeft", "rearRight"] as const),
  ...(["frontBumper", "rearBumper", "wingLeft", "wingRight"] as const),
];
const middle = (panel: PanelName) =>
  panel.endsWith("Bumper")
    ? 0
    : panel.startsWith("wing")
      ? 1.3
      : panel.startsWith("front")
        ? 0.2
        : -0.7;
/** Up to 24 scratches, three on each of eight panels. */
const many = (count: number): Scratch[] =>
  Array.from({ length: count }, (_, i) => {
    const panel = PLACES[i % 8] as PanelName;
    return { panel, at: middle(panel) + 0.1 * Math.floor(i / 8), length: 0.4 };
  });

/** The number of decals that `work` cuts. */
function cuts(work: () => void): number {
  const before = cut.length;
  work();
  return cut.length - before;
}

beforeEach(() => {
  cut.length = 0;
  freed.clear();
});

test("a slide cuts only the scratch that grows, and only after some centimetres", () => {
  const model = createCarModel();
  const [last, ...others] = many(8) as [Scratch, ...Scratch[]];
  const grown = (length: number) => damageOf([...others, { ...last, length }]);
  expect(cuts(() => syncCarDamage(model, grown(0.4), 0))).toBe(8);
  const steps = [0.41, 0.42, 0.43, 0.445, 0.45, 0.6];
  expect(steps.map((length) => cuts(() => syncCarDamage(model, grown(length), 0)))).toEqual([
    0, 0, 0, 1, 0, 1,
  ]);
  // The slide ends: the last centimetres show in the next picture, once.
  const end = grown(0.62);
  expect(cuts(() => syncCarDamage(model, end, 0))).toBe(0);
  expect(cuts(() => syncCarDamage(model, end, 0))).toBe(1);
  expect(cuts(() => syncCarDamage(model, end, 0))).toBe(0);
  // The same length in a new object, as at the longest scratch, changes nothing.
  expect(cuts(() => syncCarDamage(model, grown(0.62), 0))).toBe(0);
  expect(decalsOn(model)).toHaveLength(8);
  expect(freed.size).toBe(cut.length - 8);
  // It looks as if it had been cut at once.
  const [shown] = decalsOn(model, last.panel);
  const fresh = createCarModel();
  syncCarDamage(fresh, damageOf([{ ...last, length: 0.62 }]), 0);
  const [direct] = decalsOn(fresh, last.panel);
  for (const name of ["position", "uv", "normal"]) {
    expect(shown?.geometry.getAttribute(name).array, name).toEqual(
      direct?.geometry.getAttribute(name).array,
    );
  }
});

test("a scratch is one mesh, as before, and the 25th takes the place of the oldest", () => {
  const model = createCarModel();
  const scratches = many(24);
  syncCarDamage(model, damageOf(scratches), 0);
  const before = decalsOn(model);
  expect(before).toHaveLength(24);
  expect(new Set(before.map(({ material }) => material)).size).toBe(1);
  const next = [...scratches.slice(1), { panel: "bonnet", at: 0, length: 0.4 } as const];
  expect(cuts(() => syncCarDamage(model, damageOf(next), 0))).toBe(1);
  const after = decalsOn(model);
  expect(after).toHaveLength(24);
  expect(after.filter((mesh) => before.includes(mesh))).toHaveLength(23);
  expect(freed).toEqual(new Set([cut[0]]));
});

test("a scratch below 12 mm waits until it is long enough", () => {
  const model = createCarModel();
  const at = (length: number) => damageOf([{ panel: "frontLeft", at: 0.2, length }]);
  expect(cuts(() => syncCarDamage(model, at(0.011), 0))).toBe(0);
  expect(cuts(() => syncCarDamage(model, at(0.012), 0))).toBe(1);
  expect(decalsOn(model, "frontLeft")).toHaveLength(1);
});

const car = { x: 0, z: 0, heading: 0 };
const hit = { point: [0.9, 0.3], normal: [-1, 0], impactSpeed: 35 / 3.6 } as const;

test("a hit cuts only the scratches on the panels that it bends, one per picture", () => {
  const model = createCarModel();
  const scratches = many(24);
  const { panels } = model.damageRig;
  syncCarDamage(model, damageOf(scratches), 0);
  // The wear of a panel alone bends nothing: there is no other shape to follow.
  const worn = damageOf(scratches, { panels: { rearBumper: { dent: 0.1, hinge: 0 } } });
  expect(cuts(() => syncCarDamage(model, worn, 0))).toBe(0);

  const versions = () =>
    PLACES.map((name) => {
      const { geometry } = panels[name].surface as Mesh;
      return (geometry.getAttribute("position") as BufferAttribute).version;
    });
  const old = versions();
  dentCarModel(model, car, hit);
  const bent = PLACES.filter((_, i) => versions()[i] !== old[i]);
  expect(bent).toContain("frontLeft");
  expect(bent.length).toBeLessThan(5);
  const shapes = new Map(
    PLACES.map((name) => [name, decalsOn(model, name).map((m) => m.geometry)]),
  );
  const result = damageOf(scratches, { panels: { frontLeft: { dent: 0.2, hinge: 0 } } });
  const pictures = Array.from({ length: 24 }, () => cuts(() => syncCarDamage(model, result, 0)));
  expect(Math.max(...pictures)).toBe(1);
  expect(pictures.reduce((sum, one) => sum + one, 0)).toBe(3 * bent.length);
  for (const name of PLACES) {
    const same = decalsOn(model, name).every((m, i) => m.geometry === shapes.get(name)?.[i]);
    expect(same, name).toBe(!bent.includes(name));
  }
});

test("a slide along a bent panel cuts one scratch per picture, also the others that wait", () => {
  const model = createCarModel();
  const [last, ...others] = many(24) as [Scratch, ...Scratch[]];
  syncCarDamage(model, damageOf([...others, last]), 0);
  dentCarModel(model, car, hit);
  const lengths = Array.from({ length: 30 }, (_, i) => last.length + 0.01 * (i + 1));
  const pictures = lengths.map((length) =>
    cuts(() => syncCarDamage(model, damageOf([...others, { ...last, length }]), 0)),
  );
  expect(Math.max(...pictures)).toBe(1);
  // It grows by 30 cm, and the scratches beside it do not wait for its end.
  expect(pictures.reduce((sum, one) => sum + one, 0)).toBeGreaterThanOrEqual(12);
});

/** One health point of a repair, from `left` missing points, as the game does it. */
function point(model: CarModel, damage: DamageState, left: number): DamageState {
  const next = { ...damage, wear: restoreWear(damage.wear, 1 / left) };
  restoreCarModel(model, 1 / left);
  syncCarDamage(model, next, 0);
  return next;
}

test("a repair fades the scratches, cuts at most one per picture and frees all of them", () => {
  const model = createCarModel();
  dentCarModel(model, car, hit);
  const { scratchMaterial } = model.damageRig;
  let damage = damageOf(many(24));
  syncCarDamage(model, damage, 0);
  const door = new Set(decalsOn(model, "frontLeft").map(({ geometry }) => geometry));
  const back = decalsOn(model, "rearBumper").map(({ geometry }) => geometry);
  const gone = vi.fn();
  for (let left = 20; left > 1; left--) {
    expect(cuts(() => (damage = point(model, damage, left)))).toBeLessThanOrEqual(1);
    for (const { material } of decalsOn(model)) {
      expect(material.opacity).toBeCloseTo((left - 1) / 20, 9);
      if (left === 20) material.addEventListener("dispose", gone);
    }
    // Two pictures without a new point.
    for (let picture = 0; picture < 2; picture++)
      expect(cuts(() => syncCarDamage(model, damage, 0))).toBeLessThanOrEqual(1);
  }
  // The dent goes back below the scratches of the door, so these were cut again.
  expect(decalsOn(model, "frontLeft").some(({ geometry }) => door.has(geometry))).toBe(false);
  // Nothing bent the rear: its scratches only fade.
  expect(decalsOn(model, "rearBumper").map(({ geometry }) => geometry)).toEqual(back);
  expect(scratchMaterial.opacity).toBe(1);

  point(model, damage, 1);
  expect(decalsOn(model)).toEqual([]);
  expect(freed.size).toBe(cut.length);
  expect(gone).toHaveBeenCalledTimes(24);
  // Nothing is left to do for the scratches that are gone.
  expect(cuts(() => syncCarDamage(model, FULL_HEALTH, 0))).toBe(0);
});

test("a new slide after half a repair makes the last scratch strong again, without a jump", () => {
  const model = createCarModel();
  const scratch = { panel: "frontLeft", at: 0.2, length: 0.8 } as const;
  syncCarDamage(model, damageOf([scratch]), 0);
  syncCarDamage(model, damageOf([{ ...scratch, length: 0.4 }]), 0);
  const [mesh] = decalsOn(model, "frontLeft") as [Decal];
  expect(mesh.material.opacity).toBe(0.5);
  expect(cuts(() => syncCarDamage(model, damageOf([{ ...scratch, length: 0.6 }]), 0))).toBe(0);
  expect(mesh.material.opacity).toBeCloseTo(0.75, 12);
  expect(cuts(() => syncCarDamage(model, damageOf([{ ...scratch, length: 0.9 }]), 0))).toBe(1);
  expect(mesh.material).toBe(model.damageRig.scratchMaterial);
  expect(decalsOn(model, "frontLeft")).toEqual([mesh]);
});
