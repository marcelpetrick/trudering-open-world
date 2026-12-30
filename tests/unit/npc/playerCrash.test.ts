// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: what the driver of a car does that the player hit: one crash, one yell, one look, also when
// the car stays on its lane because the hitter is a bicycle or the pile-up is full.
import { describe, expect, it, vi } from "vitest";
import { tank } from "../../../src/car/spec";
import { FLIGHT_STEP } from "../../../src/cars/flight";
import { INCIDENT_SPEED, fromBehind } from "../../../src/npc/aftermath";
import { LOOK_SECONDS, YELL_RANGE, type DriverCue } from "../../../src/npc/drivers";
import { CRASH_SPEED } from "../../../src/npc/index";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { carPose, halfLength, type TrafficCar } from "../../../src/npc/traffic";
import { SAME_CRASH_SECONDS } from "../../../src/npc/street/startRules";
import type { Wreck } from "../../../src/cars/pileup";
import { ONE, alone, type ViewOfOne } from "./alone";
import { hitAt, straight } from "./fixtures";

const none = { min: 0, max: 1, despawn: 200, target: 0 };

/** Cars on a straight lane to the north; the player stands 5 m beside the first one. */
function street({
  target = 1,
  away = 5,
  ...options
}: Partial<NpcOptions> & { target?: number; away?: number } = {}) {
  const graph = straight(1500);
  const npc = createNpcSimulation(graph, {
    carRing: { min: 20, max: 900, despawn: 3000, target },
    pedestrianRing: none,
    ...options,
  });
  let view: ViewOfOne = { x: 0, z: 30, canSee: () => true };
  npc.step(FLIGHT_STEP, alone(view));
  const [car] = npc.cars;
  if (!car) throw new Error("no car");
  for (const one of npc.cars) one.speed = 0;
  const { x, z } = carPose(graph, car);
  view = { ...view, x: x + away, z };
  const cues: DriverCue[] = [];
  const off = npc.listen((cue) => {
    cues.push({ ...cue });
    return false;
  });
  const run = (seconds: number, now: Partial<ViewOfOne> = {}) => {
    for (let t = 0; t < seconds - 1e-9; t += FLIGHT_STEP)
      npc.step(FLIGHT_STEP, alone({ ...view, ...now }));
  };
  /** The hit in the middle of the rear end of a car that faces the north. */
  const rear = (one: TrafficCar, kmh: number) => {
    const at = carPose(graph, one);
    return hitAt([at.x, at.z + halfLength(one)], [0, 1], kmh);
  };
  return {
    ...{ graph, npc, car, id: car.id, run, rear, cues, off, view },
    kinds: () => cues.map(({ kind }) => kind),
    /** The player drives into its rear end. */
    hit: (kmh = 20) => npc.throwCar(car, 0, rear(car, kmh), true, ONE),
    driver: () => npc.states().drivers.find((one) => one.id === car.id),
    here: () => npc.cars.find((one) => one.id === car.id),
  };
}
const theWreck = ({ npc }: ReturnType<typeof street>): Wreck => {
  const [wreck] = npc.wrecks;
  if (!wreck) throw new Error("no wreck");
  return wreck;
};
/** A push into the side of a wreck. */
const push = (scene: ReturnType<typeof street>, kmh: number, crash = true) => {
  const wreck = theWreck(scene);
  const { x, z } = wreck.body;
  scene.npc.pushWreck(wreck, hitAt([x - wreck.body.halfWidth, z], [-1, 0], kmh), crash, ONE);
};

