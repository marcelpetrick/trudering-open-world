// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090, CR-13: people wait at the stops, ride along and walk on as people of the crowd. Each step
// of every ride checks that nobody is in two places at once (ride.ts).
import { describe, expect, it } from "vitest";
import type { Box, Velocity } from "../../../src/cars/collision";
import { apart, type Spot } from "../../../src/police/footpath";
import { CREW } from "../../../src/riders/crew";
import { PLACES, touchesBus, type PlaceWorld } from "../../../src/riders/places";
import { SERVICE } from "../../../src/riders/service";
import { doorSpot, type Stop, type StopSite } from "../../../src/riders/stops";
import { groupOf, WAIT } from "../../../src/riders/waves";
import { createRide, type Ride } from "./ride";
import { busAt, site, stopsOf, street } from "./street";

/** Other work may keep the machine busy. */
const SLOW = 60_000;
/** A path 6 m to the right of the lane, from z = 60 to 190. */
const PATH = { xz: [-60, 600, -60, 1900], e: [0, 1, 0] };
type Block = (x: number, z: number) => boolean;

/** The first seed with groups of these sizes at the stops; "some" is anybody at all. */
function seedFor(...sizes: (number | "some")[]): number {
  for (let seed = 1; ; seed++) {
    const fits = sizes.every((size, stop) => {
      const { length } = groupOf(seed, stop, 0, WAIT.most);
      return size === "some" ? length > 0 : length === size;
    });
    if (fits) return seed;
  }
}

function rideOn({
  sites = [site(80), site(150)],
  seed = seedFor("some", "some"),
  solid = () => false,
  walk = PATH,
  far = false,
  ...changes
}: {
  sites?: readonly StopSite[];
  seed?: number;
  solid?: Block;
  walk?: typeof PATH;
  far?: boolean;
  surfaceAt?: PlaceWorld["surfaceAt"];
} = {}): Ride & { stops: readonly Stop[] } {
  const graph = street(walk);
  const stops = stopsOf(sites, graph);
  const world: PlaceWorld = {
    graph,
    free: (x, z, half) =>
      ![-half, 0, half].some((dx) => [-half, 0, half].some((dz) => solid(x + dx, z + dz))),
    surfaceAt: (x) => (Math.abs(x) < 3 ? "carriageway" : "sidewalk"),
    ...changes,
  };
  const ride = createRide({ ...world, stops, seed }, far ? { x: 0, z: -1000 } : { x: 0, z: 0 });
  // Nobody looks while the first groups come.
  ride.now.sees = false;
  ride.find();
  ride.step();
  ride.now.sees = true;
  return { ...ride, stops };
}
const stopOf = ({ stops }: { stops: readonly Stop[] }, stop: number) => stops[stop] as Stop;
const waitingAt = ({ crew }: Ride, stop: number) =>
  crew.waiting.find((group) => group.stop === stop)?.ids ?? [];
const served = ({ crew }: Ride) => crew.state.stage === "served";
/** Stands at a stop until the visit is over. */
function visit(ride: ReturnType<typeof rideOn>, stop: number) {
  ride.stand(stopOf(ride, stop));
  // The visit before this one ends.
  ride.step();
  ride.until(() => served(ride));
  // The last one is still in the door.
  ride.run(CREW.through);
}
const thing = (x: number, z: number, changes: Partial<Box & Velocity> = {}): Box & Velocity => ({
  ...{ x, z, heading: 0, halfLength: 0.4, halfWidth: 0.4, speed: 0 },
  ...changes,
});

