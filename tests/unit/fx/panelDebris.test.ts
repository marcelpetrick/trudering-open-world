// SPDX-License-Identifier: GPL-3.0-or-later
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, type MeshStandardMaterial } from "three";
import { assert, expect, test } from "vitest";
import { createPanelDebris, doorLaunch } from "../../../src/fx/panelDebris";

test("detached panels fall, bounce, settle, and live for thirty seconds with a FIFO cap", () => {
  const world = new Group();
  const debris = createPanelDebris(world, () => 0);
  const hinge = new Group();
  const panel = new Mesh(new BoxGeometry(0.1, 0.5, 0.9));
  hinge.position.y = 1;
  hinge.add(panel);
  const car = { heading: 0, speed: 10, x: -1, z: 0 };

  debris.detach("frontLeft", hinge, car);
  expect(debris.count).toBe(1);
  const copy = world.children[1];
  assert(copy);
  expect(copy.position.y).toBe(1);
  debris.step(0.3);
  expect(copy.position.y).toBeLessThan(1);
  let rose = false;
  for (let i = 0; i < 120; i++) {
    const y = copy.position.y;
    debris.step(1 / 60);
    if (i > 12 && copy.position.y > y) rose = true;
  }
  expect(rose).toBe(true);
  expect(copy.position.y).toBeCloseTo(0.065);
  debris.step(27.69);
  expect(debris.count).toBe(1);
  debris.step(0.02);
  expect(debris.count).toBe(0);
  debris.detach("frontLeft", hinge, car);
  for (let i = 0; i < 11; i++) debris.detach("bonnet", hinge, car);
  expect(world.children.map(({ name }) => name)).toContain("frontLeft debris");
  debris.detach("bonnet", hinge, car);
  expect(debris.count).toBe(12);
  expect(world.children.map(({ name }) => name)).not.toContain("frontLeft debris");

  debris.shatter(panel, car);
  expect(debris.shards).toBe(18);
  debris.step(2.1);
  expect(debris.shards).toBe(0);
});

const kmh = (value: number) => value / 3.6;

test("a panel centred on the car has finite scatter without a radial kick", () => {
  const debris = createPanelDebris(new Group(), () => 0);
  const hinge = new Group();
  hinge.position.y = 2;
  hinge.add(new Mesh(new BoxGeometry()));
  debris.detach("bonnet", hinge, { heading: 0, speed: 10, x: 0, z: 0 });
  debris.step(0.125);
  const [piece] = debris.pieces;
  assert(piece);
  expect(piece.name).toBe("bonnet");
  expect(piece.x).toBeCloseTo(-0.036289831035537644, 12);
  expect(piece.z).toBeCloseTo(0.25201838007778865, 12);
});

test("REQ-038 a torn-off door starts with the car's speed plus the push of the hit", () => {
  const parked = { heading: 0, speed: 0, x: 0, z: 0 };
  const side = { normal: [-1, 0] as const, impactSpeed: kmh(80), car: parked };
  expect(doorLaunch("frontLeft", side)).toEqual({
    vx: expect.closeTo(kmh(80) * 0.25, 12) as number,
    vy: expect.closeTo(2.5 + 0.04 * kmh(80), 12) as number,
    vz: 0,
    spin: expect.closeTo(6 + 0.2 * kmh(80), 12) as number,
  });
  // A weak hit still pushes 4 m/s; a hard one at most 8 m/s; right doors go to the right.
  expect(doorLaunch("rearLeft", { ...side, impactSpeed: kmh(40) }).vx).toBe(4);
  expect(doorLaunch("frontRight", { ...side, impactSpeed: kmh(200) }).vx).toBe(-8);
  // The car's velocity is added in full, and a glancing hit pushes the door along the car.
  const moving = { heading: Math.PI / 2, speed: 20, x: 0, z: 0 };
  const glancing = { normal: [-0.6, -0.8] as const, impactSpeed: kmh(40), car: moving };
  const launch = doorLaunch("frontRight", glancing);
  expect(launch.vx).toBeCloseTo(20 + -0.6 * 0.25 * kmh(40), 12);
  expect(launch.vz).toBeCloseTo(4, 12);
  // A drifting car moves along its way, not along its nose: this one slides along +x.
  const sliding = { heading: 0, speed: 20, x: 0, z: 0, tyres: { slipAngle: -Math.PI / 2 } };
  const lost = doorLaunch("frontLeft", { normal: [0, 0], impactSpeed: kmh(40), car: sliding });
  expect(lost.vx).toBeCloseTo(20 + 4, 12);
  expect(lost.vz).toBeCloseTo(0, 12);
});