describe("REQ-088 one crash with the player", () => {
  it("is from behind when the rear is hit within 45 degrees of the way of the car", () => {
    const way = (degrees: number) => {
      const turn = (degrees * Math.PI) / 180;
      return { vx: 8 * Math.sin(turn), vz: 8 * Math.cos(turn) };
    };
    expect(fromBehind(0, way(0), -1)).toBe(true);
    expect(fromBehind(0, way(44), -0.6)).toBe(true);
    expect(fromBehind(0, way(-44), -0.6)).toBe(true);
    expect(fromBehind(0, way(46), -1)).toBe(false);
    expect(fromBehind(0, way(180), -1)).toBe(false);
    expect(fromBehind(0, way(0), -0.59)).toBe(false);
    expect(fromBehind(Math.PI / 2, way(90), -1)).toBe(true);
    // Whoever comes down on the boot has not driven into it.
    expect(fromBehind(0, { vx: 0, vz: 0 }, -1)).toBe(false);
    // From here on a touch is a crash, as for the damage.
    expect(INCIDENT_SPEED).toBe(CRASH_SPEED);
  });

  it("the driver yells once and looks once, also with five more contacts", () => {
    const shouts: number[] = [];
    const scene = street({ onShout: ({ id }) => shouts.push(id) });
    scene.hit();
    run5(scene);
    scene.run(20);
    expect(scene.kinds()).toEqual(["yell", "look"]);
    expect(scene.cues[0]).toMatchObject({ kind: "yell", rear: true, again: false });
    expect(scene.cues[0]?.driver.id).toBe(scene.id);
    expect(shouts).toEqual([scene.id, scene.id]);
    expect(scene.npc.events.filter(({ kind }) => kind === "complain")).toHaveLength(2);
  });
  function run5(scene: ReturnType<typeof street>) {
    scene.run(4);
    expect(scene.driver()?.stage).toBe("yell");
    for (let i = 0; i < 5; i++) {
      push(scene, 6);
      scene.run(1.2);
    }
  }

  it("a contact 8 s after the last one belongs to it, a later one is a new crash", () => {
    const later = (seconds: number, between = false) => {
      // Walls all around: nobody can get out.
      const scene = street({ insideFootprint: () => true });
      scene.hit(90);
      const crash = scene.npc.aftermath.crashOf(scene.id);
      expect(crash).toMatchObject({ rear: true, again: false });
      if (between) {
        scene.run(seconds / 2);
        push(scene, 1, false);
        scene.run(seconds / 2);
      } else scene.run(seconds);
      push(scene, 8);
      const now = scene.npc.aftermath.crashOf(scene.id);
      return { same: now === crash, now };
    };
    expect(later(SAME_CRASH_SECONDS).same).toBe(true);
    const second = later(SAME_CRASH_SECONDS + 0.1);
    expect(second.same).toBe(false);
    expect(second.now).toMatchObject({ rear: false, again: true, yelled: false });
    // Whoever leans on the car keeps the crash going, but a touch opens none.
    expect(later(SAME_CRASH_SECONDS + 0.1, true).same).toBe(true);
    const calm = street();
    calm.npc.throwCar(calm.car, 0, calm.rear(calm.car, 2), false, ONE);
    push(calm, 2, false);
    expect(calm.npc.aftermath.crashOf(calm.id)).toBeUndefined();
    calm.run(20);
    expect(calm.kinds()).toEqual(["aside"]);
  });

  it("is over as long as the driver is outside, and they know the player the next time", () => {
    const scene = street();
    scene.hit();
    scene.run(12);
    expect(scene.driver()?.stage).toBe("look");
    push(scene, 8);
    scene.run(3);
    expect(scene.kinds()).toEqual(["yell", "look"]);
    scene.run(40);
    const back = scene.here();
    if (!back) throw new Error("it is not in the traffic");
    // Healed for the picture: they do not forget the player (REQ-082).
    scene.npc.aftermath.heal(0, [scene.view]);
    expect(scene.npc.aftermath.battered.size).toBe(0);
    scene.npc.throwCar(back, 0, scene.rear(back, 20), true, ONE);
    const { x, z } = theWreck(scene).body;
    scene.run(4, { x: x + 5, z });
    expect(scene.cues.at(-1)).toMatchObject({ kind: "yell", again: true });
  });

  it("nobody yells at a player who is more than 40 m away, nor after a chain hit", () => {
    const far = street({ away: YELL_RANGE + 6 });
    far.hit();
    far.run(14);
    expect(far.kinds()).toEqual(["look"]);
    const chain = street({ target: 2 });
    const [first, second] = [...chain.npc.cars].sort((a, b) => a.s - b.s) as [
      TrafficCar,
      TrafficCar,
    ];
    second.s = first.s + 8;
    chain.npc.throwCar(first, 0, chain.rear(first, 60), true, ONE);
    chain.run(2);
    expect(chain.npc.wrecks.map(({ id }) => id)).toEqual([first.id, second.id]);
    expect(chain.npc.aftermath.crashOf(second.id)).toBeUndefined();
    const { x, z } = theWreck(chain).body;
    chain.run(16, { x: x + 5, z });
    const said = chain.cues.filter(({ driver }) => driver.id === second.id).map(({ kind }) => kind);
    expect(said).toEqual(["aside"]);
  });

  it("the drivers of police cars only complain", () => {
    const scene = street();
    const at = { x: 60, z: -300 };
    scene.npc.takePolice({ ...at, heading: 0, speed: 0 });
    const wreck = theWreck(scene);
    scene.npc.pushWreck(wreck, hitAt([at.x - wreck.body.halfWidth, at.z], [-1, 0], 20), true, ONE);
    scene.npc.crushCars({ ...at, heading: 0, speed: 5 }, tank, ONE);
    expect(wreck.press).toBeDefined();
    scene.npc.pressDown(wreck.id, [at.x, at.z], 5, ONE);
    expect(scene.npc.aftermath.crashOf(wreck.id)).toBeUndefined();
  });

  it("a car that the player lands on or rolls over was hit too, but not at a crawl", () => {
    const land = (closing: number, wreckFirst = false) => {
      const scene = street();
      const { x, z } = carPose(scene.graph, scene.car);
      if (wreckFirst) scene.npc.throwCar(scene.car, 0, scene.rear(scene.car, 2), false, ONE);
      scene.npc.pressDown(scene.id, [x, z], closing, ONE);
      return scene.npc.aftermath.crashOf(scene.id);
    };
    expect(land(INCIDENT_SPEED)).toMatchObject({ rear: false, again: false });
    expect(land(INCIDENT_SPEED, true)).toBeDefined();
    expect(land(INCIDENT_SPEED - 0.01)).toBeUndefined();
    // One that is gone already.
    const gone = street();
    gone.npc.pressDown(99, [0, 0], 5, ONE);
    expect(gone.npc.wrecks).toEqual([]);
    const roll = (speed: number) => {
      const scene = street();
      const { x, z } = carPose(scene.graph, scene.car);
      const hull = { x, z: z + 4, heading: Math.PI, speed };
      expect(scene.npc.crushCars(hull, tank, ONE)).toHaveLength(1);
      return scene.npc.aftermath.crashOf(scene.id);
    };
    expect(roll(INCIDENT_SPEED)).toMatchObject({ rear: true });
    expect(roll(INCIDENT_SPEED - 0.01)).toBeUndefined();
  });
});

