// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: a rammed traffic car takes over the push of the hit and flies, rolls and rests.
import { describe, expect, it } from "vitest";
import {
  BOOST_FULL_KMH,
  FLIGHT_STEP,
  LIFT_KMH,
  MAX_BOOST,
  MAX_FLIGHT_SECONDS,
  MAX_THROW,
  RESTITUTION,
  SHOVE_KMH,
  SQUEEZE_SECONDS,
  SQUEEZE_SPEED,
  bodyBox,
  bodyHeading,
  boost,
  bottomHeight,
  createBody,
  fromBodyFrame,
  pushBody,
  stepBody,
  toBodyFrame,
  type Body,
  type FlightEvent,
  type FlightWorld,
  type PostHit,
  type PostOutcome,
  type Stop,
} from "../../../src/cars/flight";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { POST_KEEP } from "../../../src/cars/collision";
import { hurt, newDamage } from "../../../src/cars/crashDamage";
import { wreckGrid } from "../../../src/npc/wreckGrid";

const SHAPE = { length: 4.5, width: 1.8, height: 1.45, mass: 1500 };
const flat: FlightWorld = { groundAt: () => 0 };

/** A car standing at the origin, facing +z (heading 0). */
function standing(heading = 0): Body {
  return createBody({ x: 0, z: 0, heading, speed: 0 }, SHAPE, 0);
}

type Side = "side" | "front" | "rear";
/** A centre hit at kmh: the player's car comes from the left side (-x), the back or the front. */
function hit(body: Body, kmh: number, from: Side) {
  const contact = {
    side: { point: [-0.9, 0] as const, normal: [-1, 0] as const },
    front: { point: [0, 2.25] as const, normal: [0, 1] as const },
    rear: { point: [0, -2.25] as const, normal: [0, -1] as const },
  }[from];
  return pushBody(body, { ...contact, closing: kmh / 3.6 });
}

function run(body: Body, world: FlightWorld = flat, seconds = MAX_FLIGHT_SECONDS + 1) {
  const events: FlightEvent[] = [];
  let lowest = Infinity;
  let landed: { x: number; z: number } | undefined;
  for (let t = 0; t < seconds / FLIGHT_STEP && !body.resting; t++) {
    const airborne = bottomHeight(body, world.groundAt) > 0.05;
    events.push(...stepBody(body, world));
    lowest = Math.min(lowest, bottomHeight(body, world.groundAt));
    if (airborne && !landed && bottomHeight(body, world.groundAt) < 0.02) {
      landed = { x: body.x, z: body.z };
    }
  }
  return { events, lowest, landed };
}

describe("boost on lift and spin (A-36)", () => {
  it("is 1 up to 60 km/h, grows to 1.8 at 150 km/h and stays there", () => {
    expect(boost(30)).toBe(1);
    expect(boost(LIFT_KMH)).toBe(1);
    expect(boost(105)).toBeCloseTo(1.4, 12);
    expect(boost(BOOST_FULL_KMH)).toBeCloseTo(MAX_BOOST, 12);
    expect(boost(200)).toBe(MAX_BOOST);
  });
});

