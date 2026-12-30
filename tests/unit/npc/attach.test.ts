// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: the late part of the street hangs on the layer of the people: it gets each step before the
// picture and what the player breaks. Drivers who are out are not in their car, too.
import { PerspectiveCamera, type InstancedMesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { createNpcLayer, type LayerLife, type NpcLayerOptions } from "../../../src/npc";
import { legSwing } from "../../../src/npc/pedestrians";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { ONE, alone, picture } from "./alone";
import { hitAt, straight, town } from "./fixtures";

const DT = 1 / 60;
function eye(x = 0, z = 200, y = 30) {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

describe("REQ-088 the street life on the layer", () => {
  it("gets each step after the simulation and before the picture, until it is taken off", () => {
    const layer = createNpcLayer(town(), { heightAt: () => 0, seed: 4 });
    const people = layer.object3d.children.find(({ name }) => name === "NPC people");
    const seen: unknown[] = [];
    const life = {
      step: vi.fn<LayerLife["step"]>(({ seconds, view, canSee, eyes }) => {
        seen.push(layer.simulation.time, (people as InstancedMesh).count);
        expect([seconds, view, eyes.map(({ z }) => z)]).toEqual([
          ...[DT, alone({ x: 1, z: 2 }), [200]],
        ]);
        expect([canSee(0, 0), canSee(0, 300)]).toEqual([true, false]);
      }),
      show: vi.fn<LayerLife["show"]>(({ eye: from, frustum, share, clear }) => {
        seen.push((people as InstancedMesh).count);
        expect([from.z, share, clear]).toEqual([200, 1, 0]);
        expect(frustum.planes).toHaveLength(6);
      }),
      harm: vi.fn<LayerLife["harm"]>(),
    };
    layer.harm({ who: ONE, kind: "hedge", x: 1, z: 2, by: "vehicle" });
    layer.attach(life);
    picture(layer, DT, { x: 1, z: 2 }, eye());
    expect(seen).toEqual([layer.simulation.time, 0, 0]);
    expect((people as InstancedMesh).count).toBeGreaterThan(0);
    layer.harm({ who: ONE, kind: "sign", x: 3, z: 4, by: "vehicle" });
    expect(life.harm.mock.calls).toEqual([[{ who: ONE, kind: "sign", x: 3, z: 4, by: "vehicle" }]]);
    layer.attach(undefined);
    picture(layer, DT, { x: 1, z: 2 }, eye());
    layer.harm({ who: ONE, kind: "sign", x: 3, z: 4, by: "vehicle" });
    expect([life.step.mock.calls.length, life.harm.mock.calls.length]).toEqual([1, 1]);
  });

  it("knows the fences of the dogs and how many people there can be", () => {
    const fenceBetween = () => false;
    const ring = { min: 60, max: 200, despawn: 300, target: 40 };
    const of = (options: Partial<NpcLayerOptions>) =>
      createNpcLayer(town(), { heightAt: () => 0, ...options });
    expect(of({}).fenceBetween).toBeUndefined();
    expect([of({}).most, of({ pedestrianRing: ring }).most]).toEqual([100, 40]);
    expect(of({ fenceBetween }).fenceBetween).toBe(fenceBetween);
  });

  it("draws the longer steps of somebody who jogs (REQ-087)", () => {
    const layer = createNpcLayer(town(), {
      heightAt: () => 0,
      pedestrianRing: { min: 0, max: 60, despawn: 300, target: 1 },
    });
    /** The camera looks at the person from 20 m away. */
    const step = () => {
      const { x, z } = layer.simulation.states().pedestrians[0] ?? { x: 0, z: 0 };
      const camera = eye(x, z + 20, 12);
      camera.lookAt(x, 0, z);
      camera.updateMatrixWorld();
      picture(layer, DT, { x: 0, z: 0 }, camera);
    };
    step();
    step();
    const [person] = layer.simulation.pedestrians;
    const mesh = layer.object3d.children.find(({ name }) => name === "NPC people") as InstancedMesh;
    if (!person) throw new Error("nobody");
    const swing = () => mesh.geometry.getAttribute("instanceWalk").getY(0);
    expect(swing()).toBeCloseTo(0.45, 6);
    person.dog = 1;
    for (let i = 0; i < 6000 && !person.jogging; i++) step();
    expect(person.jogging).toBe(true);
    expect(swing()).toBeCloseTo(legSwing(person), 6);
    expect(swing()).toBeCloseTo(0.7, 6);
  });

  it("shows no driver in a car that stands on its lane while its driver is outside", () => {
    const graph = straight(1500);
    const layer = createNpcLayer(graph, {
      heightAt: () => 0,
      // No car may be thrown: the hit one stays on its lane.
      maxWrecks: 0,
      carRing: { min: 20, max: 150, despawn: 3000, target: 1 },
      pedestrianRing: { min: 0, max: 1, despawn: 2, target: 0 },
    });
    const step = () => {
      const { x, z } = layer.simulation.states().cars[0] ?? { x: 0, z: 0 };
      const camera = eye(x + 15, z + 6, 12);
      camera.lookAt(x, 0, z);
      camera.updateMatrixWorld();
      picture(layer, DT, { x, z: z + 20 }, camera);
    };
    step();
    step();
    const [car] = layer.simulation.cars;
    if (!car) throw new Error("no car");
    const levels = [0, 1].map(
      (level) =>
        layer.object3d.children.find(({ name }) => name === `NPC cars ${level}`) as InstancedMesh,
    );
    const drivers = () =>
      levels
        .filter(({ count }) => count > 0)
        .map(({ geometry }) => geometry.getAttribute("instanceLamps").getW(0));
    expect(drivers()).toEqual([1]);
    const { x, z } = carPose(graph, car);
    layer.simulation.throwCar(car, 0, hitAt([x, z + halfLength(car)], [0, 1], 20), true, ONE);
    for (let i = 0; i < 600 && layer.simulation.aftermath.drivers.length === 0; i++) step();
    expect(layer.simulation.aftermath.drivers).toHaveLength(1);
    expect(layer.simulation.cars).toHaveLength(1);
    step();
    expect(drivers()).toEqual([0]);
  });
});
