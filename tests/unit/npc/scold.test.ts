// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: a witness stops and scolds the player, a jump aside tells who caused it, no short shout
// comes twice in a row, and new people start where nothing stands (REQ-026).
import { describe, expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { circleOutOfBox, type Box } from "../../../src/cars/collision";
import {
  PERSONAL_SPACE,
  PERSON_RADIUS,
  SCOLD_SECONDS,
  armRaise,
  createPedestrian,
  legSwing,
  pedestrianMoving,
  pedestrianPose,
  pedestrianState,
  startScold,
  stepPedestrians,
  type Pedestrian,
  type PedestrianEvent,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { SHOUTS } from "../../../src/npc/shout";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { newSplash } from "../../../src/npc/splash";
import { alone, type ViewOfOne } from "./alone";
import { graphOf, straight, town } from "./fixtures";

const DT = 1 / 30;
/** One straight path from (0, 0) east to (100, 0). */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });
const world = (change: Partial<PedestrianWorld> = {}): PedestrianWorld => ({
  random: () => 0.9,
  insideFootprint: () => false,
  ...{ cars: [], pushers: [], boxes: [] },
  ...change,
});
/** Somebody at (50, 0) who walks east. */
const person = (change: Partial<Pedestrian> = {}): Pedestrian => ({
  ...createPedestrian(1, 0, 50, true, 1.3, 0, 7),
  ...change,
});
const run = (someone: Pedestrian, seconds: number, given = world(), watch = () => undefined) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepPedestrians(walk, [someone], DT, given);
    watch();
  }
};
const facing = ({ x, z }: { x: number; z: number }, to: { x: number; z: number }) =>
  Math.atan2(to.x - x, to.z - z);

describe("REQ-088 somebody who scolds the player", () => {
  it("stands, waves and turns with the player for 3.5 s, then walks on", () => {
    const someone = person({ looking: 1, greeting: 1 });
    const player = { x: 50, z: 10 };
    startScold(someone);
    expect(pedestrianState(walk, someone)).toBe("scold");
    expect([pedestrianMoving(someone), legSwing(someone)]).toEqual([false, 0]);
    run(someone, DT, world({ players: [player] }));
    expect(someone.heading).toBeCloseTo(0, 9);
    expect([someone.looking, someone.greeting]).toEqual([0, 0]);
    player.x = 60;
    let highest = 0;
    run(
      someone,
      1.5,
      world({ players: [player] }),
      () => void (highest = Math.max(highest, armRaise(someone))),
    );
    expect(someone.heading).toBeCloseTo(Math.PI / 4, 9);
    expect(highest).toBeGreaterThan(1.8);
    // Without a player they keep the direction.
    run(someone, SCOLD_SECONDS - 1.6 - DT);
    expect(someone.heading).toBeCloseTo(Math.PI / 4, 9);
    expect([pedestrianState(walk, someone), someone.t]).toEqual(["scold", 50]);
    run(someone, 0.2);
    expect([pedestrianState(walk, someone), armRaise(someone)]).toEqual(["walk", 0]);
    expect(someone.t).toBeGreaterThan(50);
  });

  it("raises and lowers the arm softly, also when they begin once more", () => {
    const someone = person();
    startScold(someone);
    const arm: number[] = [];
    const watch = () => void arm.push(armRaise(someone));
    run(someone, 2, world(), watch);
    startScold(someone);
    run(someone, SCOLD_SECONDS, world(), watch);
    expect(someone.scolding).toBe(0);
    expect(arm[0]).toBeLessThan(0.4);
    expect(Math.max(...arm)).toBeLessThan(2.6);
    arm.forEach((now, i) => {
      if (i > 0) expect(Math.abs(now - (arm[i - 1] as number))).toBeLessThan(0.5);
    });
  });

  it("begins once more from the height that the arm has", () => {
    const someone = person({ scolding: SCOLD_SECONDS });
    const raised = (scolding: number) => {
      someone.scolding = scolding;
      const before = armRaise(someone);
      startScold(someone);
      return [before, armRaise(someone), someone.scolding] as const;
    };
    // At its start nothing changes, in the middle the arm stays up, at the end it goes up again.
    expect(raised(SCOLD_SECONDS - 0.1)[2]).toBeCloseTo(SCOLD_SECONDS - 0.1, 9);
    expect(raised(1)[2]).toBeCloseTo(SCOLD_SECONDS - 0.4, 9);
    const [before, after, left] = raised(0.1);
    expect(left).toBeCloseTo(SCOLD_SECONDS - 0.1, 9);
    expect(Math.abs(after - before)).toBeLessThan(0.2);
  });

  it("jumps aside from a car and shakes off a splash first, and is over then", () => {
    const jumper = person();
    startScold(jumper);
    const playerCar = { x: 49, z: -7, heading: 0, speed: 7 };
    run(jumper, DT, world({ playerCars: [playerCar] }));
    expect([pedestrianState(walk, jumper), jumper.scolding]).toEqual(["flee", 0]);
    const wet = person({ splash: newSplash("water", 0, 50, 1) });
    startScold(wet);
    run(wet, DT);
    expect([pedestrianState(walk, wet), wet.scolding]).toEqual(["splashed", 0]);
  });
});