describe("the push of the hit", () => {
  for (const kmh of [10, 30, 60, 120]) {
    for (const from of ["side", "front", "rear"] as const) {
      it(`takes over ${(1 + RESTITUTION) / 2} of the closing speed at ${kmh} km/h from the ${from}`, () => {
        const body = standing();
        const impulse = hit(body, kmh, from);
        const share = ((1 + RESTITUTION) / 2) * (kmh / 3.6);
        expect(impulse).toBeCloseTo(share, 12);
        const along = { side: [1, 0], front: [0, -1], rear: [0, 1] }[from];
        const lifted = from === "side" && kmh >= LIFT_KMH;
        // The cap of A-36 lowers a lifted throw a little, along the same direction.
        const kept = Math.hypot(body.vx, body.vz) / share;
        expect(kept).toBeLessThanOrEqual(1 + 1e-12);
        expect(kept).toBeGreaterThan(lifted ? 0.8 : 1 - 1e-12);
        expect(body.vx).toBeCloseTo((along[0] ?? 0) * share * kept, 12);
        expect(body.vz).toBeCloseTo((along[1] ?? 0) * share * kept, 12);
        expect(body.wy).toBe(0);
        expect(body.vy > 0).toBe(lifted);
        expect(Math.abs(body.wz) > 0).toBe(lifted);
        expect(body.resting).toBe(false);
      });
    }
  }

  it("ignores a contact that does not close in", () => {
    const body = standing();
    expect(pushBody(body, { point: [-0.9, 0], normal: [-1, 0], closing: 0 })).toBe(0);
    expect([body.vx, body.vy, body.vz, body.wy]).toEqual([0, 0, 0, 0]);
  });

  it("adds the push to the car's own velocity", () => {
    const body = createBody({ x: 0, z: 0, heading: 0, speed: 10 }, SHAPE, 0);
    expect(body.vz).toBeCloseTo(10, 12);
    hit(body, 20, "side");
    expect(body.vz).toBeCloseTo(10, 12);
    expect(body.vx).toBeCloseTo(0.65 * (20 / 3.6), 12);
  });

  it("adds lift to a falling car without capping a throw that is still descending", () => {
    const body = standing();
    body.vy = -20;
    expect(hit(body, 72, "side")).toBe(13);
    expect(body.vx).toBe(13);
    expect(body.vy).toBeCloseTo(-15.684, 12);
  });
});

describe("spin", () => {
  /** A hit 1.5 m ahead of or behind the centre, pushing towards +x. */
  function offset(kmh: number, along: number) {
    const body = standing();
    pushBody(body, { point: [-0.9, along], normal: [-1, 0], closing: kmh / 3.6 });
    return body;
  }

  it("turns the front away from a hit ahead of the centre, the rear away from one behind", () => {
    const front = offset(40, 1.5);
    const rear = offset(40, -1.5);
    expect(front.wy).toBeGreaterThan(0);
    expect(rear.wy).toBeCloseTo(-front.wy, 12);
    for (let t = 0; t < 20; t++) {
      stepBody(front, flat);
      stepBody(rear, flat);
    }
    // Heading grows towards +x: the front swings away from the player's car.
    expect(bodyHeading(front)).toBeGreaterThan(0.1);
    expect(bodyHeading(rear)).toBeLessThan(-0.1);
  });

  it("turns a little below 30 km/h and spins from 30 km/h", () => {
    const shove = offset(SHOVE_KMH - 0.1, 1.5).wy;
    const slide = offset(SHOVE_KMH, 1.5).wy;
    expect(shove).toBeGreaterThan(0);
    expect(slide / shove).toBeGreaterThan(2.5);
  });

  it("spins harder with the boost above 60 km/h, up to 8 rad/s", () => {
    // Per km/h of the hit, the spin at 70 km/h is boost(70) times the spin at 60 km/h.
    const at60 = offset(LIFT_KMH, 1.5).wy / LIFT_KMH;
    const at70 = offset(70, 1.5).wy / 70;
    expect(at70 / at60).toBeCloseTo(boost(70), 9);
    expect(offset(200, 2.2).wy).toBe(8);
  });
});

describe("lift (side hits of 60 km/h or more)", () => {
  it("leaves a car hit at 59.9 km/h on the ground and lifts one hit at 60 km/h", () => {
    const low = standing();
    hit(low, LIFT_KMH - 0.1, "side");
    const lowFlight = run(low);
    expect(low.vy).toBe(0);
    expect(low.peak).toBeLessThan(0.05);
    expect(low.face).toBe("wheels");
    const high = standing();
    hit(high, LIFT_KMH, "side");
    run(high);
    expect(high.peak).toBeGreaterThan(0.2);
    expect(lowFlight.lowest).toBeGreaterThan(-0.05);
  });

  it("never lifts a front or rear hit", () => {
    for (const from of ["front", "rear"] as const) {
      const body = standing();
      hit(body, 150, from);
      run(body);
      expect(body.peak).toBeLessThan(0.05);
    }
  });

  it("rolls the car over away from the player's car at 120 km/h", () => {
    const body = standing();
    hit(body, 120, "side");
    // The top moves towards +x, away from the hit: a turn about -z.
    expect(body.wz).toBeLessThan(0);
    const { events } = run(body);
    expect(body.peak).toBeGreaterThan(1);
    expect(events.some(({ kind }) => kind === "scrape")).toBe(true);
    expect(events.some(({ kind }) => kind === "ground")).toBe(true);
  });
});