describe("who waits (REQ-090)", () => {
  it("stands at the places of the stop and looks at the road", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(5, 3) });
    expect(ride.crew.waiting.map(({ stop, ids }) => [stop, ids.length])).toEqual([
      [0, 5],
      [1, 3],
    ]);
    expect(ride.crew.waiting[0]?.berth).toBe(stopOf(ride, 0).berth);
    const places = ride.crew.guests().map(({ x, z }) => ({ x, z }));
    ride.run(2);
    // The road is on their left hand side when they look along -z, so +x is ahead.
    for (const { heading, x, pace } of ride.crew.guests()) {
      expect(Math.sin(heading)).toBeCloseTo(1, 9);
      expect(x).toBeLessThan(-3);
      expect(pace).toBe(0);
    }
    expect(ride.crew.guests().map(({ x, z }) => ({ x, z }))).toEqual(places);
  });

  it(
    "comes only when the places are found, and goes when the player is far",
    { timeout: SLOW },
    () => {
      const ride = rideOn({ far: true });
      expect(ride.crew.guests()).toEqual([]);
      ride.now.player = { x: 0, z: 0 };
      ride.run(1);
      expect(ride.crew.guests().length).toBeGreaterThan(0);
      ride.now.player = { x: 0, z: -WAIT.far - 100 };
      ride.run(1);
      expect(ride.crew.guests()).toEqual([]);
    },
  );

  it("raises an arm, one of three, when the bus comes", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(6, 6) });
    const raised = () =>
      ride.crew
        .guests()
        .filter(({ arm }) => arm > 1)
        .map(({ look }) => look % 3);
    ride.now.bus = { ...busAt(20), speed: 0 };
    ride.run(1);
    expect(raised()).toEqual([]);
    ride.drive(35, 8);
    const greets = ride.crew.guests().filter(({ look, z }) => look % 3 === 0 && z < 100);
    expect(greets.length).toBeGreaterThan(0);
    expect(raised()).toEqual(greets.map(() => 0));
    ride.run(1);
    expect(raised()).toEqual([]);
  });

  it("steps back from a car, and returns to the place", { timeout: SLOW }, () => {
    const ride = rideOn();
    const [first] = ride.crew.guests();
    const home = { x: first?.x as number, z: first?.z as number };
    const at = (): Spot => ride.crew.guests()[0] as Spot;
    ride.now.threats = [thing(home.x + 6, home.z, { vx: -6, vz: 0, speed: 6 })];
    ride.step();
    expect(apart(at(), home)).toBeGreaterThan(0);
    ride.now.threats = [];
    ride.now.traffic = [thing(home.x, home.z)];
    ride.step();
    expect(apart(at(), home)).toBeGreaterThanOrEqual(0.4);
    ride.now.traffic = [];
    ride.run(3);
    expect(at()).toMatchObject(home);
  });
});

