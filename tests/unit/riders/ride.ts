// SPDX-License-Identifier: GPL-3.0-or-later
/** A bus that the tests drive from stop to stop, with its guests around it (REQ-090). */
import { expect } from "vitest";
import { bus as BUS } from "../../../src/car/busSpec";
import type { Box, Velocity } from "../../../src/cars/collision";
import { STEP } from "../../../src/game/walker";
import type { Pose } from "../../../src/npc/graph";
import type { Spot } from "../../../src/police/footpath";
import { createCrew, type CrewView, type CrewWorld } from "../../../src/riders/crew";
import type { ServiceEvent } from "../../../src/riders/service";
import { berthAt, type Berth, type Stop } from "../../../src/riders/stops";

export const boxOfBus = (pose: Pose & { readonly speed: number }): Box & Velocity => ({
  ...pose,
  halfLength: BUS.length / 2,
  halfWidth: BUS.width / 2,
});

export interface Joined {
  readonly id: number;
  readonly look: number;
  readonly edge: number;
  readonly t: number;
  readonly at: Spot;
}

export function createRide(world: Omit<CrewWorld, "newId" | "start">, start: Spot) {
  let id = 1000;
  const crew = createCrew({ ...world, newId: () => id++, start });
  const joined: Joined[] = [];
  const events: ServiceEvent[] = [];
  /** What the tests change; the rest follows from the bus. */
  const now = {
    bus: undefined as (Pose & { readonly speed: number }) | undefined,
    driven: true,
    fire: undefined as Spot | undefined,
    player: start,
    sees: true,
    /** The crowd has room for one more. */
    room: true,
    threats: [] as readonly (Box & Velocity)[],
    traffic: [] as readonly Box[],
  };
  const view = (): CrewView => ({
    ...{ bus: now.bus, driven: now.driven, fire: now.fire, player: now.bus ?? now.player },
    canSee: () => now.sees,
    threats: [...(now.bus ? [boxOfBus(now.bus)] : []), ...now.threats],
    traffic: now.traffic,
    adopt({ id: guest, look, x, z }, edge, t) {
      if (now.room) joined.push({ id: guest, look, edge, t, at: { x, z } });
      return now.room;
    },
  });
  const ids = () => [
    ...crew.guests().map((guest) => guest.id),
    ...crew.seats.flatMap((rider) => rider?.id ?? []),
    ...joined.map((guest) => guest.id),
  ];

  /** One picture with one step. Nobody is in two places at once. */
  function step() {
    crew.think();
    const found = crew.step(view());
    events.push(...found);
    const all = ids();
    expect(new Set(all).size).toBe(all.length);
    return found;
  }
  function run(seconds: number, each: () => void = () => undefined) {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      step();
      each();
    }
  }
  /** Runs until something is true. */
  function until(done: () => boolean, most = 90, each: () => void = () => undefined) {
    for (let i = 0; !done(); i++) {
      if (i > most / STEP) throw new Error("it took too long");
      step();
      each();
    }
  }
  const poseAt = ({ berth }: Stop): Pose => berthAt(berth as Berth);

  return {
    ...{ crew, now, events, joined, ids, step, run, until, view },
    /** Finds the places of all stops. */
    find() {
      while (!crew.ready) crew.think(() => !crew.ready);
    },
    /** Stands with the front door at a stop from now on. */
    stand(stop: Stop) {
      now.bus = { ...poseAt(stop), speed: 0 };
    },
    /** Drives on straight ahead for so many metres. */
    drive(metres: number, speed = 10) {
      const { x, z, heading } = now.bus as Pose;
      const count = Math.ceil(metres / (speed * STEP));
      for (let i = 1; i <= count; i++) {
        const way = (metres * i) / count;
        const [aside, ahead] = [way * Math.sin(heading), way * Math.cos(heading)];
        now.bus = { x: x + aside, z: z + ahead, heading, speed };
        step();
      }
      now.bus = { ...(now.bus as Pose), speed: 0 };
    },
    aboard: () => crew.seats.flatMap((rider) => rider?.id ?? []),
    who: (type: "on" | "off") =>
      events.flatMap((event) => (event.type === type ? [event.rider.id] : [])),
  };
}
export type Ride = ReturnType<typeof createRide>;
