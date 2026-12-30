// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: the guests of the bus among the people: they are drawn like them, nobody walks or drives
// through them, and who has got off goes on as one of the crowd, on the same spot.
import { Color, PerspectiveCamera, type InstancedMesh } from "three";
import { describe, expect, it } from "vitest";
import { createNpcLayer } from "../../../src/npc";
import { coloursOf } from "../../../src/npc/palette";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { createNpcSimulation, MORE_ADOPTED, type Guest } from "../../../src/npc/simulation";
import { alone, picture } from "./alone";
import { straight, town, walkGraph } from "./fixtures";

const DT = 1 / 60;
const NOBODY = { min: 60, max: 180, despawn: 200, target: 0 };
const guest = (change: Partial<Guest> = {}): Guest => ({
  ...{ id: 7000, x: 10, z: 0.6, heading: 1.2, pace: 0, phase: 2, look: 123456, arm: 0 },
  ...change,
});

describe("somebody who got off the bus (REQ-090)", () => {
  const graph = walkGraph();
  const started = (target = 0) => {
    const npc = createNpcSimulation(graph, { pedestrianRing: { ...NOBODY, target } });
    return npc;
  };

  it("goes on as one of the crowd: the same number, clothes, spot and step", () => {
    const npc = started();
    npc.step(DT, alone({ x: 0, z: 0, guests: [guest()] }));
    expect(npc.everybody()).toEqual([{ x: 10, z: 0.6 }]);
    expect(npc.adopt(guest(), 0, 10, true)).toBe(true);
    const [person] = npc.pedestrians;
    if (!person) throw new Error("nobody");
    expect(person).toMatchObject({ id: 7000, look: 123456, phase: 2, heading: 1.2, dog: 0 });
    const at = pedestrianPose(graph.walk, person);
    expect([at.x, at.z]).toEqual([expect.closeTo(10, 9), expect.closeTo(0.6, 9)]);
    // Nobody is there twice, also before the next step.
    expect(npc.everybody()).toHaveLength(1);
  });

  it.each([
    [true, 1],
    [false, -1],
  ])("walks on without a jump (forward: %s)", (forward, way) => {
    const npc = started();
    npc.adopt(guest(), 0, 10, forward);
    const [person] = npc.pedestrians;
    if (!person) throw new Error("nobody");
    let before = pedestrianPose(graph.walk, person);
    const start = before.x;
    for (let i = 0; i < 120; i++) {
      npc.step(DT, alone({ x: 0, z: 0 }));
      const now = pedestrianPose(graph.walk, person);
      expect(Math.hypot(now.x - before.x, now.z - before.z)).toBeLessThan(0.05);
      before = now;
    }
    expect((before.x - start) * way).toBeGreaterThan(2);
    expect((before.x - start) * way).toBeLessThan(3.4);
  });

  it("keeps the paint on their clothes (REQ-096)", () => {
    const npc = started();
    npc.step(DT, alone({ x: 0, z: 0, guests: [guest()] }));
    npc.splash(10, 0, 2, "paint", 0xff0000);
    const mark = npc.splashOf("guest", 7000);
    expect(mark).toMatchObject({ load: "paint" });
    npc.adopt(guest(), 0, 10, true);
    expect(npc.pedestrians[0]?.splash).toBe(mark);
    expect(npc.splashOf("guest", 7000)).toBeUndefined();
  });

  it("has to wait while the crowd is too large", () => {
    const npc = started();
    const adopted = Array.from({ length: MORE_ADOPTED + 1 }, (_, i) =>
      npc.adopt(guest({ id: 7000 + i }), 0, i, true),
    );
    expect(adopted).toEqual([...Array<boolean>(MORE_ADOPTED).fill(true), false]);
    expect(npc.pedestrians).toHaveLength(MORE_ADOPTED);
  });

  it("has more room when the computer has time for more people (REQ-091)", () => {
    const npc = started();
    npc.want({ people: 5, cars: 0 }, true);
    const adopted = Array.from({ length: MORE_ADOPTED + 6 }, (_, i) =>
      npc.adopt(guest({ id: 7000 + i }), 0, i, true),
    );
    expect(adopted.indexOf(false)).toBe(MORE_ADOPTED + 5);
  });
});

