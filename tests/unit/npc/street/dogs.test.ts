// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087: a dog follows its walker round corners, through pauses, jogs and jumps, on their side of
// fences, houses and cars, and its leash goes from their left hand to its collar.
import { describe, expect, it } from "vitest";
import { circleOutOfBox } from "../../../../src/cars/collision";
import { CYCLE, DOG_RADIUS } from "../../../../src/npc/dogWalkers";
import type { WalkGraph } from "../../../../src/npc/graph";
import {
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../../src/npc/pedestrians";
import {
  APPEAR,
  LEASH,
  collarOf,
  createDogs,
  handOf,
  leashBends,
  leashLength,
  type DogView,
  type DogWorld,
  type Holder,
  type XZ,
} from "../../../../src/npc/street/dogs";
import { createFenceBetween } from "../../../../src/street/fenceBetween";
import { graphOf, walkGraph } from "../fixtures";

const DT = 1 / 60;
const EAST = Math.PI / 2;
/** One straight path from (0, 0) east to (400, 0). */
const { walk: straight } = graphOf([], { xz: [0, 0, 4000, 0], e: [0, 1, 0] });

const owner = (change: Partial<Pedestrian> = {}): Pedestrian => ({
  ...createPedestrian(1, 0, 50, true, 1.3, 0.5, 7),
  ...{ dog: 1, cycle: 41, heading: EAST },
  ...change,
});
const around = (change: Partial<DogWorld> = {}): DogWorld => ({
  insideFootprint: () => false,
  fenceBetween: () => false,
  boxes: [],
  eyes: [{ x: 0, z: 0 }],
  canSee: () => false,
  ...change,
});
const fence = (...p: (readonly [number, number])[]) =>
  createFenceBetween({ hedges: [], fences: [{ p, h: 1 }] }, () => []);
const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** Somebody with a dog; `run` moves both and returns the dog after each step. */
function pair(person: Pedestrian, world: Partial<DogWorld> = {}, walk: WalkGraph = straight) {
  const dogs = createDogs(walk);
  const run = (seconds: number, change: Partial<PedestrianWorld> = {}) => {
    const views: DogView[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      stepPedestrians(walk, [person], DT, {
        ...{ random: () => 0.1, cars: [], pushers: [], boxes: [] },
        insideFootprint: () => false,
        ...change,
      });
      dogs.step(DT, [person], around({ boxes: change.boxes ?? [], ...world }));
      views.push({ ...last(dogs.all) });
    }
    return views;
  };
  return { dogs, run, place: () => pedestrianPose(walk, person) };
}
const last = <T>(list: readonly T[]) => list.at(-1) as T;

describe("a dog that follows its walker (REQ-087)", () => {
  it("has its place 0.45 m to the left and 0.35 m behind", () => {
    const person = owner();
    const { run, place } = pair(person);
    const dog = last(run(5));
    const { x, z } = place();
    expect([dog.x - x, dog.z - z]).toEqual([expect.closeTo(-0.35, 1), expect.closeTo(-0.45, 2)]);
    expect(dog.heading).toBeCloseTo(EAST, 2);
    expect(dog.state).toBe("follow");
    expect([dog.id, dog.breed, dog.look]).toEqual([1, 1, 7]);
  });

  it("follows round corners at the pace of the walker, and never farther than the leash", () => {
    const person = owner({ t: 30, cycle: 0 });
    // Round the block of 40 m: walk, jog and walk, with a pause at the end.
    const { run } = pair(person, {}, walkGraph().walk);
    const views = run(75);
    expect(new Set(views.map(({ state }) => state))).toEqual(new Set(["follow", "sniff"]));
    expect(new Set(views.map(({ holder }) => Math.round(holder.heading / EAST) + 0)).size).toBe(4);
    const away = views.map((view) => apart(view, view.holder));
    expect(Math.max(...away)).toBeLessThan(1);
    expect(Math.max(...views.map((view) => leashLength(view.holder, collarOf(view))))).toBeLessThan(
      LEASH,
    );
    // It neither jumps nor runs through its walker.
    const steps = views.slice(1).map((view, i) => apart(view, views[i] as DogView));
    expect(Math.max(...steps)).toBeLessThan(6 * DT + 1e-9);
    expect(Math.min(...away)).toBeGreaterThan(0.4);
  });

  it("goes round its walker when they turn round", () => {
    const person = owner({ t: 396 });
    const views = pair(person).run(8);
    expect(last(views).heading).toBeCloseTo(-EAST, 1);
    expect(last(views).z).toBeGreaterThan(last(views).holder.z + 0.4);
    expect(Math.min(...views.map((view) => apart(view, view.holder)))).toBeGreaterThan(0.3);
  });

  it("moves its legs as far as it goes, wider at a jog", () => {
    const swing = (cycle: number) => last(pair(owner({ cycle })).run(3)).swing;
    expect(swing(41)).toBeCloseTo(0.5, 2);
    expect(swing(21)).toBeCloseTo(0.8, 2);
    const views = pair(owner({ dog: 3 })).run(3);
    const [before, after] = views.slice(-2) as [DogView, DogView];
    const phase = (2 * Math.PI * apart(before, after)) / 0.28;
    expect((after.phase - before.phase + 2 * Math.PI) % (2 * Math.PI)).toBeCloseTo(phase, 6);
  });

  it("sniffs in a pause and follows on after it", () => {
    const { run } = pair(owner({ cycle: CYCLE - 1 }));
    const views = run(2.5);
    expect([last(views).state, last(views).sniff > 0.9, last(views).swing < 0.05]).toEqual([
      ...["sniff", true, true],
    ]);
    const after = last(run(5));
    expect([after.state, after.sniff < 0.05]).toEqual(["follow", true]);
  });

  it("makes way when its walker is pushed onto it, and stays where a house is all round it", () => {
    const moved = (housed: boolean) => {
      const person = owner();
      const { dogs, run } = pair(person);
      const { x, z } = last(run(5));
      Object.assign(person, { pushX: -0.3, pushZ: -0.4 });
      dogs.step(DT, [person], around({ insideFootprint: () => housed }));
      const { x: atX, z: atZ } = last(dogs.all);
      return apart({ x, z }, { x: atX, z: atZ });
    };
    expect(moved(false)).toBeGreaterThan(0.1);
    expect(moved(true)).toBe(0);
  });

  it("sits down when its walker has stood for 2 s", () => {
    // They look at a crash for 3 s.
    const person = owner();
    const { run } = pair(person);
    run(1);
    run(DT, { crashes: [{ x: 60, z: 0 }] });
    expect(last(run(1.8)).state).toBe("follow");
    const sitting = last(run(1));
    expect([sitting.state, sitting.sit > 0.9]).toEqual(["sit", true]);
    expect(last(run(1.5)).state).toBe("follow");
  });
});

describe("what a dog does not run through (REQ-087)", () => {
  it("walks behind its walker where a fence or a house is beside them", () => {
    const line = fence([0, 0.3], [400, 0.3]);
    const house = (_x: number, z: number) => z < 0.3;
    for (const world of [{ fenceBetween: line }, { insideFootprint: house }]) {
      const { run, place } = pair(owner(), world);
      const dog = last(run(5));
      const { x, z } = place();
      expect([dog.x - x, dog.z - z]).toEqual([expect.closeTo(-0.9, 1), expect.closeTo(0, 2)]);
    }
  });

  it("goes round a car that stands in its way", () => {
    // Where the dog walks, but not its walker.
    const box = { x: 55, z: -0.9, heading: EAST, halfLength: 1, halfWidth: 0.9 };
    const views = pair(owner(), { boxes: [box] }).run(9);
    expect(views.some(({ x, z }) => circleOutOfBox(x, z, DOG_RADIUS, box))).toBe(false);
    expect(Math.max(...views.map((view) => apart(view, view.holder)))).toBeLessThan(1.2);
    expect(last(views).z).toBeCloseTo(0.05, 1);
  });

  it("is never touched by a car that drives at it", () => {
    for (const speed of [2, 14, 28, 56, 83])
      for (const line of [-1.5, -0.6, 0, 0.5, 1.2]) {
        const { run } = pair(owner());
        run(2);
        let x = 50 - 1.2 * speed;
        const states = new Set<string>();
        for (let i = 0; i < 2.4 / DT; i++) {
          x += speed * DT;
          const car = { x, z: line, heading: EAST, speed };
          const box = { ...car, halfLength: 2, halfWidth: 0.9, vx: speed, vz: 0 };
          const dog = last(run(DT, { playerCars: [car], boxes: [box] }));
          states.add(dog.state);
          expect(circleOutOfBox(dog.x, dog.z, DOG_RADIUS, box), `${speed} ${line}`).toBeUndefined();
        }
        expect(states).toContain("fright");
        expect(states).not.toContain("loose");
      }
  });

  it("is set beside a car that pushes it, not before it", () => {
    // Its walker has gone far away, so it does not run after them in time.
    const box = { x: 0, z: 0, heading: EAST, halfLength: 2, halfWidth: 0.9 };
    const dogs = createDogs(straight);
    const person = owner({ speed: 0 });
    dogs.step(DT, [person], around());
    const { x, z } = last(dogs.all);
    // The bumper is 0.1 m behind the dog; its nearest way out is ahead.
    const car = { ...box, x: x - 2.1, z: z + 0.4 };
    dogs.step(DT, [person], around({ boxes: [car] }));
    const dog = last(dogs.all);
    expect(circleOutOfBox(dog.x, dog.z, DOG_RADIUS, car)).toBeUndefined();
    expect(dog.z).toBeCloseTo(car.z - 0.9 - DOG_RADIUS - 0.05, 6);
    expect(dog.x).toBeLessThan(x + 6 * DT);
  });

  it("runs on after its walker when they are farther away than the leash", () => {
    const person = owner({ side: 0 });
    const { run } = pair(person);
    run(1);
    person.t += 3;
    expect(last(run(DT)).state).toBe("loose");
    const after = last(run(1.5));
    expect([after.state, apart(after, after.holder) < 0.6]).toEqual(["follow", true]);
  });

  it("comes back to its walker's side where a fence begins between them", () => {
    const line = fence([55, 0.3], [400, 0.3]);
    const views = pair(owner(), { fenceBetween: line }).run(12);
    // No step leads through the fence, and it is cut off for a moment at most.
    views.slice(1).forEach(({ x, z }, i) => {
      const { x: fromX, z: fromZ } = views[i] as DogView;
      expect(line(fromX, fromZ, x, z, "standing")).toBe(false);
    });
    expect(views.filter(({ state }) => state === "loose").length * DT).toBeLessThan(0.6);
    expect([last(views).state, last(views).z > 0.3]).toEqual(["follow", true]);
  });

  it("runs from the car on its side of a fence when its walker has jumped over it", () => {
    const line = fence([0, -1.2], [400, -1.2]);
    const person = owner({ side: 0, speed: 0 });
    const { run } = pair(person, { fenceBetween: line });
    run(1);
    // They land beyond the fence.
    Object.assign(person, { dodgeZ: -1.4, fleeing: 1.2, jumpX: 0, jumpZ: -6 });
    const views = run(0.3);
    expect(last(views).state).toBe("loose");
    expect(last(views).z).toBeCloseTo(-1.05, 1);
  });

  it("runs behind its walker, away from the car", () => {
    const { run, place } = pair(owner({ side: 0, cycle: 50 }));
    run(1);
    const { x } = place();
    const playerCar = { x: x - 6, z: 0.3, heading: EAST, speed: 10 };
    run(DT, { playerCars: [playerCar] });
    const dog = last(run(0.5));
    expect(dog.state).toBe("fright");
    // The walker has jumped north, and the dog is 0.5 m farther north.
    expect([dog.holder.z, dog.z]).toEqual([expect.closeTo(-2.3, 1), expect.closeTo(-2.8, 1)]);
  });

  it("stays at home in fright when its walker cannot jump", () => {
    const { run } = pair(owner({ side: 0 }));
    run(2);
    const person = { x: 50 + 2.6, z: 0 };
    const views = run(0.2, {
      playerCars: [{ x: person.x - 6, z: 0, heading: EAST, speed: 3 }],
      insideFootprint: (_x, z) => Math.abs(z) > 0.8,
    });
    const dog = last(views);
    expect(dog.state).toBe("fright");
    expect(apart(dog, dog.holder)).toBeCloseTo(0.57, 1);
  });

  it("goes to the side without a house and without a fence when a car stands on it", () => {
    const place = (world: Partial<DogWorld>) => {
      const { run } = pair(owner({ speed: 0 }));
      const { x, z } = last(run(1));
      // The dog is a little north of the middle of the car.
      const box = { x, z: z + 0.1, heading: EAST, halfLength: 2, halfWidth: 0.9 };
      const dogs = createDogs(straight);
      const person = owner({ speed: 0 });
      dogs.step(DT, [person], around());
      dogs.step(DT, [person], around({ boxes: [box], ...world }));
      return (dogs.all[0]?.z ?? NaN) - box.z;
    };
    const out = 0.9 + DOG_RADIUS + 0.05;
    expect(place({})).toBeCloseTo(-out, 6);
    const north = fence([0, -0.5], [400, -0.5]);
    expect(place({ fenceBetween: north })).toBeCloseTo(out, 6);
    expect(place({ insideFootprint: (_x, z) => z < -0.5 })).toBeCloseTo(out, 6);
    // Nothing touches a dog, whatever is around.
    expect(place({ fenceBetween: () => true })).toBeCloseTo(-out, 6);
    expect(place({ insideFootprint: () => true })).toBeCloseTo(-out, 6);
  });

  it("is loose while a fence is between them, and on the leash again after that", () => {
    const person = owner({ side: 0 });
    const line = fence([0, -1], [400, -1]);
    const { run } = pair(person, { fenceBetween: line });
    run(2);
    // Two fences, or a house on the other side: the walker jumps over this one.
    person.dodgeZ = -2.6;
    person.fleeing = 1.2;
    const jumped = run(1);
    expect(new Set(jumped.map(({ state }) => state))).toEqual(new Set(["loose"]));
    expect(jumped.every(({ z }) => z > -1)).toBe(true);
    // The walker drifts back, and the dog waits on its side of the fence.
    const back = run(4);
    expect(back.every(({ z }) => z > -1)).toBe(true);
    expect(last(back).state).toBe("follow");
    expect(apart(last(back), last(back).holder)).toBeLessThan(0.7);
  });

  it("comes back when nobody looks after 10 s behind a fence", () => {
    // The fence is there after the dog, so it stands on the wrong side.
    let line = fence();
    const person = owner({ speed: 0, side: 0 });
    let canSee = true;
    const { dogs, run } = pair(person, {
      fenceBetween: (...way) => line(...way),
      canSee: () => canSee,
      eyes: [{ x: 50, z: 0 }],
    });
    run(1);
    line = fence([0, -0.2], [400, -0.2]);
    expect(last(run(12)).state).toBe("loose");
    canSee = false;
    expect(last(run(1)).state).not.toBe("loose");
    expect(dogs.all[0]?.z).toBeCloseTo(0, 6);
  });
});

describe("the list of the dogs (REQ-087)", () => {
  it("has one for each person with a dog, as long as they are there", () => {
    const dogs = createDogs(straight);
    const people = [owner(), owner({ id: 2, dog: 0, t: 60 }), owner({ id: 3, dog: 3, t: 70 })];
    dogs.step(DT, people, around());
    expect(dogs.all.map(({ id, breed }) => [id, breed])).toEqual([
      [1, 1],
      [3, 3],
    ]);
    dogs.step(DT, people.slice(2), around());
    expect(dogs.all.map(({ id }) => id)).toEqual([3]);
  });

  it("shows a dog first when it is far away or out of view (REQ-026)", () => {
    const at = (x: number, canSee: boolean) => {
      const dogs = createDogs(straight);
      const given = around({ eyes: [{ x: 50 + x, z: 0 }], canSee: () => canSee });
      dogs.step(DT, [owner({ speed: 0 })], given);
      return { dogs, shown: dogs.all[0]?.shown };
    };
    expect([at(10, true), at(10, false), at(APPEAR + 1, true)].map(({ shown }) => shown)).toEqual([
      ...[false, true, true],
    ]);
    // Once shown it stays, also in view.
    const { dogs } = at(10, false);
    dogs.step(DT, [owner({ speed: 0 })], around({ eyes: [{ x: 50, z: 0 }], canSee: () => true }));
    expect(dogs.all[0]?.shown).toBe(true);
  });

  it("begins with the way of the walker as far as it is open, and does nothing without time", () => {
    const dogs = createDogs(straight);
    // A wall 0.5 m behind the walker, who comes out of a house.
    const wall = { insideFootprint: (x: number, z: number) => x < 49.5 || z < 0.2 };
    dogs.step(0, [owner()], around(wall));
    expect(dogs.all[0]?.x).toBeCloseTo(49.55, 6);
    // The same in long and in short steps.
    const [long, short] = [createDogs(straight), createDogs(straight)];
    long.step(0.1, [owner({ speed: 0 })], around());
    for (let i = 0; i < 3; i++) short.step(0.1 / 3, [owner({ speed: 0 })], around());
    expect(long.all[0]?.x).toBeCloseTo(short.all[0]?.x ?? NaN, 9);
  });

  it("starts at the walker where nothing behind them is open", () => {
    const dogs = createDogs(straight);
    dogs.step(0, [owner()], around({ insideFootprint: () => true }));
    expect([dogs.all[0]?.x, dogs.all[0]?.z]).toEqual([50, 0.5]);
  });
});

describe("the work of a step (REQ-073)", () => {
  it("reads each box once, however many dogs there are", () => {
    let reads = 0;
    const box = {
      get x() {
        reads += 1;
        return 300;
      },
      ...{ z: 0, heading: 0, halfLength: 2, halfWidth: 0.9 },
    };
    const boxes = Object.defineProperties({}, Object.getOwnPropertyDescriptors(box)) as typeof box;
    const dogs = createDogs(straight);
    const people = [50, 60, 70, 80].map((t, i) => owner({ id: i + 1, t }));
    dogs.step(DT, people, around());
    reads = 0;
    dogs.step(DT, people, around({ boxes: [boxes] }));
    expect(reads).toBe(1);
  });

  it("asks once for each way of a dog that walks beside its walker", () => {
    const person = owner();
    const asked = { houses: 0, fences: 0 };
    const { run } = pair(person, {
      insideFootprint: () => (asked.houses++, false),
      fenceBetween: () => (asked.fences++, false),
    });
    run(2);
    Object.assign(asked, { houses: 0, fences: 0 });
    run(1);
    // Three places from the walker to the place of the dog and one from the dog; a fence on both
    // ways, and one between the two at the end.
    expect(asked).toEqual({ houses: 60 * 4, fences: 60 * 3 });
  });
});

describe("the leash (REQ-087)", () => {
  const holder = (change: Partial<Holder> = {}): Holder => ({
    x: 0,
    z: 0,
    heading: 0,
    arm: 0,
    ...change,
  });

  it("is in the left hand, which swings with the arm", () => {
    // The hand of the figure: 0.62 m below the shoulder at 1.4 m.
    expect(handOf(holder())).toEqual({
      x: 0.245,
      y: expect.closeTo(0.78, 9) as unknown,
      z: expect.closeTo(0, 9) as unknown,
    });
    const swung = handOf(holder({ arm: 0.5, heading: EAST, x: 3, z: 4 }));
    expect(swung.x).toBeCloseTo(3 - 0.62 * Math.sin(0.5), 9);
    expect(swung.y).toBeCloseTo(1.4 - 0.62 * Math.cos(0.5), 9);
    expect(swung.z).toBeCloseTo(4 - 0.245, 9);
    // The left arm swings against the left leg.
    const views = pair(owner()).run(1);
    const arms = views.map(({ holder: { arm } }) => arm);
    expect(Math.max(...arms)).toBeCloseTo(0.8 * 0.45, 2);
    expect(Math.min(...arms)).toBeCloseTo(-0.8 * 0.45, 2);
  });

  it("goes straight to a dog on the left, and round the walker to one on the right", () => {
    expect(leashBends(holder(), { x: 0.5, z: -0.1 })).toEqual([]);
    expect(leashBends(holder(), { x: 0.15, z: -0.8 })).toEqual([]);
    const near = (x: number, z: number): unknown => ({
      x: expect.closeTo(x, 9) as unknown,
      z: expect.closeTo(z, 9) as unknown,
    });
    expect(leashBends(holder(), { x: -0.6, z: 0.5 })).toEqual([near(0.2, 0.24)]);
    expect(leashBends(holder(), { x: -0.6, z: 0.1 })).toEqual([near(0.2, 0.24), near(-0.2, 0.24)]);
    expect(leashBends(holder(), { x: -0.6, z: -0.1 })).toEqual([
      ...[near(0.2, -0.24), near(-0.2, -0.24)],
    ]);
    // Turned to the east, the right is south (+z).
    expect(leashBends(holder({ heading: EAST, x: 5 }), { x: 5.1, z: 0.6 })).toEqual([
      ...[near(5.24, -0.2), near(5.24, 0.2)],
    ]);
    // A dog on the feet of its walker: straight.
    expect(leashBends(holder(), { x: 0, z: 0 })).toEqual([]);
  });

  it("never goes through the walker, wherever the dog is", () => {
    for (let turn = 0; turn < 2 * Math.PI; turn += 0.05)
      for (const away of [0.35, 0.6, 1.1])
        for (const arm of [-0.56, 0, 0.56]) {
          const collar = { x: away * Math.sin(turn), z: away * Math.cos(turn) };
          const one = holder({ arm });
          const way = [handOf(one), ...leashBends(one, collar), collar];
          for (let i = 1; i < way.length; i++)
            for (let share = 0; share <= 1; share += 0.05) {
              const [a, b] = [way[i - 1] as XZ, way[i] as XZ];
              const [x, z] = [a.x + (b.x - a.x) * share, a.z + (b.z - a.z) * share];
              // The legs and the body of the figure (npc/look.ts).
              expect(Math.abs(x) < 0.199 && Math.abs(z) < 0.239).toBe(false);
            }
        }
  });

  it("measures the way round the walker and down to the collar", () => {
    const down = handOf(holder()).y - 0.65;
    expect(leashLength(holder(), { x: 0.645, y: 0.65, z: 0 })).toBeCloseTo(
      Math.hypot(0.4, down),
      9,
    );
    const round = Math.hypot(0.045, 0.24) + 0.4 + Math.hypot(0.4, 0.14);
    expect(leashLength(holder(), { x: -0.6, y: 0.78, z: 0.1 })).toBeCloseTo(round, 9);
    expect(collarOf({ x: 1, z: 2, heading: EAST, breed: 1 })).toEqual({
      ...{ x: expect.closeTo(1.29, 9) as unknown, y: 0.65, z: expect.closeTo(2, 9) as unknown },
    });
  });
});
