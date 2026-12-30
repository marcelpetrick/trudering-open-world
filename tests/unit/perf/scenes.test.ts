// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRoadGraph } from "../../../src/npc/graph";
import { farRoute, pathLength, posesAlong, scenePoses, type DrivePose } from "../../perf/route.ts";
import { posed, RACE_GAP, SCENES, type BenchScene } from "../../perf/scenes.ts";
import { TRIANGLE_LIMITS } from "../../perf/triangleLimits.ts";

const graph = parseRoadGraph(
  JSON.parse(readFileSync("web/public/world/turnerschule/roadgraph.json", "utf8")),
);
const FROM = { x: -83.16, z: -88.89 };

describe("the way of the drives", () => {
  it("leads 2 km along the lanes through new places, the same in every run", () => {
    const path = farRoute(graph, FROM, 2000);
    expect(pathLength(path)).toBeCloseTo(2000, 6);
    expect(farRoute(graph, FROM, 2000)).toEqual(path);
    // It never comes back: no two points far apart on the way are close to each other.
    const poses = posesAlong(path, 100 / 60, 1200);
    const near = poses.some((a, i) =>
      poses.slice(i + 120).some((b) => Math.hypot(a.x - b.x, a.z - b.z) < 3),
    );
    expect(near).toBe(false);
  });

  it("gives a pose per frame at a constant speed, and stays at the end", () => {
    const path = [
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: 1, z: 1 },
    ];
    expect(posesAlong(path, 30, 5)).toEqual([
      { x: 0, z: 0, heading: 0, speed: 30 },
      { x: 0, z: 0.5, heading: 0, speed: 30 },
      { x: 0, z: 1, heading: Math.PI / 2, speed: 30 },
      { x: 0.5, z: 1, heading: Math.PI / 2, speed: 30 },
      { x: 1, z: 1, heading: Math.PI / 2, speed: 30 },
    ]);
  });

  it("starts a drive at the red car, one pose per frame, and has none for other scenes", () => {
    const poses = scenePoses(graph, { drive: { kmh: 36 }, frames: 120 });
    expect(poses).toHaveLength(120);
    expect(poses).toEqual(posesAlong(farRoute(graph, FROM, 25), 10, 120));
    expect(scenePoses(graph, { frames: 120 })).toEqual([]);
  });

  it("fails when no way is long enough", () => {
    expect(() => farRoute(graph, FROM, 1e6)).toThrow("No way of 1000000 m");
  });
});

describe("the scenes", () => {
  it("cover what the owner asked for, with fixed frames and events in order", () => {
    expect(SCENES.map(({ name }) => name)).toEqual([
      "start",
      "drive50",
      "drive120",
      "junction",
      "police",
      "tenCars",
      "planeLow",
      "planeHigh",
      "forest",
      "crash",
      "menus",
      "tank",
      "lawn",
      "race",
      "raceNight",
    ]);
    for (const { name, frames, events } of SCENES) {
      expect(frames, name).toBeGreaterThanOrEqual(600);
      expect(frames, name).toBeLessThanOrEqual(3600);
      const at = events.map((event) => event.at);
      expect(at, name).toEqual([...at].sort((a, b) => a - b));
      expect(at.at(-1) ?? 0, name).toBeLessThan(frames);
    }
    expect(SCENES.filter(({ drive }) => drive).map(({ drive }) => drive?.kmh)).toEqual([
      50, 120, 60, 40, 40, 40,
    ]);
  });

  it("play the race for two with two views by day and at night, one racer behind the other", () => {
    const races = SCENES.filter(({ race }) => race);
    expect(races.map(({ name, query }) => [name, query])).toEqual([
      ["race", "race2&time=day"],
      ["raceNight", "race2&time=night"],
    ]);
    for (const scene of races) {
      const poses = scenePoses(graph, posed(scene));
      expect(poses).toHaveLength(scene.frames + RACE_GAP);
      const [behind, ahead] = [poses[0], poses[RACE_GAP]] as [DrivePose, DrivePose];
      expect(Math.hypot(ahead.x - behind.x, ahead.z - behind.z)).toBeGreaterThan(8);
    }
    const [start] = SCENES as [BenchScene];
    expect(posed(start)).toBe(start);
  });

  it("have a triangle limit for a look from the ground, a forest, a drive and a flight", () => {
    expect(Object.keys(TRIANGLE_LIMITS)).toEqual([
      "start",
      "junction",
      "forest",
      "drive50",
      "planeHigh",
    ]);
    const names = SCENES.map(({ name }) => name);
    for (const [name, { frames, triangles }] of Object.entries(TRIANGLE_LIMITS)) {
      expect(names).toContain(name);
      expect(frames, name).toBeGreaterThanOrEqual(60);
      // Below every scene as it was before the squares (REQ-073).
      expect(triangles, name).toBeLessThan(1_170_000);
    }
  });
});