describe("rest on the ground", () => {
  it("comes to rest on the ground, never below it, for a sweep of hits", () => {
    const far: number[] = [];
    const landings: number[] = [];
    for (const kmh of [15, 30, 45, 60, 80, 100, 120, 150, 200]) {
      for (const along of [-1.8, -0.6, 0, 0.9, 2]) {
        for (const angle of [0, 0.4, -0.7, 1.2]) {
          const body = standing(angle);
          pushBody(body, {
            point: [-0.9, along],
            normal: [-Math.cos(angle * 0.5), Math.sin(angle * 0.5)],
            closing: kmh / 3.6,
          });
          const { lowest, landed } = run(body);
          expect(body.resting).toBe(true);
          expect(body.time).toBeLessThanOrEqual(MAX_FLIGHT_SECONDS + 1e-9);
          expect(lowest).toBeGreaterThan(-0.06);
          expect(Math.abs(bottomHeight(body, flat.groundAt))).toBeLessThan(1e-9);
          expect([body.vx, body.vy, body.vz, body.wx, body.wy, body.wz]).toEqual([
            0, 0, 0, 0, 0, 0,
          ]);
          if (landed) expect(Math.hypot(landed.x, landed.z)).toBeLessThanOrEqual(MAX_THROW);
          if (along === 0 && angle === 0) {
            far.push(Math.hypot(body.x, body.z));
            if (landed) landings.push(Math.hypot(landed.x, landed.z));
          }
        }
      }
    }
    // The faster the hit, the farther it goes: to its rest up to 120 km/h, and to its first
    // landing for every lifting hit (a tumble after it is not monotonic).
    expect(far).toHaveLength(9);
    for (let i = 1; i < 7; i++) expect(far[i]).toBeGreaterThan(far[i - 1] ?? 0);
    expect(landings).toHaveLength(6);
    for (let i = 1; i < 6; i++) expect(landings[i]).toBeGreaterThan(landings[i - 1] ?? 0);
  });

  it("rests on sloping ground without sinking into it", () => {
    const slope: FlightWorld = { groundAt: (x, z) => 0.08 * x + 0.03 * z };
    const body = createBody({ x: 0, z: 0, heading: 0, speed: 0 }, SHAPE, 0);
    hit(body, 100, "side");
    const { lowest } = run(body, slope);
    expect(body.resting).toBe(true);
    expect(lowest).toBeGreaterThan(-0.06);
  });

  it("names the face it lies on: wheels, side or roof", () => {
    const lie = (qx: number, qz: number, qw: number) => {
      const body = standing();
      Object.assign(body, { y: 1, qx, qy: 0, qz, qw });
      run(body);
      return body;
    };
    expect(lie(0, 0, 1).face).toBe("wheels");
    const side = lie(0, Math.SQRT1_2, Math.SQRT1_2);
    expect(side.face).toBe("side");
    expect(side.y).toBeCloseTo(0.9, 9);
    const roof = lie(0, 1, 0);
    expect(roof.face).toBe("roof");
    expect(roof.y).toBeCloseTo(0.725, 9);
  });

  it("reports a vertical drop onto one roof corner as a landing without a scrape", () => {
    const body = standing();
    Object.assign(body, { qz: 1, qw: 0, vy: -2 });
    const events = stepBody(body, { groundAt: (x, z) => (x > 0 && z < 0 ? 0 : -1) });
    expect(events).toEqual([
      { kind: "ground", x: 0.9, y: 0, z: -2.25, speed: 2 + 9.81 * FLIGHT_STEP },
    ]);
  });

  it("stops after MAX_FLIGHT_SECONDS even if it never settles", () => {
    const body = standing();
    const restless: FlightWorld = { groundAt: () => 0 };
    // Kept hopping: an endless push from below never lets it slow down on the ground.
    for (let t = 0; t < (MAX_FLIGHT_SECONDS + 1) / FLIGHT_STEP && !body.resting; t++) {
      body.vy = 3;
      stepBody(body, restless);
    }
    expect(body.resting).toBe(true);
    expect(body.time).toBeCloseTo(MAX_FLIGHT_SECONDS, 6);
  });

  it("does nothing once it rests", () => {
    const body = standing();
    run(body);
    const before = { ...body };
    expect(stepBody(body, flat)).toEqual([]);
    expect(body).toEqual(before);
  });
});

