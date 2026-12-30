// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, REQ-080: the people and the traffic in the game: a new layer after an error, and the late
// parts that attach to each one.
import { redHatchback } from "../../../src/car/spec";
import { Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { createParts, RESTARTS } from "../../../src/guard/parts";
import { peopleNow } from "../../../src/missions/people";
import { createNpcLayer } from "../../../src/npc";
import { createLayerPlace } from "../../../src/npc/layerPlace";
import { createPeopleScene, type People } from "../../../src/npc/scene";
import { ONE, alone } from "./alone";
import { town } from "./fixtures";

/** The people of a small town. `fail` ends the layer of now, as an error in the middle of a step. */
function crowd(graph: ReturnType<typeof town> | undefined = town()) {
  const scene = new Scene();
  const parts = createParts(() => undefined);
  const make = vi.fn((roads: ReturnType<typeof town>, seed: number) =>
    createNpcLayer(roads, { heightAt: () => 0, seed }),
  );
  const place = createLayerPlace<People>(scene, () => Promise.resolve());
  const people = createPeopleScene({ guard: parts, place, graph, make });
  const fail = () => {
    parts.breakNext("people");
    people.now?.landOn(-1, [0, 0], 0, redHatchback, ONE);
  };
  return { scene, parts, make, people, fail, graph };
}

describe("REQ-080 the layer of the people", () => {
  it("is there from the start, in the scene", () => {
    const { scene, people, make, graph } = crowd();
    expect(make.mock.calls).toEqual([[graph, 1]]);
    expect(scene.children).toEqual([people.now?.object3d]);
  });

  it("is a new one with other places after an error, and the old one leaves the scene", async () => {
    const { scene, people, make, fail, graph } = crowd();
    const before = people.now;
    fail();
    expect(make.mock.calls.at(-1)).toEqual([graph, 2]);
    expect(people.now).toBeDefined();
    expect(people.now?.object3d).not.toBe(before?.object3d);
    expect(scene.children).toEqual([]);
    await vi.waitFor(() => expect(scene.children).toEqual([people.now?.object3d]));
  });

  it("is gone after the last restart, and everybody who asks gets nobody", () => {
    const { scene, people, make, fail, parts } = crowd();
    for (let i = 0; i <= RESTARTS; i++) fail();
    expect(make).toHaveBeenCalledTimes(1 + RESTARTS);
    expect(people.now).toBeUndefined();
    expect(people.part.on).toBe(false);
    expect(scene.children).toEqual([]);
    expect([people.cars(), people.everybody(), people.walkers()]).toEqual([[], [], []]);
    expect(parts.caught).toMatchObject([{ part: "people", count: 1 + RESTARTS }]);
  });

  it("lets the car of the player pass and shows nothing more once its life is over", () => {
    const { people, fail } = crowd();
    const old = people.now as People;
    fail();
    const car = { x: 0, z: 0, heading: 0, speed: 3 };
    expect(old.collideCar(car, redHatchback, ONE)).toBe(car);
    expect(() => {
      old.rehearse()();
    }).not.toThrow();
  });

  it("is never made without the lanes of the streets", () => {
    const parts = createParts(() => undefined);
    const make = vi.fn(() => createNpcLayer(town(), { heightAt: () => 0 }));
    const place = createLayerPlace<People>(new Scene(), () => Promise.resolve());
    const people = createPeopleScene({ guard: parts, place, graph: undefined, make });
    const attach = vi.fn();
    people.onPeople(attach);
    expect(make).not.toHaveBeenCalled();
    expect(attach).not.toHaveBeenCalled();
    expect([people.now, people.cars(), people.walkers()]).toEqual([undefined, [], []]);
  });
});

describe("REQ-026 what the people say about themselves", () => {
  it("is what the simulation of now says", () => {
    const { people, graph } = crowd();
    const { simulation } = people.now as People;
    simulation.step(1 / 60, alone({ x: 0, z: 0, car: undefined, canSee: () => false }));
    expect(simulation.cars.length).toBeGreaterThan(0);
    expect(simulation.pedestrians.length).toBeGreaterThan(0);
    expect(people.cars()).toEqual(simulation.carBoxes());
    expect(people.everybody()).toEqual(simulation.everybody());
    expect(people.walkers()).toEqual(peopleNow(graph.walk, simulation.pedestrians));
    expect(people.of(({ simulation: { cars } }) => cars)).toBe(simulation.cars);
  });

  it("is nothing when the question fails, and the people start again", () => {
    const { people, make } = crowd();
    const broken = () => {
      throw new Error("broken");
    };
    expect(people.of(broken)).toEqual([]);
    expect(make).toHaveBeenCalledTimes(2);
  });
});

describe("REQ-080 a late part of the game that attaches to the people", () => {
  it("gets the layer that is there, at once, and each new one after a restart", () => {
    const { people, fail } = crowd();
    const seen: unknown[] = [];
    people.onPeople((layer) => seen.push(layer));
    expect(seen).toEqual([people.now]);
    const [first] = seen;
    fail();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(people.now);
    expect(seen[1]).not.toBe(first);
  });

  it("is called in the order of the parts, and no more once the people are gone", () => {
    const { people, fail } = crowd();
    const order: string[] = [];
    people.onPeople(() => order.push("animals"));
    people.onPeople(() => order.push("bus"));
    for (let i = 0; i <= RESTARTS; i++) fail();
    expect(order).toEqual(["animals", "bus", "animals", "bus", "animals", "bus"]);
    people.onPeople(() => order.push("late"));
    expect(order).toHaveLength(6);
  });

  it("protects its people again in the new layer (REQ-026)", () => {
    const { people, fail } = crowd();
    people.onPeople(({ protection }) => protection.protect((id) => id === 7));
    const shielded = () => [7, 8].map((id) => people.now?.protection.isProtected(id));
    expect(shielded()).toEqual([true, false]);
    fail();
    expect(shielded()).toEqual([true, false]);
  });
});