describe("a ride from stop to stop (CR-13)", () => {
  it(
    "CR-13.1, 13.4: they get on at a full stop, each once, and keep their seats",
    { timeout: SLOW },
    () => {
      const ride = rideOn({ seed: seedFor(6, "some") });
      const group = waitingAt(ride, 0);
      visit(ride, 0);
      expect(ride.events.map(({ type }) => type)).toEqual([
        "open",
        ...group.map(() => "on"),
        "close",
      ]);
      expect([...ride.who("on")].sort()).toEqual([...group].sort());
      expect(ride.aboard()).toEqual(ride.who("on"));
      expect(waitingAt(ride, 0)).toEqual([]);
      const seats = [...ride.crew.seats];
      ride.run(30);
      expect(ride.events).toHaveLength(group.length + 2);
      ride.drive(40);
      expect(ride.crew.seats).toEqual(seats);
    },
  );

  it("they walk to the door round the bus and through nobody", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(6, "some") });
    ride.stand(stopOf(ride, 0));
    const bus = busAt(80);
    let least = Infinity;
    ride.until(
      () => served(ride),
      60,
      () => {
        const walking = ride.crew.guests().filter(({ z }) => z < 115);
        for (const { x, z } of walking) {
          const isIn = touchesBus(bus, x, z, 0.2);
          // Only at the front door somebody is in the way of the side of the bus.
          if (isIn) expect(apart({ x, z }, doorSpot(bus, 0, 0))).toBeLessThan(1);
        }
        walking.forEach((one, i) => {
          for (const other of walking.slice(i + 1)) least = Math.min(least, apart(one, other));
        });
      },
    );
    expect(least).toBeGreaterThan(0.3);
  });

  it(
    "CR-13.2: nobody gets off at a stop that the bus passes, or between two stops",
    { timeout: SLOW },
    () => {
      const ride = rideOn();
      visit(ride, 0);
      const seats = [...ride.crew.seats];
      const count = ride.events.length;
      ride.drive(35);
      expect(ride.crew.state).toMatchObject({ stage: "driving", here: undefined, wanted: false });
      ride.run(5);
      ride.drive(80);
      ride.run(5);
      expect(ride.events).toHaveLength(count);
      expect(ride.crew.seats).toEqual(seats);
    },
  );

  it(
    "CR-13.3: they get off first, then the next ones get on, and the first ones walk on",
    { timeout: SLOW },
    () => {
      const ride = rideOn({ seed: seedFor(4, 3) });
      const [first, second] = [waitingAt(ride, 0), waitingAt(ride, 1)];
      const looks = new Map(ride.crew.guests().map(({ id, look }) => [id, look]));
      const all = [...ride.ids()].sort();
      visit(ride, 0);
      ride.drive(60);
      ride.events.length = 0;
      visit(ride, 1);
      const kinds = ride.events.map(({ type }) => type);
      expect(kinds).toEqual([
        "open",
        ...first.map(() => "off"),
        ...second.map(() => "on"),
        "close",
      ]);
      expect([...ride.aboard()].sort()).toEqual([...second].sort());
      ride.until(() => ride.joined.length === first.length);
      expect(ride.joined.map(({ id }) => id).sort()).toEqual([...first].sort());
      expect([...ride.crew.adopted].sort()).toEqual([...first].sort());
      for (const { id, look, edge, t, at } of ride.joined) {
        expect([look, edge]).toEqual([looks.get(id), 0]);
        expect(apart(at, { x: -6, z: 60 + t })).toBeLessThan(0.01);
      }
      expect([...ride.ids()].sort()).toEqual(all);
    },
  );

  it("CR-13.3: they get off also where nobody waits", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(4, 0) });
    visit(ride, 0);
    const riders = ride.aboard();
    ride.drive(60);
    visit(ride, 1);
    expect(ride.who("off").sort()).toEqual([...riders].sort());
    expect(ride.aboard()).toEqual([]);
  });

  it("a stop without a way back to the paths keeps the doors shut", { timeout: SLOW }, () => {
    const ride = rideOn({ sites: [site(80), site(10)] });
    visit(ride, 0);
    const count = ride.events.length;
    ride.drive(40);
    ride.stand(stopOf(ride, 1));
    ride.run(5);
    expect(ride.crew.state).toMatchObject({ here: 1, wanted: false, stage: "driving" });
    expect(ride.events).toHaveLength(count);
  });

  it("a full bus leaves the others at the stop", { timeout: SLOW }, () => {
    // Riders stay in at the stop where they got on, so its next groups fill the bus.
    const both = (wave: number) => groupOf(seed, 0, wave, WAIT.most).length;
    let seed = 1;
    while (![0, 1, 2].every((wave) => both(wave) === 6)) seed++;
    const ride = rideOn({ seed });
    for (const riders of [6, SERVICE.seats]) {
      visit(ride, 0);
      expect(ride.aboard()).toHaveLength(riders);
      ride.drive(30);
      ride.now.sees = false;
      ride.until(() => waitingAt(ride, 0).length === 6, 120);
      ride.now.sees = true;
    }
    const seats = [...ride.crew.seats];
    expect(ride.who("off")).toEqual([]);
    ride.events.length = 0;
    ride.stand(stopOf(ride, 0));
    ride.run(5);
    expect(ride.crew.state).toMatchObject({ stage: "driving", here: 0, wanted: false });
    expect(ride.events).toEqual([]);
    expect(ride.crew.seats).toEqual(seats);
    expect(waitingAt(ride, 0)).toHaveLength(6);
  });
});