describe("walls", () => {
  /** A wall along z = 6 (a house front): the footprint may not cross it. */
  const wall: FlightWorld = {
    groundAt: () => 0,
    wall(_from, to) {
      const reach = Math.abs(Math.sin(to.heading)) * 2.25 + Math.abs(Math.cos(to.heading)) * 0.9;
      if (to.z + reach <= 6) return undefined;
      return { x: to.x, z: 6 - reach - 1e-6, normal: [0, -1] };
    },
  };

  it("stops at a wall and bounces back a little", () => {
    const body = standing(Math.PI / 2);
    pushBody(body, { point: [0, -0.9], normal: [0, -1], closing: 90 / 3.6 });
    const knocks: PostHit[] = [];
    const { events } = run(body, { ...wall, knock: (hit) => (knocks.push(hit), "broken") });
    // A wall is no post: nothing is knocked over.
    expect(knocks).toEqual([]);
    const hits = events.filter(({ kind }) => kind === "wall");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.speed).toBeGreaterThan(10);
    expect(body.resting).toBe(true);
    expect(body.z).toBeLessThan(6);
  });

  /** A step into a wall at 4 m/s; the car is turned by `heading` and stopped 0.1 m before 6 m. */
  function touch(heading: number, change: Partial<Stop>, speed = 4) {
    const body = standing(heading);
    Object.assign(body, { y: 3, vz: speed });
    const stop = { x: 0.25, z: 3.5, normal: [0, -1], ...change } as const;
    const events = stepBody(body, { ...flat, wall: () => stop });
    return { body, events };
  }

  it("reports a hit at the point of contact and at the height of a bumper (REQ-068)", () => {
    const { body, events } = touch(0, { point: [0.7, 5.75] });
    expect(events).toEqual([
      { kind: "wall", x: 0.7, y: body.y - 1.45 / 2 + 0.55, z: 5.75, speed: 4, normal: [0, -1] },
    ]);
    // It moves away again, a little slower.
    expect(body.vz).toBeCloseTo(-0.8, 12);
    // At a post without `knock` the contact is the post.
    expect(touch(0, { post: [-0.3, 5.75] }).events).toMatchObject([{ x: -0.3, z: 5.75 }]);
  });

  it("reports a hit at the edge of the car when the wall names no point", () => {
    expect(touch(0, {}).events).toMatchObject([{ x: 0.25, z: 3.5 + 2.25 }]);
    const [side] = touch(Math.PI / 2, {}).events;
    expect(side?.x).toBeCloseTo(0.25, 12);
    expect(side?.z).toBeCloseTo(3.5 + 0.9, 12);
  });

  it("reports no wall hit below 1.5 m/s, but still stops there (REQ-068)", () => {
    expect(touch(0, {}, 1.5).events).toHaveLength(1);
    const { body, events } = touch(0, {}, 1.49);
    expect(events).toEqual([]);
    expect([body.x, body.z]).toEqual([0.25, 3.5]);
    expect(body.vz).toBeCloseTo(-0.2 * 1.49, 12);
  });

  /** The front of a house at z = 6, in the grid that the game uses. */
  const house = () => {
    const grid = createCarCollisionGrid([
      [
        [-30, 6],
        [30, 6],
        [30, 20],
        [-30, 20],
      ],
    ]);
    return {
      ...flat,
      wall: wreckGrid(
        () => grid,
        () => undefined,
      ),
    };
  };

  it("breaks both front lamps and tears the bumper off at a house at 60 km/h (REQ-068)", () => {
    const body = createBody({ x: 0, z: 0, heading: 0, speed: 60 / 3.6 }, SHAPE, 0);
    const damage = newDamage();
    for (const { kind, x, y, z, speed } of run(body, house()).events) {
      if (kind !== "wall") continue;
      const [across, , along] = toBodyFrame(body, x, y, z);
      hurt(damage, { x: across, z: along, kmh: speed * 3.6 }, body);
    }
    expect(damage.lamps).toEqual([true, true, false, false]);
    expect(damage.bumpers).toEqual(["lost", "on"]);
    expect(damage.steam).toBeGreaterThan(0);
  });

  it("reports at most one hit of a car that is pressed against a house for 4 s (REQ-068)", () => {
    const body = createBody({ x: 0, z: 3, heading: 0, speed: 5 }, SHAPE, 0);
    const events: FlightEvent[] = [];
    let touching = 0;
    for (let step = 0; step < 240; step++) {
      Object.assign(body, { vz: Math.max(body.vz, 0.6), pressed: 0.25, resting: false, still: 0 });
      const { z } = body;
      events.push(...stepBody(body, house()));
      if (body.z - z < 0.005) touching++;
    }
    expect(touching).toBeGreaterThan(200);
    expect(events.filter(({ kind }) => kind === "wall")).toHaveLength(1);
  });

  it("clears an overlap while moving away without recording a wall hit", () => {
    const body = standing();
    Object.assign(body, { y: 10, vz: -2 });
    const events = stepBody(body, {
      ...flat,
      wall: () => ({ x: 0, z: -1, normal: [0, -1] }),
    });
    expect(events).toEqual([]);
    expect([body.x, body.z, body.vx, body.vz]).toEqual([0, -1, 0, -2]);
  });
});

