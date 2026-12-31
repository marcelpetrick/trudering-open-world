// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: the NPC states and reaction events as the simulation (and the test hook) report them.
import { describe, expect, it } from "vitest";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { SHOUT_LINES, SHOUT_SECONDS, shoutLine } from "../../../src/npc/shout";
import { createNpcSimulation, type NpcEvent } from "../../../src/npc/simulation";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { alone, type ViewOfOne } from "./alone";
import { graphOf, lane, straight, town } from "./fixtures";

const graph = town();
/** A handful of people is enough here and keeps the tests fast. */
const FEW = { ...PEDESTRIAN_RING, target: 16 };
const DT = 1 / 30;
/** Longer than the look, so the person walks again. */
const LOOK_PAUSE = 3.5;
const view = (x = 0, z = 0, change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x, z, ...change });

/** A simulation with its ring filled around the origin, and its first car. */
function started(onHonk?: (event: NpcEvent) => void) {
  const npc = createNpcSimulation(graph, {
    seed: 4,
    pedestrianRing: FEW,
    ...(onHonk ? { onHonk } : {}),
  });
  npc.step(DT, alone(view()));
  const [first] = npc.cars;
  if (!first) throw new Error("no car");
  return { npc, first };
}

function approachingBlanket(z = -130) {
  const npc = createNpcSimulation(straight(), {
    carRing: { min: 20, max: 150, despawn: 200, target: 1 },
    pedestrianRing: { min: 20, max: 100, despawn: 200, target: 0 },
  });
  const picnic = { x: 0, z, yaw: Math.PI, halfSize: 0.8 };
  npc.step(DT, alone(view(picnic.x, picnic.z)));
  const [car] = npc.cars;
  if (!car) throw new Error("no approaching car");
  const contact = -picnic.z - picnic.halfSize - halfLength(car);
  return { npc, car, picnic, contact };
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
      type: car.variant,
      state: car.state,
      x: pose.x,
      z: pose.z,
      heading: pose.heading,
      speed: car.speed,
      room: (graph.lanes[car.lane]?.length ?? 0) - car.s,
      flash: 0,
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
      npc.step(DT, alone(view(parked.x, parked.z, { car: parked })));
      seen.add(npc.states().cars.find((car) => car.id === first.id)?.state ?? "gone");
    }
    expect([...seen]).toEqual(expect.arrayContaining(["wait", "honk", "pass"]));
    const kinds = npc.events.filter((event) => event.id === first.id).map(({ kind }) => kind);
    expect(kinds).toEqual(["honk", "pass"]);
    expect(honks.map(({ id }) => id)).toContain(first.id);
    const honk = npc.events.find((event) => event.kind === "honk");
    expect(honk?.time).toBeGreaterThan(2);
  });

  it.each([false, true])(
    "brakes and honks for the picnic with the other lane blocked: %s",
    (busy) => {
      const street = graphOf([
        lane(
          [
            [1.5, 0],
            [1.5, -400],
          ],
          30,
          [],
          { to: 0 },
        ),
        lane(
          [
            [-1.5, -400],
            [-1.5, 0],
          ],
          30,
          [],
          { to: 1 },
        ),
      ]);
      const npc = createNpcSimulation(street, {
        seed: 4,
        carRing: { min: 20, max: 150, despawn: 200, target: busy ? 2 : 1 },
        pedestrianRing: { min: 20, max: 100, despawn: 200, target: 0 },
      });
      const picnic = { x: 1.5, z: -130, yaw: Math.PI / 4, halfSize: 0.8 };
      const given = view(picnic.x, picnic.z, { picnic, walker: { x: 1.5, z: -129.4 } });
      npc.step(DT, alone(given));
      const [waiting, oncoming] = npc.cars;
      if (!waiting) throw new Error("no approaching car");
      Object.assign(waiting, { lane: 0, s: 100, speed: 8, route: [] });
      if (busy) {
        if (!oncoming) throw new Error("no oncoming car");
        Object.assign(oncoming, { lane: 1, s: 258, speed: 0, stalled: Infinity, route: [] });
      }

      let closestBeforePass = Infinity;
      // Where both lanes are closed, it turns round after a while (REQ-028): look before that.
      for (let i = 0; i < 15 / DT && !(busy && waiting.blocked > 2.9); i++) {
        npc.step(DT, alone(given));
        if (npc.events.some(({ kind }) => kind === "pass")) break;
        closestBeforePass = Math.min(
          closestBeforePass,
          -picnic.z - picnic.halfSize * Math.SQRT2 - waiting.s - halfLength(waiting),
        );
      }
      expect(npc.events.filter(({ id }) => id === waiting.id).map(({ kind }) => kind)).toEqual(
        busy ? ["honk"] : ["honk", "pass"],
      );
      expect(closestBeforePass).toBeGreaterThanOrEqual(1.9);
      expect(closestBeforePass).toBeLessThan(3);
      expect(waiting.state).toBe(busy ? "honk" : "pass");
      if (oncoming) npc.removeCar(oncoming.id);
      npc.step(12, alone(given));
      expect(waiting.s - halfLength(waiting)).toBeGreaterThan(131.2);
      expect([waiting.state, waiting.shift]).toEqual(["drive", 0]);
    },
  );

  it.each([1, 0.1])("stops a fast car %s m from a newly unfolded blanket", (gap) => {
    const { npc, car, picnic, contact } = approachingBlanket();
    Object.assign(car, { s: contact - gap, speed: 50 / 3.6 });

    npc.step(1, alone(view(picnic.x, picnic.z, { picnic })));
    expect(car.s).toBeCloseTo(contact, 8);
    expect([car.speed, car.state]).toEqual([0, "wait"]);
    npc.step(2, alone(view(picnic.x, picnic.z, { picnic })));
    expect(npc.events.map(({ kind }) => kind)).toEqual(["honk"]);
    expect(car.s).toBeCloseTo(contact, 8);
    npc.step(1, alone(view(picnic.x, picnic.z)));
    expect(car.s).toBeGreaterThan(contact);
    expect(car.speed).toBeGreaterThan(0);
  });

  it("lets a car already above the blanket at activation clear it", () => {
    const { npc, car, picnic, contact } = approachingBlanket();
    Object.assign(car, { s: contact + 0.1, speed: 50 / 3.6 });
    npc.step(1, alone(view(picnic.x, picnic.z, { picnic })));
    expect(car.s - halfLength(car)).toBeGreaterThan(-picnic.z + picnic.halfSize);
    expect(car.speed).toBeCloseTo(50 / 3.6, 8);
    expect(car.state).toBe("drive");
  });

  it("keeps a picnic beyond the end of the lane out of the traffic path", () => {
    const { npc, car, picnic } = approachingBlanket(-435);
    Object.assign(car, { s: 365, speed: 8 });
    npc.step(30, alone(view(picnic.x, picnic.z, { picnic })));
    expect(npc.cars).not.toContain(car);
    expect(car.s).toBeGreaterThan(400);
    expect(npc.events).toEqual([]);
  });

  it("drives to the lane end when the blanket begins just behind it", () => {
    const { npc, car, picnic } = approachingBlanket(-401.3);
    Object.assign(car, { s: 365, speed: 8 });
    npc.step(30, alone(view(picnic.x, picnic.z, { picnic })));
    expect(npc.cars).not.toContain(car);
    expect(npc.events).toEqual([]);
  });

  it("stops for a blanket overlapping the lane end even with its centre beyond it", () => {
    const { npc, car, picnic, contact } = approachingBlanket(-400.5);
    Object.assign(car, { s: 365, speed: 8 });
    npc.step(30, alone(view(picnic.x, picnic.z, { picnic })));
    expect(npc.cars).toContain(car);
    expect(car.s).toBeCloseTo(contact - 2, 1);
    expect([car.speed, car.state]).toEqual([0, "wait"]);
    // A normal driver: a tap, 7 s later a longer honk, and 7 s later a long one (REQ-078).
    expect(npc.events.map(({ kind, pattern }) => [kind, pattern])).toEqual([
      ["honk", "tap"],
      ["honk", "normal"],
      ["honk", "long"],
    ]);
  });

  it("people stop to look at the blanket once and then walk on during the picnic", () => {
    const { npc } = started();
    const [person] = npc.pedestrians;
    if (!person) throw new Error("no people");
    const here = pedestrianPose(graph.walk, person);
    const current = () => npc.states().pedestrians.find(({ id }) => id === person.id);
    const far = { ...here, x: here.x + 6.1, yaw: 0, halfSize: 0.8 };
    npc.step(DT, alone({ ...here, picnic: far }));
    expect(current()?.state).toBe("walk");
    const picnic = { ...far, x: here.x + 5.9 };
    npc.step(DT, alone({ ...here, picnic }));
    expect(current()?.state).toBe("look");
    expect(current()?.heading).toBeCloseTo(Math.PI / 2, 1);
    npc.step(LOOK_PAUSE, alone({ ...here, picnic }));
    expect(current()?.state).toBe("walk");
    expect(npc.events.filter(({ kind, id }) => kind === "look" && id === person.id)).toHaveLength(
      1,
    );
    npc.step(DT, alone(here));
    const nearby = pedestrianPose(graph.walk, person);
    npc.step(DT, alone({ ...nearby, picnic: { ...picnic, ...nearby } }));
    expect(current()?.state).toBe("look");
  });

  it("people look at a crash nearby, jump away from a fast car and greet the walker", () => {
    const { npc } = started();
    const [one, two] = npc.pedestrians;
    if (!one || !two) throw new Error("no people");
    const here = pedestrianPose(graph.walk, one);
    npc.alarm(here.x + 10, here.z);
    npc.step(DT, alone(view()));
    expect(npc.states().pedestrians.find(({ id }) => id === one.id)?.state).toBe("look");
    // A crash is reported once only.
    npc.step(LOOK_PAUSE, alone(view()));
    expect(npc.events.filter(({ kind, id }) => kind === "look" && id === one.id)).toHaveLength(1);

    const there = pedestrianPose(graph.walk, two);
    const car = { x: there.x, z: there.z - 6, heading: 0, speed: 30 / 3.6 };
    npc.step(DT, alone(view(car.x, car.z, { car })));
    expect(npc.states().pedestrians.find(({ id }) => id === two.id)?.state).toBe("flee");

    const third = npc.pedestrians.find(({ id }) => id !== one.id && id !== two.id);
    if (!third) throw new Error("no third person");
    const spot = pedestrianPose(graph.walk, third);
    npc.step(DT, alone(view(spot.x, spot.z, { walker: { x: spot.x + 1.5, z: spot.z } })));
    expect(npc.states().pedestrians.find(({ id }) => id === third.id)?.state).toBe("greet");
    const kinds = npc.events.map(({ kind }) => kind);
    expect(kinds).toEqual(expect.arrayContaining(["look", "flee", "greet"]));
  });

  it("a person who jumps aside shouts: a line in the states and onShout (REQ-031)", () => {
    const shouts: NpcEvent[] = [];
    const npc = createNpcSimulation(graph, {
      seed: 4,
      pedestrianRing: FEW,
      onShout: (event) => shouts.push(event),
    });
    npc.step(DT, alone(view()));
    const [person] = npc.pedestrians;
    if (!person) throw new Error("no people");
    const shown = () => npc.states().pedestrians.find(({ id }) => id === person.id);
    expect(shown()?.shout).toBeNull();
    const there = pedestrianPose(graph.walk, person);
    const car = { x: there.x, z: there.z - 6, heading: 0, speed: 30 / 3.6 };
    npc.step(DT, alone(view(car.x, car.z, { car })));
    expect(shown()?.state).toBe("flee");
    expect(shown()?.shout).toBe(SHOUT_LINES[shoutLine(person.id, 1)]);
    expect(shouts).toHaveLength(1);
    expect(shouts[0]).toMatchObject({ kind: "flee", id: person.id });
    expect(shouts[0]?.x).toBeCloseTo(there.x, 0);
    expect(npc.events.filter(({ kind }) => kind === "flee")).toEqual(shouts);
    // Without a car the bubble goes after SHOUT_SECONDS.
    npc.step(SHOUT_SECONDS + 0.1, alone(view()));
    expect(shown()?.shout).toBeNull();
    // Without onShout a jump still works.
    const quiet = createNpcSimulation(graph, { seed: 4, pedestrianRing: FEW });
    quiet.step(DT, alone(view()));
    quiet.step(DT, alone(view(car.x, car.z, { car })));
    expect(quiet.states().pedestrians[0]?.state).toBe("flee");
  });

  it("keeps only the latest events", () => {
    const { npc } = started();
    for (let i = 0; i < 100; i++) {
      const person = npc.pedestrians[i % npc.pedestrians.length];
      if (!person) throw new Error("no people");
      const pose = pedestrianPose(graph.walk, person);
      npc.alarm(pose.x, pose.z);
      npc.step(4, alone(view()));
    }
    expect(npc.events.length).toBeLessThanOrEqual(64);
    expect(npc.events.length).toBeGreaterThan(30);
  });
});