describe("when the bus drives off (CR-13)", () => {
  it(
    "the doors shut, who is in the door goes along, and the others return",
    { timeout: SLOW },
    () => {
      const ride = rideOn({ seed: seedFor(6, "some") });
      const homes = new Map(ride.crew.guests().map(({ id, x, z }) => [id, { x, z }]));
      const group = waitingAt(ride, 0);
      ride.stand(stopOf(ride, 0));
      ride.until(() => ride.who("on").length === 2);
      ride.drive(60);
      ride.run(20);
      const on = ride.who("on");
      expect(on.length).toBeLessThan(group.length);
      expect([...ride.aboard()].sort()).toEqual([...on].sort());
      const left = group.filter((id) => !on.includes(id));
      expect([...waitingAt(ride, 0)].sort()).toEqual(left.sort());
      for (const guest of ride.crew.guests())
        if (left.includes(guest.id)) expect(guest).toMatchObject(homes.get(guest.id) as Spot);
    },
  );

  it("the same when nobody is at the wheel: the riders stay aboard", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(6, "some") });
    ride.stand(stopOf(ride, 0));
    ride.until(() => ride.who("on").length === 3);
    ride.now.driven = false;
    ride.run(5);
    const riders = ride.aboard();
    expect(riders.length).toBeGreaterThanOrEqual(3);
    ride.run(20);
    expect(ride.aboard()).toEqual(riders);
    expect(ride.crew.state.doors).toBe(0);
  });
});

describe("the doors (REQ-090)", () => {
  it("a blocked front door stays shut, and they use the middle one", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(3, "some") });
    const { x, z } = doorSpot(busAt(80), 0, PLACES.beside);
    ride.now.traffic = [thing(x, z)];
    visit(ride, 0);
    expect(ride.crew.state.inUse).toEqual([false, true]);
    expect(ride.events.flatMap((event) => ("door" in event ? [event.door] : []))).toEqual([
      1, 1, 1,
    ]);
    expect(ride.aboard()).toHaveLength(3);
  });

  it("with both blocked the bus stays shut", { timeout: SLOW }, () => {
    const ride = rideOn();
    ride.now.traffic = ([0, 1] as const).map((door) => {
      const { x, z } = doorSpot(busAt(80), door, PLACES.beside);
      return thing(x, z);
    });
    ride.stand(stopOf(ride, 0));
    ride.run(5);
    expect(ride.events).toEqual([]);
    expect(ride.crew.state.wanted).toBe(true);
  });

  it("they go straight on when no way leads round a thing", { timeout: SLOW }, () => {
    // The fence comes after the places were found.
    let fence = false;
    const solid: Block = (x) => fence && Math.abs(x + 2.6) < 0.05;
    const ride = rideOn({ solid, seed: seedFor(3, "some") });
    ride.stand(stopOf(ride, 0));
    ride.until(() => ride.crew.state.stage === "boarding");
    fence = true;
    ride.until(() => served(ride));
    expect(ride.who("on")).toHaveLength(3);
  });
});