describe("posts (REQ-041, A-38)", () => {
  /**
   * A post at z = 6 in the path of a car pushed sideways along +z. It answers each hit with
   * `outcome`; a broken post leaves the way unless `stays` is set.
   */
  function postWorld(outcome: PostOutcome, stays = false) {
    let upright = true;
    const hits: { hit: PostHit; vx: number; vz: number }[] = [];
    let body: Body | undefined;
    const world: FlightWorld = {
      groundAt: () => 0,
      wall(_from, to) {
        const reach = Math.abs(Math.sin(to.heading)) * 2.25 + Math.abs(Math.cos(to.heading)) * 0.9;
        if (!upright || to.z + reach <= 6) return undefined;
        return { x: to.x, z: 6 - reach - 1e-6, normal: [0, -1], post: [to.x, 6] };
      },
      knock(hit) {
        hits.push({ hit, vx: body?.vx ?? NaN, vz: body?.vz ?? NaN });
        if (outcome === "broken" && !stays) upright = false;
        return outcome;
      },
    };
    const thrown = (kmh: number) => {
      body = standing(Math.PI / 2);
      pushBody(body, { point: [0, -0.9], normal: [0, -1], closing: kmh / 3.6 });
      return body;
    };
    return { world, hits, thrown };
  }

  it("gives the post the speed into it, the normal and the direction of travel", () => {
    const { world, hits, thrown } = postWorld("bent");
    run(thrown(90), world);
    expect(hits).toHaveLength(1);
    const [{ hit, vx, vz }] = hits as [(typeof hits)[number]];
    expect(hit.speed).toBe(vz);
    expect(hit.speed).toBeGreaterThan(10);
    expect(hit.normal).toEqual([0, -1]);
    expect(hit.point[1]).toBe(6);
    expect(hit.travel[0]).toBeCloseTo(vx / Math.hypot(vx, vz), 12);
    expect(hit.travel[1]).toBeCloseTo(vz / Math.hypot(vx, vz), 12);
  });

  it("stops at a post that stands or only bends, as at a wall, and hits it once", () => {
    for (const outcome of ["none", "bent"] as const) {
      const { world, hits, thrown } = postWorld(outcome);
      const body = thrown(90);
      const { events } = run(body, world);
      expect(hits).toHaveLength(1);
      expect(events.filter(({ kind }) => kind === "wall")).toHaveLength(1);
      expect(body.resting).toBe(true);
      expect(body.z).toBeLessThan(6);
    }
  });

  it("goes on through a broken post with the share of its speed a car keeps at a post", () => {
    const { world, hits, thrown } = postWorld("broken");
    const body = thrown(90);
    let events: FlightEvent[] = [];
    for (let t = 0; t < 120 && hits.length === 0; t++) events = stepBody(body, world);
    const [{ hit, vx, vz }] = hits as [(typeof hits)[number]];
    expect(body.vx).toBeCloseTo(POST_KEEP * vx, 12);
    expect(body.vz).toBeCloseTo(POST_KEEP * vz, 12);
    expect(events.filter(({ kind }) => kind === "wall")).toEqual([
      { kind: "wall", x: hit.point[0], y: body.y, z: 6, speed: hit.speed, normal: [0, -1] },
    ]);
    run(body, world);
    expect(hits).toHaveLength(1);
    expect(body.z).toBeGreaterThan(6 + 2.25);
  });

  it("stops at a broken post that still stands in the way, and at any post without knock", () => {
    const stays = postWorld("broken", true);
    const body = stays.thrown(90);
    run(body, stays.world);
    expect(stays.hits).toHaveLength(1);
    expect(body.z).toBeLessThan(6);
    const plain = postWorld("broken");
    const other = plain.thrown(90);
    const { groundAt, wall } = plain.world;
    const withoutKnock: FlightWorld = wall ? { groundAt, wall } : { groundAt };
    const { events } = run(other, withoutKnock);
    expect(events.filter(({ kind }) => kind === "wall")).toHaveLength(1);
    expect(other.z).toBeLessThan(6);
  });
});