describe("REQ-088 who caused a jump", () => {
  it("is the player or something else", () => {
    const events: PedestrianEvent[] = [];
    const onEvent = (event: PedestrianEvent) => void events.push(event);
    const car = { x: 49, z: -7, heading: 0, speed: 7 };
    run(person(), DT, world({ playerCars: [car], threats: [car], onEvent }));
    run(person(), DT, world({ playerCars: [{ ...car, z: -70 }], threats: [car], onEvent }));
    expect(events).toEqual([
      { kind: "flee", id: 1, by: "player" },
      { kind: "flee", id: 1, by: "other" },
    ]);
  });
});

describe("REQ-088 the street in the simulation", () => {
  const FEW = { ...PEDESTRIAN_RING, target: 16 };
  const view = (change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x: 0, z: 0, ...change });

  it("lets the person with this number scold the player, wherever the player is", () => {
    const graph = town();
    const npc = createNpcSimulation(graph, { seed: 4, pedestrianRing: FEW });
    expect(npc.time).toBe(0);
    npc.step(DT, alone(view()));
    expect(npc.time).toBeCloseTo(DT, 9);
    const [someone] = npc.pedestrians;
    if (!someone) throw new Error("nobody");
    npc.scold(someone.id);
    npc.scold(-1);
    npc.step(DT, alone(view({ x: 5, z: 7 })));
    const states = npc.states().pedestrians;
    expect(states.filter(({ state }) => state === "scold").map(({ id }) => id)).toEqual([
      someone.id,
    ]);
    const pose = pedestrianPose(graph.walk, someone);
    expect(pose.heading).toBeCloseTo(facing(pose, { x: 5, z: 7 }), 9);
  });

  it("tells who made somebody jump, and never says the same short line twice in a row", () => {
    const { walk: path } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });
    const graph = { ...straight(), walk: path };
    const npc = createNpcSimulation(graph, {
      carRing: { min: 20, max: 30, despawn: 40, target: 0 },
      pedestrianRing: { min: 0, max: 60, despawn: 400, target: 30 },
    });
    npc.step(DT, alone(view({ x: 50 })));
    // A car drives along the path again and again.
    for (let lap = 0; lap < 12; lap++)
      for (let x = -10; x < 110; x += 0.5)
        npc.step(DT, alone(view({ x: 50, car: { x, z: 0, heading: Math.PI / 2, speed: 15 } })));
    const jumps = npc.events.filter(({ kind }) => kind === "flee");
    expect(jumps.length).toBeGreaterThan(20);
    expect(new Set(jumps.map(({ by }) => by))).toEqual(new Set(["player"]));
    const lines = jumps.map(({ line }) => line);
    expect(lines.every((line) => SHOUTS.some((shout) => shout === line))).toBe(true);
    expect(lines.filter((line, i) => i > 0 && line === lines[i - 1])).toEqual([]);
  });
});

describe("REQ-026 where new people start", () => {
  const graph = town();
  const start = (change: Partial<ViewOfOne>, seed = 4) => {
    const npc = createNpcSimulation(graph, {
      seed,
      pedestrianRing: { ...PEDESTRIAN_RING, target: 300 },
    });
    // No time passes: everybody stands where they started.
    npc.step(0, alone({ x: 0, z: 0, ...change }));
    return npc;
  };
  const places = (npc: ReturnType<typeof start>) =>
    npc.pedestrians.map((one) => pedestrianPose(graph.walk, one));
  const under = (box: Box, npc: ReturnType<typeof start>) =>
    places(npc).filter(({ x, z }) => circleOutOfBox(x, z, PERSON_RADIUS, box)).length;

  it("is beside what stands or lies there, and beside the vehicles", () => {
    const { length, width } = redHatchback;
    // Long things on the pavements of the main streets, where many people start.
    const long = [70, 90, 110].flatMap((z) =>
      [-5, 5].map((x): Box => ({ x, z, heading: 0, halfLength: 9, halfWidth: 1.5 })),
    );
    const calm = start({});
    const [box] = long.filter((one) => under(one, calm) > 0);
    if (!box) throw new Error("nobody starts there");
    expect(long.reduce((sum, one) => sum + under(one, calm), 0)).toBeGreaterThan(1);
    const lying = start({ lying: long });
    expect(long.reduce((sum, one) => sum + under(one, lying), 0)).toBe(0);
    const police = start({ police: long.map((one) => ({ ...one, speed: 0 })) });
    expect(long.reduce((sum, one) => sum + under(one, police), 0)).toBe(0);
    // The player's own car, where somebody would start.
    const inside = places(calm).find(({ x, z }) => circleOutOfBox(x, z, PERSON_RADIUS, box));
    const car = { x: inside?.x ?? 0, z: inside?.z ?? 0, heading: 0, speed: 0 };
    const own = { ...car, halfLength: length / 2, halfWidth: width / 2 };
    expect(under(own, calm)).toBeGreaterThan(0);
    expect(under(own, start({ car }))).toBe(0);
  });

  it("is never on a car of the traffic or on somebody of another group", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const npc = start({}, seed);
      for (const box of npc.carBoxes()) expect(under(box, npc)).toBe(0);
      const all = places(npc);
      npc.pedestrians.forEach((one, i) => {
        npc.pedestrians.slice(0, i).forEach((other, k) => {
          if ((one.mate ?? one) === (other.mate ?? other)) return;
          const [a, b] = [all[i], all[k]] as [{ x: number; z: number }, { x: number; z: number }];
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(PERSONAL_SPACE);
        });
      });
    }
  });
});
