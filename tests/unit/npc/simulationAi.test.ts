// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: the NPC states and reaction events as the simulation (and the test hook) report them.
import { describe, expect, it } from "vitest";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { SHOUT_LINES, SHOUT_SECONDS, shoutLine } from "../../../src/npc/shout";
import { createNpcSimulation, type NpcEvent, type NpcView } from "../../../src/npc/simulation";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { town } from "./fixtures";

const graph = town();
const DT = 1 / 30;
/** Longer than the look, so the person walks again. */
const LOOK_PAUSE = 3.5;
const view = (x = 0, z = 0, change: Partial<NpcView> = {}): NpcView => ({ x, z, ...change });

/** A simulation with its ring filled around the origin, and its first car. */
function started(onHonk?: (event: NpcEvent) => void) {
  const npc = createNpcSimulation(graph, { seed: 4, ...(onHonk ? { onHonk } : {}) });
  npc.step(DT, view());
  const [first] = npc.cars;
  if (!first) throw new Error("no car");
  return { npc, first };
}

describe("NPC reactions in the simulation (REQ-028)", () => {
  it("reports the state of every car and person", () => {
    const { npc } = started();
    const states = npc.states();
    expect(states.cars).toHaveLength(npc.cars.length);
    expect(states.pedestrians).toHaveLength(npc.pedestrians.length);
    const car = npc.cars[0];
    const shown = states.cars[0];
    if (!car || !shown) throw new Error("no car");
    const pose = carPose(graph, car);
    expect(shown).toEqual({
      id: car.id,
      state: car.state,
      x: pose.x,
      z: pose.z,
      heading: pose.heading,
      speed: car.speed,
      room: (graph.lanes[car.lane]?.length ?? 0) - car.s,
    });
    expect(states.pedestrians[0]?.state).toBe("walk");
    expect(npc.events).toEqual([]);
  });

  it("a car honks at and passes the player's parked car, with events and onHonk", () => {
    const honks: NpcEvent[] = [];
    const { npc, first } = started((event) => honks.push(event));
    // Park 25 m ahead of the first car, on its lane, facing the same way.
    const pose = carPose(graph, first);
    const at = 25 + halfLength(first);
    const parked = {
      x: pose.x + at * Math.sin(pose.heading),
      z: pose.z + at * Math.cos(pose.heading),
      heading: pose.heading,
      speed: 0,
    };
    const seen = new Set<string>();
    for (let i = 0; i < 30 / DT; i++) {
      npc.step(DT, view(parked.x, parked.z, { car: parked }));
      seen.add(npc.states().cars.find((car) => car.id === first.id)?.state ?? "gone");
    }
    expect([...seen]).toEqual(expect.arrayContaining(["wait", "honk", "pass"]));
    const kinds = npc.events.filter((event) => event.id === first.id).map(({ kind }) => kind);
    expect(kinds).toEqual(["honk", "pass"]);
    expect(honks.map(({ id }) => id)).toContain(first.id);
    const honk = npc.events.find((event) => event.kind === "honk");
    expect(honk?.time).toBeGreaterThan(2);
  });

  it("people look at a crash nearby, jump away from a fast car and greet the walker", () => {
    const { npc } = started();
    const [one, two] = npc.pedestrians;
    if (!one || !two) throw new Error("no people");
    const here = pedestrianPose(graph.walk, one);
    npc.alarm(here.x + 10, here.z);
    npc.step(DT, view());
    expect(npc.states().pedestrians.find(({ id }) => id === one.id)?.state).toBe("look");
    // A crash is reported once only.
    npc.step(LOOK_PAUSE, view());
    expect(npc.events.filter(({ kind, id }) => kind === "look" && id === one.id)).toHaveLength(1);

    const there = pedestrianPose(graph.walk, two);
    const car = { x: there.x, z: there.z - 6, heading: 0, speed: 30 / 3.6 };
    npc.step(DT, view(car.x, car.z, { car }));
    expect(npc.states().pedestrians.find(({ id }) => id === two.id)?.state).toBe("flee");

    const third = npc.pedestrians.find(({ id }) => id !== one.id && id !== two.id);
    if (!third) throw new Error("no third person");
    const spot = pedestrianPose(graph.walk, third);
    npc.step(DT, view(spot.x, spot.z, { walker: { x: spot.x + 1.5, z: spot.z } }));
    expect(npc.states().pedestrians.find(({ id }) => id === third.id)?.state).toBe("greet");
    const kinds = npc.events.map(({ kind }) => kind);
    expect(kinds).toEqual(expect.arrayContaining(["look", "flee", "greet"]));
  });

  it("a person who jumps aside shouts: a line in the states and onShout (REQ-031)", () => {
    const shouts: NpcEvent[] = [];
    const npc = createNpcSimulation(graph, { seed: 4, onShout: (event) => shouts.push(event) });
    npc.step(DT, view());
    const [person] = npc.pedestrians;
    if (!person) throw new Error("no people");
    const shown = () => npc.states().pedestrians.find(({ id }) => id === person.id);
    expect(shown()?.shout).toBeNull();
    const there = pedestrianPose(graph.walk, person);
    const car = { x: there.x, z: there.z - 6, heading: 0, speed: 30 / 3.6 };
    npc.step(DT, view(car.x, car.z, { car }));
    expect(shown()?.state).toBe("flee");
    expect(shown()?.shout).toBe(SHOUT_LINES[shoutLine(person.id, 1)]);
    expect(shouts).toHaveLength(1);
    expect(shouts[0]).toMatchObject({ kind: "flee", id: person.id });
    expect(shouts[0]?.x).toBeCloseTo(there.x, 0);
    expect(npc.events.filter(({ kind }) => kind === "flee")).toEqual(shouts);
    // Without a car the bubble goes after SHOUT_SECONDS.
    npc.step(SHOUT_SECONDS + 0.1, view());
    expect(shown()?.shout).toBeNull();
    // Without onShout a jump still works.
    const quiet = createNpcSimulation(graph, { seed: 4 });
    quiet.step(DT, view());
    quiet.step(DT, view(car.x, car.z, { car }));
    expect(quiet.states().pedestrians[0]?.state).toBe("flee");
  });

  it("keeps only the latest events", () => {
    const { npc } = started();
    for (let i = 0; i < 100; i++) {
      const person = npc.pedestrians[i % npc.pedestrians.length];
      if (!person) throw new Error("no people");
      const pose = pedestrianPose(graph.walk, person);
      npc.alarm(pose.x, pose.z);
      npc.step(4, view());
    }
    expect(npc.events.length).toBeLessThanOrEqual(64);
    expect(npc.events.length).toBeGreaterThan(30);
  });
});