describe("the frame of the body", () => {
  it("turns points into the body frame and back", () => {
    const body = standing(0.7);
    hit(body, 120, "side");
    for (let t = 0; t < 30; t++) stepBody(body, flat);
    const local = toBodyFrame(body, 1, 2, 3);
    const back = fromBodyFrame(body, ...local);
    expect(back[0]).toBeCloseTo(1, 9);
    expect(back[1]).toBeCloseTo(2, 9);
    expect(back[2]).toBeCloseTo(3, 9);
    const front = fromBodyFrame(standing(Math.PI / 2), 0, 0, 2.25);
    expect(front[0]).toBeCloseTo(2.25, 12);
    expect(front[2]).toBeCloseTo(0, 12);
  });

  it("gives the footprint on the ground: long and narrow upright, wide on its side", () => {
    const upright = bodyBox(standing(0.3));
    expect(upright.heading).toBeCloseTo(0.3, 12);
    expect(upright.halfLength).toBeCloseTo(2.25, 12);
    expect(upright.halfWidth).toBeCloseTo(0.9, 12);
    const onSide = standing();
    Object.assign(onSide, { qx: 0, qy: 0, qz: Math.SQRT1_2, qw: Math.SQRT1_2 });
    expect(bodyBox(onSide).halfWidth).toBeCloseTo(0.725, 12);
    // Nose up: the heading comes from the side axis.
    const noseUp = standing();
    Object.assign(noseUp, { qx: -Math.SQRT1_2, qy: 0, qz: 0, qw: Math.SQRT1_2 });
    expect(bodyHeading(noseUp)).toBeCloseTo(0, 12);
    expect(bodyBox(noseUp).halfLength).toBeCloseTo(0.725, 12);
  });
});

it("gives the same flight for the same input", () => {
  const fly = () => {
    const body = standing(0.2);
    pushBody(body, { point: [-0.9, 0.7], normal: [-1, 0.1], closing: 110 / 3.6 });
    run(body);
    return body;
  };
  expect(fly()).toEqual(fly());
});