describe("the others and the guests (REQ-090)", () => {
  it("nobody of the crowd walks through a guest", () => {
    const graph = walkGraph();
    const run = (guests: readonly Guest[]) => {
      const npc = createNpcSimulation(graph, { pedestrianRing: NOBODY });
      npc.adopt(guest({ id: 1, x: 5, z: 0.4 }), 0, 5, true);
      let least = Infinity;
      for (let i = 0; i < 600; i++) {
        npc.step(DT, alone({ x: 0, z: 0, guests }));
        const [person] = npc.pedestrians;
        if (!person) throw new Error("nobody");
        const at = pedestrianPose(graph.walk, person);
        least = Math.min(least, Math.hypot(at.x - 12, at.z - 0.45));
      }
      return least;
    };
    expect(run([])).toBeLessThan(0.3);
    expect(run([guest({ x: 12, z: 0.45 })])).toBeGreaterThan(0.45);
  });

  it("a car stops for a guest on its lane, and passes those beside it", () => {
    const run = (x: number) => {
      const npc = createNpcSimulation(straight(900), {
        carRing: { min: 20, max: 60, despawn: 3000, target: 1 },
        pedestrianRing: NOBODY,
      });
      const guests = [guest({ x, z: -300, heading: Math.PI / 2 })];
      npc.step(DT, alone({ x: 0, z: -40, guests }));
      const [car] = npc.states().cars;
      if (!car) throw new Error("no car");
      for (let i = 0; i < 40 * 60; i++) npc.step(DT, alone({ x: 0, z: -40, guests }));
      return npc.states().cars[0]?.z ?? -Infinity;
    };
    expect(run(0)).toBeGreaterThan(-300);
    expect(run(1.8)).toBeLessThan(-320);
  });
});

describe("how the guests are drawn (REQ-090)", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(0, 30, 40);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  it("as people, where and how they stand and walk, in the clothes of their look", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 3, pedestrianRing: NOBODY });
    let guests = [guest({ x: 1, z: 2, arm: 0.7 }), guest({ id: 7001, x: 4, z: 5, pace: 1.5 })];
    layer.host(() => guests);
    picture(layer, DT, { x: 0, z: 0 }, camera);
    const mesh = layer.object3d.children.find(({ name }) => name === "NPC people") as InstancedMesh;
    expect(mesh.count).toBe(2);
    const place = (slot: number) =>
      [12, 13, 14].map((i) => mesh.instanceMatrix.array[slot * 16 + i]);
    expect([place(0), place(1)]).toEqual([
      [1, 3, 2],
      [4, 3, 5],
    ]);
    const walk = mesh.geometry.getAttribute("instanceWalk");
    expect([walk.getX(0), walk.getY(0), walk.getZ(0)]).toEqual([2, 0, expect.closeTo(0.7, 6)]);
    expect([walk.getY(1), walk.getZ(1)]).toEqual([expect.closeTo(0.45, 6), 0]);
    const top = mesh.geometry.getAttribute("instanceTop");
    const wanted = new Color(coloursOf(123456).top);
    expect([top.getX(0), top.getY(0), top.getZ(0)]).toEqual([
      expect.closeTo(wanted.r, 5),
      expect.closeTo(wanted.g, 5),
      expect.closeTo(wanted.b, 5),
    ]);
    // They are none of the crowd, but everybody outside counts for water and the police.
    expect(layer.stats.pedestrians).toBe(0);
    expect(layer.simulation.everybody()).toHaveLength(2);

    // Water shows on them, too (REQ-096).
    layer.simulation.splash(1, 2, 1, "water", 0);
    picture(layer, DT, { x: 0, z: 0 }, camera);
    expect(mesh.geometry.getAttribute("instanceBlotch").getW(0)).toBe(1);
    expect(mesh.geometry.getAttribute("instanceBlotch").getW(1)).toBe(0);

    // In the bus they are not in the street.
    guests = [];
    picture(layer, DT, { x: 0, z: 0 }, camera);
    expect(mesh.count).toBe(0);
    layer.host(undefined);
    picture(layer, DT, { x: 0, z: 0 }, camera);
    expect(mesh.count).toBe(0);
  });
});