describe("when the bus is gone (REQ-090)", () => {
  it("they stand beside its place, off the road, look at it and walk on", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(6, 6) });
    const all = [...ride.ids()].sort();
    visit(ride, 0);
    const riders = ride.aboard();
    // Halfway to the next stop.
    ride.drive(30);
    const place = ride.now.bus as Spot;
    ride.now.bus = undefined;
    ride.now.player = place;
    ride.step();
    expect(ride.aboard()).toEqual([]);
    const out = ride.crew.guests().filter(({ id }) => riders.includes(id));
    expect(out).toHaveLength(6);
    out.forEach(({ x, z }, i) => {
      expect(x).toBeLessThan(-3);
      expect(apart({ x, z }, place)).toBeLessThan(8);
      for (const other of out.slice(i + 1))
        expect(apart({ x, z }, other)).toBeGreaterThanOrEqual(PLACES.apart - 0.05);
    });
    ride.until(() => ride.joined.length === 6);
    expect(ride.joined.map(({ id }) => id).sort()).toEqual([...riders].sort());
    expect([...ride.ids()].sort()).toEqual(all);
    expect(ride.crew.state).toMatchObject({ stage: "driving", aboard: [] });
  });

  it(
    "those in a door are put out too, and those on the way to it return",
    { timeout: SLOW },
    () => {
      const ride = rideOn({ seed: seedFor(6, 3) });
      const all = [...ride.ids()].sort();
      visit(ride, 0);
      ride.drive(60);
      ride.stand(stopOf(ride, 1));
      // The first riders are in the doors on the way out.
      ride.until(() => ride.who("off").length > 0);
      ride.events.length = 0;
      ride.now.bus = undefined;
      ride.run(1);
      expect([...ride.ids()].sort()).toEqual(all);
      expect(ride.aboard()).toEqual([]);
      // Another bus, and the group is on the way to its door.
      ride.stand(stopOf(ride, 1));
      ride.until(() => ride.who("on").length > 0);
      ride.now.bus = undefined;
      ride.run(20);
      expect([...ride.ids()].sort()).toEqual(all);
      expect(ride.aboard()).toEqual([]);
    },
  );

  it("at a fire everybody keeps 8 m away and walks on after a look", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(6, 6) });
    const all = [...ride.ids()].sort();
    visit(ride, 0);
    const riders = ride.aboard();
    ride.drive(68);
    const fire = ride.now.bus as Spot;
    ride.now.fire = { x: fire.x, z: fire.z };
    ride.now.driven = false;
    ride.step();
    const out = ride.crew.guests().filter(({ id }) => riders.includes(id));
    expect(out).toHaveLength(6);
    for (const guest of out) {
      expect(apart(guest, fire)).toBeGreaterThanOrEqual(CREW.fire);
      expect(apart(guest, fire)).toBeLessThanOrEqual(CREW.farthest);
      expect(guest.heading).toBeCloseTo(Math.atan2(fire.x - guest.x, fire.z - guest.z), 6);
    }
    ride.run(CREW.lookAtFire - 0.5);
    expect(ride.joined).toEqual([]);
    ride.until(
      () => ride.joined.length === 6,
      60,
      () => {
        for (const guest of ride.crew.guests())
          if (riders.includes(guest.id))
            expect(apart(guest, fire)).toBeGreaterThan(CREW.fire - 0.1);
      },
    );
    // The group at the stop stands back and looks at it.
    for (const id of waitingAt(ride, 1)) {
      const guest = ride.crew.guests().find((one) => one.id === id) as Spot;
      expect(apart(guest, fire)).toBeGreaterThan(CREW.fire - 0.1);
    }
    expect([...ride.ids()].sort()).toEqual(all);
  });

  it("they find places also where nearly nothing is free", { timeout: SLOW }, () => {
    let walls = false;
    const ride = rideOn({ solid: () => walls, seed: seedFor(6, "some") });
    visit(ride, 0);
    walls = true;
    ride.now.bus = undefined;
    ride.step();
    expect(ride.crew.guests().length).toBeGreaterThanOrEqual(6);
  });
});