it("adds no horizontal friction when a stationary flat body touches the ground", () => {
  const body = createBody({ x: 1, z: 2, heading: 0, speed: 0 }, { ...SHAPE, height: 0 }, 0);
  body.qx = 1;
  body.qw = 0;
  expect(stepBody(body, flat)).toEqual([]);
  expect([body.x, body.z, body.vx, body.vz]).toEqual([1, 2, 0, 0]);
  expect(bottomHeight(body, flat.groundAt)).toBeCloseTo(0, 2);
});

describe("REQ-068 a car that a vehicle presses along", () => {
  /** How far a car slides sideways from 2 m/s, on its wheels or on its side. */
  function slide(pressed: number, roll = 0) {
    const body = standing();
    Object.assign(body, { qz: Math.sin(roll / 2), qw: Math.cos(roll / 2), vx: 2, pressed });
    body.y -= bottomHeight(body, flat.groundAt);
    for (let t = 0; t < 0.25; t += FLIGHT_STEP) stepBody(body, flat);
    return body;
  }

  it("rolls and slides easily for as long as it is pressed, also on its side", () => {
    expect(slide(1).vx).toBeGreaterThan(1.4);
    expect(slide(0).vx).toBeLessThan(0.8);
    expect(slide(1, Math.PI / 2).vx).toBeGreaterThan(slide(0, Math.PI / 2).vx + 0.4);
    expect(slide(0.1).pressed).toBe(0);
  });

  /** A car pressed at 0.5 m/s against a thing at x = 0.05; counts the strikes and their speeds. */
  function against(pressed: boolean, holds: boolean) {
    const speeds: number[] = [];
    let there = true;
    const wall: FlightWorld["wall"] = (_, { x, z }) =>
      there && x > 0.05
        ? {
            ...{ x: 0.05, z, normal: [-1, 0], point: [0.95, z] },
            strike: (_body, speed) => {
              speeds.push(speed);
              if (holds || speed < 5) return undefined;
              there = false;
              return { keep: 0.5, impact: speed };
            },
          }
        : undefined;
    const body = standing();
    const events: FlightEvent[] = [];
    for (let t = 0; t < 1.2; t += FLIGHT_STEP) {
      Object.assign(body, { vx: 0.5, resting: false, still: 0, pressed: pressed ? 0.25 : 0 });
      events.push(...stepBody(body, { ...flat, wall }));
    }
    return { body, speeds, events, there };
  }

  it("breaks what it is pressed against after half a second, as at 26 km/h", () => {
    const { speeds, there, body } = against(true, false);
    expect(there).toBe(false);
    expect(speeds.at(-1)).toBe(SQUEEZE_SPEED);
    // Touched after 0.1 s, then half a second of slow strikes.
    const slow = speeds.filter((speed) => speed < 1).length;
    expect(slow).toBeGreaterThanOrEqual(SQUEEZE_SECONDS / FLIGHT_STEP - 1);
    expect(slow).toBeLessThanOrEqual(SQUEEZE_SECONDS / FLIGHT_STEP + 1);
    expect(body.x).toBeGreaterThan(0.2);
  });

  it("does not break it without a vehicle behind it, and tries again at a thing that holds", () => {
    const free = against(false, false);
    expect(free.there).toBe(true);
    expect(Math.max(...free.speeds)).toBeLessThan(1);
    const wall = against(true, true);
    expect(wall.speeds.filter((speed) => speed === SQUEEZE_SPEED)).toHaveLength(2);
    expect(wall.body.x).toBeLessThanOrEqual(0.05);
  });

  it("breaks at most three things in one step, and then stops at the next", () => {
    let struck = 0;
    const wall: FlightWorld["wall"] = (_, { x, z }) => ({
      ...{ x, z, normal: [-1, 0], point: [x, z] },
      strike: () => {
        struck += 1;
        return { keep: 0.9, impact: 5 };
      },
    });
    const body = standing();
    body.vx = 5;
    const events = stepBody(body, { ...flat, wall });
    expect(struck).toBe(3);
    expect(events.filter(({ kind }) => kind === "wall")).toHaveLength(4);
    expect(body.vx).toBeLessThan(0);
  });
});
