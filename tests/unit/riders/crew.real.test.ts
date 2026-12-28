// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090, CR-13 on the shipped map: one bus serves all stops one after the other. At each one the
// riders get off and walk to the paths, and those who wait get on.
import { expect, it } from "vitest";
import { createClosedPaths } from "../../../src/npc/dogWalkers";
import { apart } from "../../../src/police/footpath";
import { PLACES } from "../../../src/riders/places";
import { SERVICE } from "../../../src/riders/service";
import { loadRealStops } from "./realStops";
import { createRide } from "./ride";

const { world, stops, start, fenceBetween } = loadRealStops();

it("people ride from stop to stop on the whole map", { timeout: 240_000 }, () => {
  const ride = createRide({ ...world, stops, seed: 1 }, start);
  ride.now.sees = false;
  ride.find();
  const { crew } = ride;
  const visited = { open: 0, shut: 0, on: 0, off: 0 };
  /** Nobody walks on the carriageway or into something, at a door or on the way to the paths. */
  let steps = 0;
  const looks = (name: string) => () => {
    if (steps++ % 10 !== 0 || !ride.now.bus) return;
    for (const { x, z, pace } of crew.guests()) {
      if (pace === 0 || apart({ x, z }, ride.now.bus) > 60) continue;
      expect(world.free(x, z, 0.1), `${name}: something is at ${x}, ${z}`).toBe(true);
    }
  };
  stops.forEach((stop, index) => {
    if (!stop.berth) return;
    const name = `stop ${index}`;
    const before = ride.aboard();
    ride.events.length = 0;
    ride.stand(stop);
    ride.run(0.5);
    const waiting = crew.waiting.find((group) => group.stop === index)?.ids ?? [];
    const { wanted, stage } = crew.state;
    if (!wanted && stage === "driving") {
      ride.run(3);
      expect(ride.events, name).toEqual([]);
      expect(ride.aboard(), name).toEqual(before);
      if (before.length > 0) visited.shut += 1;
      return;
    }
    ride.until(() => crew.state.stage === "served", 120, looks(name));
    ride.run(1);
    visited.open += 1;
    // Riders from elsewhere get off, and all who wait get on.
    expect([...ride.who("off")].sort(), name).toEqual([...before].sort());
    expect([...ride.who("on")].sort(), name).toEqual([...waiting].sort());
    expect([...ride.aboard()].sort(), name).toEqual([...waiting].sort());
    expect(waiting.length, name).toBeLessThanOrEqual(SERVICE.seats);
    visited.on += waiting.length;
    visited.off += before.length;
    const off = new Set(before);
    ride.until(
      () => before.every((id) => ride.joined.some((one) => one.id === id)),
      90,
      () => {
        looks(name)();
        if (steps % 10 !== 0) return;
        for (const { id, x, z } of crew.guests())
          if (off.has(id) && apart({ x, z }, ride.now.bus ?? stop) > 8)
            expect(world.surfaceAt(x, z), `${name}: ${x}, ${z}`).not.toBe("carriageway");
      },
    );
  });
  // They join the crowd on the path, where a walker would be.
  const { xs, zs, edges } = world.graph.walk;
  for (const { edge, t, at } of ride.joined) {
    const { a, b, length } = edges[edge] as (typeof edges)[number];
    const share = t / length;
    const x = (xs[a] as number) * (1 - share) + (xs[b] as number) * share;
    const z = (zs[a] as number) * (1 - share) + (zs[b] as number) * share;
    expect(apart(at, { x, z })).toBeLessThan(PLACES.walk);
  }
  // CR-09: none of these paths is closed by a fence: the crowd would not take them in there.
  const closed = createClosedPaths(world.graph.walk, fenceBetween);
  expect(ride.joined.filter(({ edge }) => closed(edge, false))).toEqual([]);
  // Seven stops have no way back to the paths, and at some nobody waits for an empty bus.
  expect(visited.shut).toBeGreaterThan(0);
  expect(visited.shut).toBeLessThanOrEqual(7);
  expect(visited.open).toBeGreaterThan(stops.length * 0.7);
  expect(visited.on).toBeGreaterThan(150);
  expect(visited.off).toBeGreaterThan(140);
});