describe("the way back to the crowd (REQ-090, REQ-026)", () => {
  it("they cross the road when no other way leads to a path", { timeout: SLOW }, () => {
    // Only the island of the stop itself is no road.
    let island = false;
    const surfaceAt = (x: number) =>
      Math.abs(x) < 3 || (island && x < -5) ? ("carriageway" as const) : ("sidewalk" as const);
    const ride = rideOn({ surfaceAt, seed: seedFor(3, "some") });
    visit(ride, 0);
    island = true;
    ride.now.bus = undefined;
    ride.until(() => ride.joined.length === 3);
    expect(ride.crew.guests().some(({ id }) => ride.joined.some((one) => one.id === id))).toBe(
      false,
    );
  });

  it("without any way they stay until nobody looks", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(3, "some") });
    visit(ride, 0);
    const riders = ride.aboard();
    // 45 m from the end of the path.
    ride.now.bus = { ...busAt(238), speed: 0 };
    ride.run(1);
    ride.now.bus = undefined;
    ride.now.player = { x: 0, z: 238 };
    ride.run(10);
    const there = () => ride.crew.guests().filter(({ id }) => riders.includes(id)).length;
    expect(there()).toBe(3);
    ride.now.sees = false;
    ride.run(1);
    expect(there()).toBe(0);
    expect(ride.joined).toEqual([]);
  });

  it("they ask a full crowd again, and go when nobody looks", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(4, 0) });
    visit(ride, 0);
    ride.now.room = false;
    ride.now.bus = undefined;
    ride.run(25);
    expect(ride.crew.guests()).toHaveLength(4);
    ride.now.room = true;
    ride.until(() => ride.joined.length === 1);
    ride.now.room = false;
    ride.now.sees = false;
    ride.run(3);
    expect(ride.crew.guests()).toHaveLength(0);
  });

  it("the list of those who went on stays short", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(6, 6) });
    for (let i = 0; i < 12; i++) {
      ride.now.sees = false;
      ride.stand(stopOf(ride, i % 2));
      // The next group comes 90 s after the last one.
      ride.until(() => ride.who("on").length > 0 && served(ride), 200);
      ride.now.bus = undefined;
      ride.now.sees = true;
      ride.until(() =>
        ride.crew
          .guests()
          .every(({ id }) => waitingAt(ride, 0).concat(waitingAt(ride, 1)).includes(id)),
      );
      ride.events.length = 0;
      ride.run(95);
    }
    expect(ride.joined.length).toBeGreaterThan(CREW.known);
    expect(ride.crew.adopted).toHaveLength(CREW.known);
    expect(ride.crew.adopted.at(-1)).toBe(ride.joined.at(-1)?.id);
  });
});

describe("the next stop and a new start (REQ-090)", () => {
  it("is where the riders can get off, or where somebody waits", { timeout: SLOW }, () => {
    const sites = [site(80), site(150), site(10)];
    const ride = rideOn({ sites, seed: seedFor(3, 3) });
    const from = { x: 0, z: 20 };
    expect(ride.crew.nextStop(from)).toBe(stopOf(ride, 0));
    expect(ride.crew.nextStop({ x: 0, z: 140 })).toBe(stopOf(ride, 1));
    visit(ride, 0);
    // The stop at z = 10 has no way out, and at the first one they got on.
    expect(ride.crew.nextStop(from)).toBe(stopOf(ride, 1));
    visit(ride, 1);
    expect(ride.crew.nextStop({ x: 0, z: 150 })).toBe(stopOf(ride, 0));
  });

  it("is none when nobody waits and nobody rides", { timeout: SLOW }, () => {
    const ride = rideOn({ seed: seedFor(0, 0) });
    expect(ride.crew.nextStop({ x: 0, z: 0 })).toBeUndefined();
  });

  it("a reset empties the bus and the stops, and new people come", { timeout: SLOW }, () => {
    const ride = rideOn();
    const before = ride.ids();
    visit(ride, 0);
    ride.crew.reset();
    expect(ride.ids()).toEqual([]);
    expect(ride.crew.state).toMatchObject({ stage: "driving", aboard: [], doors: 0 });
    ride.run(1);
    expect(ride.ids().length).toBeGreaterThan(0);
    expect(ride.ids().some((id) => before.includes(id))).toBe(false);
  });
});