describe("REQ-088 a hit car that stays on its lane", () => {
  /** The bicycle runs into the rear end. */
  const bump = (scene: ReturnType<typeof street>, kmh: number) => {
    scene.npc.bump(scene.car, scene.rear(scene.car, kmh), kmh / 3.6, ONE);
  };

  it("from 5 km/h the bicycle brings the driver out, and the car does not move until they are back", () => {
    for (const kmh of [5, 10]) {
      const scene = street();
      const { s } = scene.car;
      bump(scene, kmh);
      expect(scene.npc.aftermath.crashOf(scene.id)).toMatchObject({ rear: true });
      scene.run(2);
      expect(scene.driver()?.stage).toBe("yell");
      expect(scene.npc.wrecks).toEqual([]);
      for (let t = 0; t < 40 && scene.driver(); t += 0.1) {
        expect(scene.here()).toMatchObject({ s, speed: 0 });
        scene.run(0.1);
      }
      expect(scene.kinds()).toEqual(["yell", "look"]);
      expect(scene.driver()).toBeUndefined();
      scene.run(6);
      expect(scene.here()?.speed).toBeGreaterThan(3);
      expect(scene.here()?.s).toBeGreaterThan(s + 5);
    }
    // Slower than that it is a touch.
    const slow = street();
    bump(slow, 4.99);
    slow.run(6);
    expect(slow.kinds()).toEqual([]);
    expect(slow.here()?.speed).toBeGreaterThan(3);
  });

  it("looks at the place of the first hit, and drives on when nobody can get out", () => {
    const scene = street();
    bump(scene, 10);
    // Another one at the front does not move them.
    const { x, z } = carPose(scene.graph, scene.car);
    scene.npc.bump(scene.car, hitAt([x, z - halfLength(scene.car)], [0, -1], 10), 3, ONE);
    scene.run(12);
    expect(scene.driver()?.stage).toBe("look");
    expect(scene.driver()?.z).toBeGreaterThan(z + 1);
    const shut = street({ insideFootprint: () => true });
    bump(shut, 10);
    shut.run(LOOK_SECONDS - 0.2);
    expect(shut.here()?.speed).toBe(0);
    shut.run(3);
    expect(shut.here()?.speed).toBeGreaterThan(1);
    expect(shut.driver()).toBeUndefined();
  });

  it("a car only stalls when no wreck may make room, and its driver gets out", () => {
    const all = { maxWrecks: 0 };
    const thrown = street(all);
    expect(thrown.npc.wreckRoom()).toBe(false);
    expect(street().npc.wreckRoom()).toBe(true);
    expect(thrown.hit()).toBeUndefined();
    const landed = street(all);
    const { x, z } = carPose(landed.graph, landed.car);
    landed.npc.pressDown(landed.id, [x, z], 5, ONE);
    const rolled = street(all);
    const hull = { ...carPose(rolled.graph, rolled.car), heading: Math.PI, speed: 5 };
    expect(rolled.npc.crushCars(hull, tank, ONE)).toEqual([]);
    for (const scene of [thrown, landed, rolled]) {
      const { s } = scene.car;
      scene.run(2);
      expect(scene.here()).toMatchObject({ s, speed: 0 });
      expect(scene.driver()?.stage).toBe("yell");
    }
    // Only pressed, or a touch: it stands still for a while, and nobody gets out.
    const pressed = street(all);
    pressed.npc.throwCar(pressed.car, 0, pressed.rear(pressed.car, 2), false, ONE);
    const slow = street(all);
    slow.npc.crushCars({ ...carPose(slow.graph, slow.car), heading: Math.PI, speed: 1 }, tank, ONE);
    expect(slow.car.stalled).toBeGreaterThan(0);
    for (const scene of [pressed, slow]) {
      scene.run(2);
      expect(scene.driver()).toBeUndefined();
    }
    // Nobody waits any more for a car that is gone.
    thrown.npc.removeCar(thrown.id);
    thrown.run(FLIGHT_STEP);
    expect(thrown.npc.states().drivers).toEqual([]);
  });
});

