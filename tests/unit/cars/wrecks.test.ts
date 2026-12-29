// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-036 and REQ-039: a thrown traffic car as its own mesh: it follows its body, dents where it
// is hit or lands, and loses the glass of the pane that is hit.
import {
  Group,
  Mesh,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type InterleavedBufferAttribute,
  type Material,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { fromBodyFrame, stepBody, type FlightWorld } from "../../../src/cars/flight";
import { newDamage, type CarDamage } from "../../../src/cars/crashDamage";
import { UNSEEN } from "../../../src/cars/carFleet";
import { CAR_DESIGNS, type CarDesign } from "../../../src/cars/carDesigns";
import { carForm } from "../../../src/cars/carForms";
import { FINISH, PANE, PIECE } from "../../../src/cars/carMold";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { createPileup, type Wreck } from "../../../src/cars/pileup";
import { DENT_RADIUS, MAX_DENT } from "../../../src/cars/wreck";
import { MAX_WRECKS, createWrecks, paneOf, type WreckHit } from "../../../src/cars/wrecks";
import { flatPress, hitAt, instanceValues } from "../npc/fixtures";

const flat: FlightWorld = { groundAt: () => 0 };

/** A pile-up with one car (saloon) thrown from the side at kmh, standing at x, z facing +z. */
function thrown(kmh: number, x = 0, z = 0) {
  const pileup = createPileup(flat);
  pileup.throwCar(
    { id: 1, variant: 1, paint: 0x2d5a96, speed: 0 },
    { x, z, heading: 0 },
    hitAt([x - 0.89, z], [-1, 0], kmh),
  );
  return { pileup, wreck: pileup.wrecks[0] as Wreck };
}

/** Wrecks with a picture after each hit: the mesh shows a hit in the next one. */
function drawnWrecks(...all: Parameters<typeof createWrecks>) {
  const meshes = createWrecks(...all);
  const [dent, wear] = [meshes.dent.bind(meshes), meshes.wear.bind(meshes)];
  return Object.assign(meshes, {
    dent(id: number, hit: WreckHit) {
      dent(id, hit);
      meshes.refresh();
    },
    wear(id: number, damage: CarDamage) {
      const loose = wear(id, damage);
      meshes.refresh();
      return loose;
    },
  });
}

/** The numbers of the triangles that a wreck draws, without those at the end of its index. */
function drawn({ geometry }: { readonly geometry: BufferGeometry }) {
  return Array.from(geometry.index?.array.slice(0, geometry.drawRange.count) ?? []);
}
/** The panes, and the ground as -1, that are drawn. */
function shownPanes(mesh: Mesh) {
  const { panes, pieces } = carForm(1, 0);
  return new Set(drawn(mesh).map((i) => (pieces[i] === PIECE.ground ? -1 : (panes[i] as number))));
}
/** The brake lamps, the left and right indicators and the driver. */
const lampsOf = (mesh: Mesh) => instanceValues(mesh, "instanceLamps");

function shift(mesh: Mesh, variant: number) {
  const rest = carForm(variant, 0).positions;
  const now = mesh.geometry.getAttribute("position").array;
  let largest = 0;
  let at = 0;
  for (let i = 0; i < rest.length; i += 3) {
    const moved = Math.hypot(
      (now[i] ?? 0) - (rest[i] ?? 0),
      (now[i + 1] ?? 0) - (rest[i + 1] ?? 0),
      (now[i + 2] ?? 0) - (rest[i + 2] ?? 0),
    );
    if (moved > largest) {
      largest = moved;
      at = i;
    }
  }
  return {
    largest,
    move: [0, 1, 2].map((k) => (now[at + k] ?? 0) - (rest[at + k] ?? 0)),
  };
}

describe("wreck meshes (REQ-039)", () => {
  it("allows a pile-up of eight wrecks, the most shapes of their own (REQ-082, REQ-088)", () => {
    expect(MAX_WRECKS).toBe(8);
  });

  it("follows each thrown car at the pose of its body and drops it when it goes", () => {
    const { pileup, wreck } = thrown(100);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    expect(meshes.size).toBe(1);
    expect(meshes.has(1)).toBe(true);
    const mesh = parent.children[0] as Mesh;
    expect(mesh.name).toBe("NPC wreck");
    for (let t = 0; t < 30; t++) stepBody(wreck.body, flat);
    meshes.sync(pileup.wrecks);
    const bottom = fromBodyFrame(wreck.body, 0, -wreck.body.halfHeight, 0);
    expect(mesh.position.toArray()).toEqual(bottom);
    expect(mesh.quaternion.toArray()).toEqual([
      wreck.body.qx,
      wreck.body.qy,
      wreck.body.qz,
      wreck.body.qw,
    ]);
    // It flies: up in the air and rolled over a little.
    expect(mesh.position.y).toBeGreaterThan(0.3);
    expect(Math.abs(mesh.quaternion.z)).toBeGreaterThan(0.05);
    const dispose = vi.spyOn(mesh.geometry, "dispose");
    // Its place is in a buffer of its own.
    const freed = vi.fn();
    mesh.addEventListener("dispose" as "added", freed);
    pileup.remove(1);
    meshes.sync(pileup.wrecks);
    expect([meshes.size, parent.children.length]).toEqual([0, 0]);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it("draws a hit car once while the game loads, where nobody sees it (REQ-073)", () => {
    const { pileup } = thrown(30);
    const parent = new Group();
    const template = new Mesh();
    template.layers.set(3);
    const meshes = drawnWrecks(parent, template);
    const undo = meshes.rehearse();
    const hidden = parent.children[0] as Mesh;
    // It is drawn although it is out of the view, and it is no wreck.
    expect([hidden.position.y, hidden.frustumCulled, hidden.visible]).toEqual([
      ...[UNSEEN, false, true],
    ]);
    expect([meshes.size, hidden.layers.mask, hidden.castShadow]).toEqual([0, 8, false]);
    const [freed, kept] = [vi.fn(), vi.fn()];
    hidden.addEventListener("dispose" as "added", freed);
    hidden.geometry.addEventListener("dispose", freed);
    (hidden.material as Material).addEventListener("dispose", kept);
    undo();
    expect(parent.children).toEqual([]);
    expect(freed).toHaveBeenCalledTimes(2);
    expect(kept).not.toHaveBeenCalled();
    // The first wreck has the same material, so it finds the shader ready.
    meshes.sync(pileup.wrecks);
    expect((parent.children[0] as Mesh).material).toBe(hidden.material);
  });

  it("leaves nothing behind when the layer goes (REQ-080)", () => {
    const { pileup } = thrown(30);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    const mesh = parent.children[0] as Mesh;
    const dispose = vi.spyOn(mesh.geometry, "dispose");
    const freed = vi.fn();
    (mesh.material as Material).addEventListener("dispose", freed);
    meshes.dispose();
    expect([meshes.size, parent.children.length]).toEqual([0, 0]);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it("copies the shadow settings and layers of the batch", () => {
    const { pileup } = thrown(20);
    const template = new Mesh();
    template.castShadow = true;
    template.layers.enable(3);
    const parent = new Group();
    drawnWrecks(parent, template).sync(pileup.wrecks);
    const mesh = parent.children[0] as Mesh;
    expect([mesh.castShadow, mesh.receiveShadow, mesh.layers.isEnabled(3)]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("dents the body inwards at a hit on its front", () => {
    const { pileup, wreck } = thrown(0);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    // The player's car hits the front at 8 m/s: 8 x 0.025 m = 0.2 m inwards (towards -z).
    meshes.dent(1, { x: wreck.body.x, y: 0.55, z: 2.25, dent: [0, 0, -1], speed: 8 });
    const { largest, move } = shift(parent.children[0] as Mesh, 1);
    expect(largest).toBeGreaterThan(0.15);
    expect(largest).toBeLessThanOrEqual(0.2 + 1e-6);
    expect(move[2]).toBeLessThan(0);
    // The dented paint folds and is scraped, the more the deeper; the rest and the lamps stay whole.
    const { finishes, positions } = carForm(1, 0);
    const wear = (parent.children[0] as Mesh).geometry.getAttribute("wear");
    const at = (i: number) => positions[3 * i + 2] as number;
    const folds = Array.from(finishes, (finish, i) => [finish, at(i), wear.getX(i)] as const);
    // (The windscreen has cracks of its own.)
    const bent = folds.filter(([finish, , share]) => share > 0 && finish !== FINISH.glass);
    expect(new Set(bent.map(([finish]) => finish))).toEqual(new Set([FINISH.paint]));
    expect(Math.min(...bent.map(([, z]) => z))).toBeGreaterThan(2.25 - DENT_RADIUS);
    expect(Math.max(...bent.map(([, , share]) => share))).toBeCloseTo(largest / MAX_DENT, 1);
    // A hit on a wreck that went is ignored.
    meshes.dent(99, { x: 0, y: 0, z: 0, dent: [0, 0, -1], speed: 8 });
  });

  it("dents the roof of a car that lands upside down", () => {
    const { pileup, wreck } = thrown(0);
    Object.assign(wreck.body, { qx: 0, qy: 0, qz: 1, qw: 0 });
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    // The ground pushes up; the roof is at the bottom now.
    meshes.dent(1, { x: 0, y: 0, z: 0, dent: [0, 1, 0], speed: 6 });
    const { largest, move } = shift(parent.children[0] as Mesh, 1);
    expect(largest).toBeGreaterThan(0.1);
    // In the frame of the car the roof moves down, into the cabin.
    expect(move[1]).toBeLessThan(0);
  });

  it("cracks, then shatters only the hit pane, and reports where its glass falls", () => {
    const { pileup, wreck } = thrown(0);
    const parent = new Group();
    const onShatter = vi.fn<NonNullable<Parameters<typeof createWrecks>[2]>>();
    const meshes = drawnWrecks(parent, new Mesh(), onShatter);
    meshes.sync(pileup.wrecks);
    const side: WreckHit = { x: -0.89, y: 0.9, z: 0, dent: [1, 0, 0], speed: 15 / 3.6 };
    meshes.dent(1, { ...side, speed: 14.9 / 3.6 });
    const mesh = parent.children[0] as Mesh;
    const { panes, index } = carForm(1, 0);
    const wear = mesh.geometry.getAttribute("wear");
    const cracks = (pane: number) =>
      Math.max(...Array.from(panes, (at, i) => (at === pane ? wear.getX(i) : 0)));
    expect(cracks(PANE.lowX)).toBe(0);
    meshes.dent(1, side);
    // Cracks shine in this window only.
    expect(cracks(PANE.lowX)).toBeGreaterThan(0.2);
    expect(cracks(PANE.highX)).toBe(0);
    expect(drawn(mesh)).toHaveLength(index.length);
    expect(onShatter).not.toHaveBeenCalled();
    meshes.dent(1, side);
    expect(shownPanes(mesh)).toEqual(new Set([-1, 0, 1, 2, 4]));
    const gone = Array.from(index).filter((i) => panes[i] === PANE.lowX).length;
    expect(drawn(mesh)).toHaveLength(index.length - gone);
    expect(onShatter).toHaveBeenCalledTimes(1);
    const shatter = onShatter.mock.calls[0];
    if (!shatter) throw new Error("no shatter");
    const [at, body] = shatter;
    // The low-x side window: left of the centre, at window height.
    expect(at.x).toBeLessThan(-0.6);
    expect(at.y).toBeGreaterThan(0.8);
    expect(body).toBe(wreck.body);
    // A shattered pane stays shattered.
    meshes.dent(1, { ...side, speed: 40 / 3.6 });
    expect(onShatter).toHaveBeenCalledTimes(1);
  });

  it("names the pane a push hits; nothing breaks from below", () => {
    expect(paneOf([1, 0, 0], [0, 0, 0])).toBe(3);
    expect(paneOf([-1, 0, 0], [0, 0, 0])).toBe(4);
    expect(paneOf([0, 0, -1], [0, 0, 0])).toBe(1);
    expect(paneOf([0, 0, 1], [0, 0, 0])).toBe(2);
    expect(paneOf([0, -1, 0], [0, 1, 1])).toBe(1);
    expect(paneOf([0, -1, 0], [0, 1, -1])).toBe(2);
    expect(paneOf([0, -1, 0], [])).toBe(1);
    expect(paneOf([0, 1, 0], [0, 0, 0])).toBe(0);
    expect(paneOf([], [])).toBe(2);
  });

  it("blinks the hazard lamps", () => {
    const { pileup } = thrown(0);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    const mesh = parent.children[0] as Mesh;
    expect(lampsOf(mesh)).toEqual([0, 1, 1, 0]);
    meshes.update(0.4);
    expect(lampsOf(mesh)).toEqual([0, 0, 0, 0]);
    meshes.update(0.35);
    expect(lampsOf(mesh)).toEqual([0, 1, 1, 0]);
    // Parked cars have nobody who switches them on.
    const dark = new Group();
    const parked = drawnWrecks(dark, new Mesh(), undefined, false);
    parked.sync(pileup.wrecks);
    parked.update(0.01);
    expect(lampsOf(dark.children[0] as Mesh)).toEqual([0, 0, 0, 0]);
  });

  it("shows the driver only while one sits inside, and uploads only what has changed", () => {
    const { pileup } = thrown(0);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    const mesh = parent.children[0] as Mesh;
    const { data: lamps } = mesh.geometry.getAttribute(
      "instanceLamps",
    ) as InterleavedBufferAttribute;
    meshes.update(0.01, undefined, (id) => (id === 1 ? 1 : 0));
    expect(lampsOf(mesh)[3]).toBe(1);
    const { version } = lamps;
    meshes.update(0.01, undefined, (id) => (id === 1 ? 1 : 0));
    expect(lamps.version).toBe(version);
    // A flash of the headlights (REQ-078).
    meshes.update(0.01, undefined, (id) => (id === 1 ? 2 : 0));
    expect(lampsOf(mesh)[3]).toBe(2);
    meshes.update(0.01, undefined, (id) => (id === 2 ? 1 : 0));
    expect(lampsOf(mesh)[3]).toBe(0);
    expect(lamps.version).toBeGreaterThan(version);
  });

  it("turns the wheels of a car that rolls, not of one that flies, and drops its ground", () => {
    const { pileup, wreck } = thrown(0);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    const mesh = parent.children[0] as Mesh;
    const turn = () => mesh.geometry.getAttribute("instancePose").getX(0);
    const { wheel } = CAR_DESIGNS[1] as CarDesign;
    Object.assign(wreck.body, { vx: 0, vz: 3, vy: 0, face: "wheels" });
    meshes.update(0.1);
    expect(turn()).toBeCloseTo(0.3 / wheel, 6);
    expect(shownPanes(mesh).has(-1)).toBe(true);
    wreck.body.vy = 2;
    meshes.update(0.1);
    expect(turn()).toBeCloseTo(0.3 / wheel, 6);
    expect(shownPanes(mesh).has(-1)).toBe(false);
    // Back on the road for 0.2 s, the ground under it is dark again.
    Object.assign(wreck.body, { vy: 0, vz: 0 });
    meshes.update(0.1);
    expect(shownPanes(mesh).has(-1)).toBe(false);
    meshes.update(0.11);
    expect(shownPanes(mesh).has(-1)).toBe(true);
  });

  it("dents every type at every side, with unit normals and stiff wheels (REQ-077)", () => {
    CAR_SHAPES.forEach((shape, variant) => {
      const pileup = createPileup(flat);
      const car = { id: 1, variant, paint: 0x2d5a96, speed: 0 };
      pileup.throwCar(car, { x: 0, z: 0, heading: 0 }, hitAt([-shape.width / 2, 0], [-1, 0], 0));
      const parent = new Group();
      const meshes = drawnWrecks(parent, new Mesh());
      meshes.sync(pileup.wrecks);
      const mesh = parent.children[0] as Mesh;
      const [side, end, top] = [shape.width / 2, shape.length / 2, shape.height];
      const hits: [number, number, number, number, number, number][] = [
        [-side, 0.6, 1.2, 1, 0, 0],
        [side, 0.6, -1.2, -1, 0, 0],
        [0, 0.5, end, 0, 0, -1],
        [0, 0.5, -end, 0, 0, 1],
        [0, top, 0, 0, -1, 0],
      ];
      for (const [x, y, z, dx, dy, dz] of hits) {
        const before = Float32Array.from(mesh.geometry.getAttribute("position").array);
        meshes.dent(1, { x, y, z, dent: [dx, dy, dz], speed: 12 });
        const after = mesh.geometry.getAttribute("position").array;
        const moved = before.reduce(
          (most, v, i) => Math.max(most, Math.abs((after[i] ?? 0) - v)),
          0,
        );
        expect(moved).toBeGreaterThan(0.15);
        // The dent, and the crumpled sheet around it.
        expect(moved).toBeLessThanOrEqual(MAX_DENT + 0.4);
      }
      const { pieces, positions } = carForm(variant, 0);
      const now = mesh.geometry.getAttribute("position").array;
      const normals = mesh.geometry.getAttribute("normal").array;
      // A wheel moves with its side (REQ-082) and keeps its form.
      const wheels = new Map<number, number>();
      pieces.forEach((piece, i) => {
        const at = 3 * i;
        const length = Math.hypot(normals[at] ?? 0, normals[at + 1] ?? 0, normals[at + 2] ?? 0);
        expect(Math.abs(length - 1)).toBeLessThan(1e-5);
        if (piece < PIECE.wheel || piece >= PIECE.wheel + 4) return;
        const push = (now[at] as number) - (positions[at] as number);
        if (!wheels.has(piece)) wheels.set(piece, push);
        expect(push).toBeCloseTo(wheels.get(piece) as number, 5);
        expect([now[at + 1], now[at + 2]]).toEqual([positions[at + 1], positions[at + 2]]);
      });
      expect(shownPanes(mesh)).toEqual(new Set([-1, 0]));
    });
  });
});

describe("REQ-068 the damage of a hit car", () => {
  const design = CAR_DESIGNS[1] as CarDesign;
  /** A standing saloon that faces +z, and the vertices of its pieces. */
  function car() {
    const { pileup, wreck } = thrown(0);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    const mesh = parent.children[0] as Mesh;
    const { pieces } = carForm(1, 0);
    const of = (piece: number) => {
      const attribute = mesh.geometry.getAttribute("position");
      return [...pieces].flatMap((p, i) =>
        p === piece ? [[attribute.getX(i), attribute.getY(i), attribute.getZ(i)] as const] : [],
      );
    };
    const broken = (piece: number) => {
      const attribute = mesh.geometry.getAttribute("wear");
      return new Set([...pieces].flatMap((p, i) => (p === piece ? [attribute.getX(i)] : [])));
    };
    const wear = (change: Partial<CarDamage>) => meshes.wear(1, { ...newDamage(), ...change });
    /** The wear of the painted sheet nearest to a place on the whole car. */
    const wearAt = (x: number, y: number, z: number) => {
      const { finishes, positions } = carForm(1, 0);
      const far = Array.from(pieces, (piece, i) =>
        piece === PIECE.body && finishes[i] === FINISH.paint
          ? Math.hypot(
              (positions[3 * i] as number) - x,
              (positions[3 * i + 1] as number) - y,
              (positions[3 * i + 2] as number) - z,
            )
          : Infinity,
      );
      return mesh.geometry.getAttribute("wear").getX(far.indexOf(Math.min(...far)));
    };
    const wearOf = (vertex: number) => mesh.geometry.getAttribute("wear").getX(vertex);
    return { meshes, wreck, of, broken, wear, wearAt, wearOf };
  }
  const span = (points: readonly (readonly number[])[], axis: number) => {
    const values = points.map((point) => point[axis] ?? 0);
    return [Math.min(...values), Math.max(...values)] as const;
  };

  it("a hanging bumper holds at one side and drops to the road at the other", () => {
    const { of, wear } = car();
    const front = PIECE.bumper;
    const before = of(front);
    const [low] = span(before, 1);
    expect(low).toBeCloseTo(design.sill, 6);
    expect(wear({ bumpers: ["hanging", "on"], hinges: [1, 1] })).toEqual([]);
    const now = of(front);
    const end = (side: number) => now.filter((_, i) => side * (before[i]?.[0] ?? 0) > 0.8);
    // It holds on the left (+x) and hangs on the right, still above the road.
    expect(span(end(1), 1)[0]).toBeGreaterThan(design.sill - 0.03);
    expect(span(end(-1), 1)[0]).toBeLessThan(design.sill - 0.2);
    expect(span(end(-1), 1)[0]).toBeGreaterThan(-0.15);
    // The loose end swings away from the car, and the rear bumper stays.
    const loose = before.filter(([x]) => x < -0.8);
    expect(span(end(-1), 2)[1]).toBeGreaterThan(span(loose, 2)[1] + 0.1);
    expect(span(of(PIECE.bumper + 1), 1)[0]).toBeCloseTo(design.sill, 6);
    // The other way round at the rear.
    const other = car();
    other.wear({ bumpers: ["on", "hanging"], hinges: [1, -1] });
    const rear = other.of(PIECE.bumper + 1);
    const right = rear.filter(([x]) => x > 0.7);
    expect(span(right, 1)[0]).toBeLessThan(design.sill - 0.2);
    expect(span(rear, 2)[0]).toBeLessThan(-(CAR_SHAPES[1]?.length ?? 0) / 2);
  });

  it("a lost bumper is off the car and lies in front of it, once", () => {
    const { of, wear, wreck } = car();
    const lost: Partial<CarDamage> = { bumpers: ["lost", "on"] };
    const [bumper, ...more] = wear(lost);
    expect(more).toEqual([]);
    expect(bumper).toMatchObject({ kind: "bumper", heading: 0 });
    expect(bumper?.length).toBeCloseTo(2 * wreck.body.halfWidth, 9);
    expect([bumper?.x, bumper?.y]).toEqual([0, design.sill + 0.19]);
    expect(bumper?.z).toBeCloseTo(wreck.body.halfLength + 0.1, 9);
    expect(new Set(of(PIECE.bumper).map(String)).size).toBe(1);
    expect(wear(lost)).toEqual([]);
  });

  it("a broken lamp is dark, and its glass and a hub cap fall at the right corner", () => {
    const { broken, wear, wreck } = car();
    const { halfLength, halfWidth } = wreck.body;
    const damage: Partial<CarDamage> = {
      lamps: [false, false, false, true],
      caps: [true, false, false, false],
    };
    const loose = wear(damage);
    expect(loose.map(({ kind }) => kind)).toEqual(["cap", "glass"]);
    // The cap of the front left wheel, the lamp at the rear right.
    expect(loose[0]?.x).toBeCloseTo(halfWidth + 0.1, 9);
    expect(loose[0]?.y).toBeCloseTo(design.wheel, 9);
    expect(loose[0]?.z).toBeCloseTo(design.front, 9);
    // The other axle, on the other side.
    const [rear] = car().wear({ caps: [false, false, false, true] });
    expect(rear?.x).toBeCloseTo(-(halfWidth + 0.1), 9);
    expect(rear?.z).toBeCloseTo(design.rear, 9);
    expect(loose[1]?.x).toBeCloseTo(-(halfWidth - 0.26), 9);
    expect(loose[1]?.z).toBeCloseTo(-(halfLength + 0.1), 9);
    expect(loose[1]?.y).toBeCloseTo(design.taillamp.low[0], 9);
    expect([0, 1, 2, 3].map((lamp) => [...broken(PIECE.lamp + lamp)])).toEqual([
      [0],
      [0],
      [0],
      [1],
    ]);
    expect(wear(damage)).toEqual([]);
  });

  it.each(CAR_SHAPES.map(({ name }, variant) => ({ name, variant })))(
    "the $name loses its bumpers and lamps, lies on its side and its roof, and gets pressed flat (REQ-077)",
    ({ variant }) => {
      const pileup = createPileup(flat);
      const start = { id: 1, variant, paint: 0, speed: 0 };
      pileup.throwCar(start, { x: 0, z: 0, heading: 0 }, hitAt([-0.8, 0], [-1, 0], 0));
      const wreck = pileup.wrecks[0] as Wreck;
      const { height } = CAR_SHAPES[variant] as (typeof CAR_SHAPES)[number];
      const parent = new Group();
      const meshes = drawnWrecks(parent, new Mesh());
      meshes.sync(pileup.wrecks);
      const mesh = parent.children[0] as Mesh;
      const loose = meshes.wear(1, {
        ...newDamage(),
        ...{ bumpers: ["lost", "hanging"], hinges: [1, 1] },
        ...{ lamps: [true, true, true, true], caps: [true, true, true, true] },
      });
      const kinds = loose.map(({ kind }) => kind).sort();
      expect(kinds).toEqual([
        "bumper",
        "cap",
        "cap",
        "cap",
        "cap",
        "glass",
        "glass",
        "glass",
        "glass",
      ]);
      const { pieces, positions } = carForm(variant, 0);
      const wear = mesh.geometry.getAttribute("wear");
      const now = mesh.geometry.getAttribute("position").array;
      pieces.forEach((piece, i) => {
        const lamp = piece >= PIECE.lamp && piece < PIECE.lamp + 4;
        expect(wear.getX(i)).toBe(lamp ? 1 : 0);
        if (piece === PIECE.bumper) expect(now[3 * i]).toBe(0);
        if (piece === PIECE.body) expect(now[3 * i]).toBe(positions[3 * i]);
      });
      expect(now.every(Number.isFinite)).toBe(true);

      // How high the drawn car reaches in the world, and how low.
      const reach = () => {
        meshes.sync(pileup.wrecks);
        mesh.updateMatrixWorld(true);
        const heights = Array.from(pieces.keys())
          .filter((i) => pieces[i] !== PIECE.ground && pieces[i] !== PIECE.sign)
          .map((i) => mesh.localToWorld(new Vector3().fromArray(now, 3 * i)).y);
        return [Math.min(...heights), Math.max(...heights)] as const;
      };
      const { body } = wreck;
      const [r, middle] = [Math.SQRT1_2, body.halfWidth];
      Object.assign(body, { qx: 0, qy: 0, qz: r, qw: r, y: middle });
      const [low, high] = reach();
      expect(low).toBeGreaterThan(-0.06);
      expect(high).toBeLessThan(2 * middle + 0.06);
      Object.assign(body, { qx: 0, qy: 0, qz: 1, qw: 0, y: body.halfHeight });
      const [roof, wheels] = reach();
      expect(roof).toBeGreaterThan(-0.05);
      // The loose end of the bumper reaches a little below the road when the car stands.
      expect(wheels).toBeGreaterThan(height - 0.01);
      expect(wheels).toBeLessThan(height + 0.1);
      Object.assign(body, { qx: 0, qy: 0, qz: 0, qw: 1, y: body.halfHeight });
      const [, standing] = reach();
      wreck.press = flatPress(wreck.variant);
      meshes.sync(pileup.wrecks);
      // What a tank presses shows within eight pictures.
      for (let picture = 0; picture < 8; picture++) meshes.refresh();
      expect(reach()[1]).toBeLessThan(0.5 * standing);
    },
  );

  it("a torn wheel and a torn door are off the car and lie beside it, once (REQ-082)", () => {
    const { of, wear, wreck } = car();
    const { halfWidth } = wreck.body;
    const gone: Partial<CarDamage> = {
      wheels: [false, true, false, false],
      doors: [true, false],
    };
    const loose = wear(gone);
    expect(loose.map(({ kind }) => kind)).toEqual(["wheel", "door"]);
    expect(loose[0]).toMatchObject({
      x: expect.closeTo(-(halfWidth + 0.15), 9) as number,
      y: expect.closeTo(design.wheel, 9) as number,
      z: expect.closeTo(design.front, 9) as number,
      length: 2 * design.wheel,
    });
    const [hinge, latch] = design.doors;
    expect(loose[1]).toMatchObject({
      x: expect.closeTo(halfWidth + 0.15, 9) as number,
      z: expect.closeTo((hinge + latch) / 2, 9) as number,
      length: expect.closeTo(hinge - latch, 9) as number,
    });
    expect(new Set(of(PIECE.wheel + 1).map(String)).size).toBe(1);
    expect(new Set(of(PIECE.wheel).map(String)).size).toBeGreaterThan(100);
    expect(wear(gone)).toEqual([]);
  });

  it("the sheet where a door was is marked as a hole, on its side only (REQ-082)", () => {
    const { meshes, wreck, wear, wearAt } = car();
    const beside = (side: number) => wearAt(side * 0.88, 0.55, 0.35);
    expect([beside(1), beside(-1)]).toEqual([0, 0]);
    wear({ doors: [true, false] });
    expect([beside(1), beside(-1)]).toEqual([1, 0]);
    expect(wearAt(0.88, 0.55, -0.8)).toBe(0);
    // It stays one after the next hit, and folded sheet is never taken for a hole.
    const { x, z } = wreck.body;
    for (let i = 0; i < 4; i++)
      meshes.dent(1, { x: x - 0.89, y: 0.55, z: z + 0.35, dent: [1, 0, 0], speed: 25 });
    expect(beside(1)).toBe(1);
    expect(beside(-1)).toBeCloseTo(0.9, 2);
  });

  it("a hit from 40 km/h knocks off the lid at that end, once, and the car shows none there (REQ-082)", () => {
    const { meshes, wreck, wearAt, wearOf } = car();
    const { x, z } = wreck.body;
    const front = { x: x + 0.3, y: 0.7, z: z + 2.2, dent: [0, 0, -1], speed: 40 / 3.6 } as const;
    const lids = () => [wearAt(0, 0.9, 1.6), wearAt(0, 0.95, -2)];
    meshes.dent(1, front);
    expect(meshes.unlid(1, { ...front, speed: 39 / 3.6 })).toEqual([]);
    expect(Math.max(...lids())).toBeLessThan(1);
    expect(meshes.unlid(1, front)).toEqual([
      {
        ...{ kind: "lid", x: x + 0.3, y: 0.7, z: z + 2.2, heading: 0 },
        length: expect.closeTo(2 * 0.78 * wreck.body.halfWidth, 9) as number,
      },
    ]);
    meshes.refresh();
    expect(lids()).toEqual([1, 0]);
    // The wings and the doors stay as they are.
    for (const side of [1, -1]) {
      expect(wearAt(side * 0.88, 0.55, 1.3)).toBeLessThan(1);
      expect(wearAt(side * 0.88, 0.55, 0.35)).toBeLessThan(1);
    }
    expect(meshes.unlid(1, front)).toEqual([]);
    // The boot is another lid, and the number plate on it goes with it.
    const { finishes, pieces: piecesOf } = carForm(1, 0);
    const plates = () =>
      Array.from(finishes, (finish, i) => [finish, piecesOf[i], i] as const)
        .filter(([finish, piece]) => finish === FINISH.plate && piece === PIECE.body)
        .map(([, , i]) => wearOf(i));
    expect(plates().every((value) => value === 0)).toBe(true);
    expect(meshes.unlid(1, { ...front, z: z - 2.2 })).toHaveLength(1);
    meshes.refresh();
    expect(lids()).toEqual([1, 1]);
    expect(plates().length).toBeGreaterThan(0);
    expect(plates().every((value) => value === 1)).toBe(true);
    expect(meshes.unlid(9, front)).toEqual([]);
  });

  it("a torn door leaves the bonnet beside it as it is (REQ-082)", () => {
    const { wear, wearOf } = car();
    wear({ doors: [true, true] });
    const { pieces, positions, finishes } = carForm(1, 0);
    const bonnet = Array.from(pieces).flatMap((piece, i) => {
      const [x, , z] = positions.subarray(3 * i) as unknown as [number, number, number];
      const inside = z > design.cowl - 0.1 && Math.abs(x) < 0.475 * (CAR_SHAPES[1]?.width ?? 0);
      return piece === PIECE.body && finishes[i] === FINISH.paint && inside ? [wearOf(i)] : [];
    });
    expect(bonnet.length).toBeGreaterThan(50);
    expect(Math.max(...bonnet)).toBeLessThan(1);
  });

  it("a hard hit shortens the car by its energy, more with the next one (REQ-082)", () => {
    const { of, meshes, wreck } = car();
    const nose = () => span(of(PIECE.bumper), 2)[1];
    const before = nose();
    const hit = { x: wreck.body.x, y: 0.55, z: 2.25, dent: [0, 0, -1], speed: 12 } as const;
    meshes.dent(1, hit);
    const once = before - nose();
    expect(once).toBeGreaterThan(0.3);
    meshes.dent(1, hit);
    expect(before - nose()).toBeGreaterThan(once + 0.08);
  });

  it("a car without a mesh has nothing to lose", () => {
    expect(car().meshes.wear(9, { ...newDamage(), bumpers: ["lost", "lost"] })).toEqual([]);
  });

  it("the wheels and the repair of a car without a mesh change no other car", () => {
    const { pileup } = thrown(0);
    const parent = new Group();
    const meshes = drawnWrecks(parent, new Mesh());
    meshes.sync(pileup.wrecks);
    meshes.dent(1, { x: 0, y: 0.6, z: 2, speed: 20, dent: [0, 0, -1] });
    const { geometry } = parent.children[0] as Mesh;
    const drawn = () =>
      ["position", "instancePose"].map((name) => {
        const attribute = geometry.getAttribute(name);
        return Array.from({ length: attribute.count }, (_, i) => [
          ...[attribute.getX(i), attribute.getY(i), attribute.getZ(i)],
        ]);
      });
    const before = drawn();
    meshes.pose(9, { steer: 0.4 });
    meshes.mend(9, 1);
    meshes.refresh();
    expect(drawn()).toEqual(before);
    meshes.pose(1, { steer: 0.4 });
    meshes.mend(1, 1);
    meshes.refresh();
    const [shape, pose] = drawn();
    expect(shape).not.toEqual(before[0]);
    expect(pose?.[0]?.[1]).toBeCloseTo(0.4, 6);
  });

  it("shows what the tank presses about 15 times a second, one car for each picture, and the last change too (REQ-082)", () => {
    const parent = new Group();
    const wrecks = [thrown(0).wreck, { ...thrown(0, 9).wreck, id: 2 }];
    const meshes = createWrecks(parent, new Mesh());
    meshes.sync(wrecks);
    const drawnCars = () => parent.children.filter((child): child is Mesh => child instanceof Mesh);
    const count = () =>
      drawnCars().map(
        ({ geometry }) => (geometry.getAttribute("position") as BufferAttribute).version,
      );
    const start = count();
    const made = () => count().map((version, i) => version - (start[i] ?? 0));
    for (const wreck of wrecks) wreck.press = flatPress(wreck.variant);
    // Many steps can run before a picture: none of them makes a mesh.
    for (let step = 0; step < 30; step++) meshes.sync(wrecks);
    expect(made()).toEqual([0, 0]);
    // At 60 pictures a second there is one step for each picture, and every fourth one makes a mesh.
    const play = (pictures: number, steps: number) => {
      const seen = [];
      for (let picture = 0; picture < pictures; picture++) {
        for (let step = 0; step < steps; step++) meshes.sync(wrecks);
        meshes.refresh();
        seen.push(made().join(" "));
      }
      return seen;
    };
    expect(play(6, 1)).toEqual(["1 0", "1 0", "1 0", "1 0", "1 1", "1 1"]);
    const press = () => {
      for (const { press } of wrecks) if (press) press.version += 1;
    };
    // The tank has left them: the last change comes without a step.
    press();
    expect(play(14, 0)).toEqual([
      ...["1 1", "1 1", "1 1", "1 1", "1 1", "2 1", "2 1", "2 1"],
      ...["2 1", "2 1", "2 1", "2 1", "2 1", "2 2"],
    ]);
    // With few pictures a second each one shows a change.
    press();
    expect(play(3, 10)).toEqual(["3 2", "3 3", "3 3"]);
    // A car that gets its mesh after it was pressed is flat at once.
    meshes.sync([]);
    meshes.sync(wrecks);
    const [mesh] = drawnCars();
    if (!mesh) throw new Error("no mesh");
    expect(shift(mesh, 1).largest).toBeGreaterThan(0.5);
  });

  it("a pressed car goes flat in time while another car is hit again and again (REQ-082)", () => {
    const parent = new Group();
    const wrecks = [thrown(0).wreck, { ...thrown(0, 9).wreck, id: 2 }];
    const meshes = createWrecks(parent, new Mesh());
    meshes.sync(wrecks);
    const [pressed, hit] = wrecks as [Wreck, Wreck];
    const press = flatPress(pressed.variant);
    pressed.press = press;
    const made = () =>
      parent.children
        .filter((child): child is Mesh => child instanceof Mesh)
        .map(({ geometry }) => (geometry.getAttribute("position") as BufferAttribute).version);
    const start = made();
    let most = 0;
    for (let picture = 0; picture < 200; picture++) {
      const before = made();
      press.version += 1;
      if (picture % 3 === 0)
        meshes.dent(2, { x: hit.body.x, y: 0.55, z: 2.25, dent: [0, 0, -1], speed: 6 });
      meshes.sync(wrecks);
      meshes.refresh();
      const now = made();
      most = Math.max(
        most,
        now.reduce((sum, version, i) => sum + version - (before[i] ?? 0), 0),
      );
    }
    const [flat = 0, dented = 0] = made().map((version, i) => version - (start[i] ?? 0));
    // 15 times a second at 60 pictures, as without the other car; each hit shows too.
    expect(flat).toBeGreaterThanOrEqual(40);
    expect(flat).toBeLessThanOrEqual(50);
    expect(dented).toBeGreaterThanOrEqual(60);
    expect(most).toBe(1);
  });

  it("a pile-up makes one mesh for each picture, however many cars are hit in a step (REQ-082)", () => {
    const parent = new Group();
    const wrecks = [0, 1, 2, 3, 4].map((i) => ({ ...thrown(0, 9 * i).wreck, id: i }));
    const meshes = createWrecks(parent, new Mesh());
    meshes.sync(wrecks);
    const cars = parent.children.filter((child): child is Mesh => child instanceof Mesh);
    const made = () =>
      cars.map(({ geometry }) => (geometry.getAttribute("position") as BufferAttribute).version);
    const start = made();
    const since = () => made().map((version, i) => version - (start[i] as number));
    // Each car gets two hits and loses a bumper in the same step.
    for (const { id, body } of wrecks) {
      const hit = { x: body.x, y: 0.55, z: 2.25, dent: [0, 0, -1], speed: 14 } as const;
      meshes.dent(id, hit);
      meshes.dent(id, hit);
      meshes.wear(id, { ...newDamage(), bumpers: ["lost", "on"] });
    }
    expect(since()).toEqual([0, 0, 0, 0, 0]);
    const seen = [];
    for (let picture = 0; picture < 6; picture++) {
      meshes.refresh();
      seen.push(since().join(" "));
    }
    // They take turns, all are shown within five pictures, and then nothing is made any more.
    expect(seen).toEqual([
      ...["1 0 0 0 0", "1 1 0 0 0", "1 1 1 0 0", "1 1 1 1 0"],
      ...["1 1 1 1 1", "1 1 1 1 1"],
    ]);
    for (const car of cars) expect(shift(car, 1).largest).toBeGreaterThan(0.3);
  });

  it("the hazard lights stay off while somebody drives the car", () => {
    const parent = new Group();
    const { pileup } = thrown(0);
    const own = drawnWrecks(parent, new Mesh());
    own.sync(pileup.wrecks);
    own.update(0.01, () => false);
    const mesh = parent.children[0] as Mesh;
    expect(lampsOf(mesh)).toEqual([0, 0, 0, 0]);
    own.update(0.01, (id) => id === 1);
    expect(lampsOf(mesh)).toEqual([0, 1, 1, 0]);
  });
});