function flight(car: { heading: number; speed: number; x: number; z: number }, impact: number) {
  const world = new Group();
  const debris = createPanelDebris(world, () => 0);
  const hinge = new Group();
  hinge.position.set(car.x + 0.84, 0.81, car.z + 0.25);
  hinge.add(new Mesh(new BoxGeometry(0.1, 0.6, 1)));
  debris.detach("frontLeft", hinge, car, { normal: [-1, 0], impactSpeed: kmh(impact), car });
  let landed: { x: number; z: number; t: number } | undefined;
  let highest = 0;
  for (let tick = 1; tick <= 240; tick++) {
    debris.step(1 / 60);
    const [piece] = debris.pieces;
    assert(piece);
    highest = Math.max(highest, piece.y);
    if (!landed && piece.y <= 0.0651) landed = { x: piece.x, z: piece.z, t: tick / 60 };
  }
  return { landed, highest, rest: debris.pieces[0] };
}

test("REQ-038 a door torn off by the weakest hit flies, spins and lands at least 2 m away", () => {
  const parked = flight({ heading: 0, speed: 0, x: 0, z: 0 }, 40);
  assert(parked.landed && parked.rest);
  expect(parked.highest).toBeGreaterThan(1.1);
  expect(Math.hypot(parked.landed.x, parked.landed.z)).toBeGreaterThanOrEqual(2);
  expect(parked.rest).toMatchObject({ name: "frontLeft", resting: true });
  expect(Math.hypot(parked.rest.x, parked.rest.z)).toBeGreaterThan(
    Math.hypot(parked.landed.x, parked.landed.z),
  );
  // The car drives on at 50 km/h along z; the door lands beside and behind it.
  const speed = kmh(50);
  const moving = flight({ heading: 0, speed, x: 0, z: 0 }, 40);
  assert(moving.landed);
  const car = { x: 0, z: speed * moving.landed.t };
  expect(Math.hypot(moving.landed.x - car.x, moving.landed.z - car.z)).toBeGreaterThanOrEqual(2);
  expect(moving.landed.z).toBeGreaterThan(speed * 0.5);
});

test("REQ-036 other panels drop as before, with or without the hit that tore them off", () => {
  const start = (hit: boolean) => {
    const world = new Group();
    const debris = createPanelDebris(world, () => 0);
    const hinge = new Group();
    hinge.position.set(0, 0.9, 1.2);
    hinge.add(new Mesh(new BoxGeometry(1.4, 0.05, 1)));
    const car = { heading: 0, speed: 0, x: 0, z: 0 };
    const before = { ...car, speed: kmh(60) };
    const tear = { normal: [0, -1] as const, impactSpeed: kmh(80), car: before };
    debris.detach("bonnet", hinge, car, hit ? tear : undefined);
    debris.step(0.25);
    return debris.pieces[0];
  };
  expect(start(true)).toEqual(start(false));
});

test("REQ-039 shards burst from a point, as from a pane", () => {
  const world = new Group();
  const debris = createPanelDebris(world, () => 0);
  debris.shardsAt({ x: 5, y: 1.2, z: -3 }, { heading: 0, speed: 0, x: 5, z: -3 });
  expect(debris.shards).toBe(18);
  const shards = world.children[0] as InstancedMesh;
  const at = new Matrix4();
  for (let i = 0; i < 18; i++) {
    shards.getMatrixAt(i, at);
    const [x, y, z] = [at.elements[12], at.elements[13], at.elements[14]];
    expect(Math.abs(x - 5)).toBeLessThanOrEqual(0.27);
    expect(Math.abs(y - 1.2)).toBeLessThanOrEqual(0.15);
    expect(Math.abs(z + 3)).toBeLessThanOrEqual(0.23);
  }
});

test("REQ-039 a panel of a thrown car flies on with it in its paint and comes to rest", () => {
  const world = new Group();
  const debris = createPanelDebris(world, () => 0);
  debris.npcPanel({ x: 0, y: 1, z: 0 }, { vx: 12, vy: -1, vz: 0 }, 0x3366cc);
  expect(debris.count).toBe(1);
  const piece = world.children[1] as Group;
  expect(piece.name).toBe("npc panel debris");
  const plate = piece.children[0] as Mesh;
  expect((plate.material as MeshStandardMaterial).color.getHex()).toBe(0x3366cc);
  debris.step(1 / 60);
  const [first] = debris.pieces;
  assert(first);
  // It keeps the car's velocity (12 m/s along x, give or take 1.5 m/s) and pops up.
  expect(first.x).toBeGreaterThan((10.5 / 60) * 0.99);
  expect(first.x).toBeLessThan((13.5 / 60) * 1.01);
  expect(first.y).toBeGreaterThan(1);
  for (let i = 0; i < 600; i++) debris.step(1 / 60);
  expect(debris.pieces[0]).toMatchObject({ name: "npc panel", resting: true });
  expect(debris.pieces[0]?.y).toBeCloseTo(0.065, 6);
  // The same paint shares one material.
  debris.npcPanel({ x: 0, y: 1, z: 0 }, { vx: 0, vy: 0, vz: 0 }, 0x3366cc);
  const second = (world.children[2] as Group).children[0] as Mesh;
  expect(second.material).toBe(plate.material);
});
