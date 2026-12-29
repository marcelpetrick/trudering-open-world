// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-056: what a crash does to the parts of the buggy, by the rules of the red car: a hard hit
// loosens a part, a harder or a second one tears it off, and the lamps follow a dent.
import { Group, Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createBuggyModel } from "../../../src/car/buggy";
import type { CrashContact } from "../../../src/car/collision";
import { FULL_HEALTH, stepDamage, type DamageState, type PanelName } from "../../../src/car/damage";
import { buggy } from "../../../src/car/spec";
import { createPanelDebris } from "../../../src/fx/panelDebris";

const car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
const kmh = (speed: number) => speed / 3.6;
const FRONT = { kind: "building", point: [0, buggy.length / 2], normal: [0, -1] } as const;
const [side, across] = [buggy.width / 2, [-1, 0] as const];
const HITS: Readonly<Record<string, Omit<CrashContact, "impactSpeed">>> = {
  bonnet: FRONT,
  frontLeft: { ...FRONT, point: [side, 0.2], normal: across },
  frontRight: { ...FRONT, point: [-side, 0.2], normal: [1, 0] },
  wingLeft: { ...FRONT, point: [side, 1.2], normal: across },
  wingRight: { ...FRONT, point: [-side, 1.2], normal: [1, 0] },
  mirrorLeft: { ...FRONT, point: [side, 0.7], normal: across },
  mirrorRight: { ...FRONT, point: [-side, 0.7], normal: [1, 0] },
};
const PARTS = Object.keys(HITS) as PanelName[];

function setUp() {
  const model = createBuggyModel();
  model.place(car, () => 0, 0);
  const torn: string[] = [];
  const debris = createPanelDebris(new Group(), () => 0);
  const show = (damage: DamageState) => {
    model.showDamage(damage, 0.1, {
      detach(name, hinge) {
        torn.push(name);
        debris.detach(name, hinge, car);
      },
      shatter: () => expect.unreachable("the buggy has no glass"),
    });
  };
  const hinge = (name: string) => model.root.getObjectByName(name) as Group;
  return { model, torn, debris, show, hinge };
}
const hit = (name: PanelName, speed: number) => {
  const contact = { ...HITS[name], impactSpeed: kmh(speed) } as CrashContact;
  return stepDamage(FULL_HEALTH, contact, 0, contact.kind, car).state;
};

describe("the parts of the buggy in a crash (REQ-056)", () => {
  it.each(PARTS)("%s: hangs loose from 40 km/h on and comes off at 80 km/h, once", (name) => {
    const { model, torn, debris, show, hinge } = setUp();
    const part = hinge(name);
    const turned = () => Math.hypot(part.rotation.x, part.rotation.y, part.rotation.z);
    show(hit(name, 39));
    expect([part.visible, turned()]).toEqual([true, 0]);
    show(hit(name, 40));
    expect(part.visible).toBe(true);
    expect(turned()).toBeGreaterThan(0.3);
    expect(torn).toEqual([]);

    const place = part.localToWorld(new Vector3());
    show(hit(name, 80));
    show(hit(name, 80));
    expect(part.visible).toBe(false);
    expect(torn.filter((other) => other === name)).toEqual([name]);
    const piece = debris.pieces.find((other) => other.name === name);
    // It starts where it was on the buggy.
    expect(Math.hypot((piece?.x ?? 9) - place.x, (piece?.z ?? 9) - place.z)).toBeLessThan(0.7);

    model.repair();
    expect([part.visible, turned()]).toEqual([true, 0]);
  });

  it("holds all that it can lose with a mesh of its own, and the frame stays", () => {
    const { model, show, hinge } = setUp();
    for (const name of PARTS) {
      const meshes: Mesh[] = [];
      hinge(name).traverse((part) => {
        if (part instanceof Mesh) meshes.push(part as Mesh);
      });
      // The mudguards lie on the shadow of their wheels and throw none of their own.
      expect(
        meshes.map(({ castShadow }) => castShadow),
        name,
      ).toEqual([!name.startsWith("wing")]);
      show(hit(name, 80));
    }
    expect(model.root.getObjectByName("paint")?.visible).toBe(true);
    expect(model.panelsComeOff).toBe(false);
  });

  it("the mudguard still turns with its wheel while it hangs", () => {
    const { model, show, hinge } = setUp();
    model.place({ ...car, steerAngle: 0.3 }, () => 0, 0);
    show(hit("wingLeft", 40));
    const wheel = hinge("wheel-front-left");
    expect(wheel.rotation.y).toBeCloseTo(0.3, 9);
    expect(hinge("wingLeft").parent).toBe(wheel);
  });

  it.each([
    ["front", 1, ["bonnet", "lenses", "machinery"]],
    ["rear", -1, ["taillight", "machinery"]],
  ] as const)("the lamps at the %s follow a dent and return with the repair", (_, end, names) => {
    const { model } = setUp();
    const meshes = names.map((name) => {
      const found = model.root.getObjectByName(name);
      return (found instanceof Mesh ? found : found?.getObjectByProperty("type", "Mesh")) as Mesh;
    });
    const placesOf = ({ geometry }: Mesh) => [...geometry.getAttribute("position").array];
    const before = meshes.map(placesOf);
    const point = [0.2, (buggy.length / 2) * end] as const;
    model.dent(car, { point, normal: [0, -end], impactSpeed: kmh(60) });
    meshes.forEach((mesh, which) => {
      const was = before[which] as number[];
      const moved = placesOf(mesh).map((value, i) => ((was[i] as number) - value) * end);
      expect(Math.max(...moved.filter((_value, i) => i % 3 === 2)), names[which]).toBeGreaterThan(
        0.12,
      );
    });
    model.repair();
    expect(meshes.map(placesOf)).toEqual(before);
  });
});