describe("REQ-088 a wreck while its driver is busy", () => {
  it("is not towed until they have looked, although nobody sees it", () => {
    const hidden = { canSee: () => false };
    const near = street();
    near.hit(90);
    near.run(14, hidden);
    expect(near.driver()?.stage).toBe("look");
    expect(near.npc.wrecks).toHaveLength(1);
    near.run(12, hidden);
    expect(near.npc.wrecks).toEqual([]);
    // Far from the player nobody waits.
    const far = street({ away: YELL_RANGE + 20 });
    far.hit(90);
    far.run(9, hidden);
    expect(far.npc.wrecks).toEqual([]);
  });

  it("is not towed while its driver is in view beside it", () => {
    const scene = street();
    scene.hit(90);
    scene.run(30);
    const { x, z } = theWreck(scene).body;
    // The camera sees only the driver, more than 0.8 m beside the middle of the car.
    const canSee = (px: number, pz: number) => Math.hypot(px - x, pz - z) > 0.8;
    scene.run(4, { canSee });
    expect(scene.npc.wrecks).toHaveLength(1);
    scene.run(4, { canSee: () => false });
    expect(scene.npc.wrecks).toEqual([]);
  });

  it("does not make room while its driver is outside", () => {
    const scene = street({ target: 2, maxWrecks: 1 });
    scene.hit(90);
    scene.run(30);
    // For a moment nobody sees it.
    scene.run(0.5, { canSee: () => false });
    expect(scene.driver()?.stage).toBe("look");
    expect(scene.npc.wreckRoom()).toBe(false);
  });
});

describe("REQ-088 whoever speaks the lines of the drivers", () => {
  it("can take one over: then the driver waves, without the old bubble and shout", () => {
    const onShout = vi.fn();
    const scene = street({ onShout });
    const heard: string[] = [];
    const off = scene.npc.listen(({ kind }) => heard.push(kind) > 0 && kind === "yell");
    scene.hit();
    scene.run(4);
    expect(heard).toEqual(["yell"]);
    expect(onShout).not.toHaveBeenCalled();
    expect(scene.driver()).toMatchObject({ stage: "yell", shout: null });
    expect(scene.npc.aftermath.drivers[0]?.waving).toBeGreaterThan(0);
    // The log of the reactions knows it all the same.
    expect(scene.npc.events.at(-1)).toMatchObject({ kind: "complain", id: scene.id });
    // Its subtitle is that of the long line, and not of a short one (REQ-084).
    expect(scene.npc.events.at(-1)?.line).toBeUndefined();
    scene.run(8);
    expect(heard).toEqual(["yell", "look"]);
    expect(onShout).toHaveBeenCalledTimes(1);
    // The first listener was replaced, so its end changes nothing.
    scene.off();
    off();
    const next = street({ onShout });
    next.off();
    next.hit();
    next.run(4);
    expect(next.cues).toEqual([]);
    expect(onShout).toHaveBeenCalledTimes(2);
  });

  it("starts a cigarette once in a crash, and only after a crash with the player", () => {
    const scene = street();
    const { aftermath } = scene.npc;
    expect(aftermath.smoke(scene.id)).toBeUndefined();
    scene.hit();
    scene.run(3);
    // They still yell: later it is possible.
    expect(aftermath.smoke(scene.id)).toBeUndefined();
    scene.run(9);
    expect(aftermath.driverOf(scene.id)?.stage).toBe("look");
    expect(aftermath.smoke(scene.id)).toBe(aftermath.driverOf(scene.id));
    expect(scene.driver()?.stage).toBe("smoke");
    aftermath.drivers.forEach((one) => (one.stage = "look"));
    expect(aftermath.smoke(scene.id)).toBeUndefined();
    const calm = street();
    calm.npc.throwCar(calm.car, 0, calm.rear(calm.car, 2), false, ONE);
    calm.run(10);
    expect(calm.driver()?.stage).toBe("look");
    expect(calm.npc.aftermath.smoke(calm.id)).toBeUndefined();
  });
});
