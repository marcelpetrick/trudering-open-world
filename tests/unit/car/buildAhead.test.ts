// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the vehicles that the player has not chosen are built ahead, a small step at a time.
import { BufferGeometry, Mesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { createBuildAhead } from "../../../src/car/buildAhead";
import type { VehicleId } from "../../../src/car/spec";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { buildVehicle, createVehicleModel } from "../../../src/car/vehicles";

// The models have up to 40,000 triangles; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

const partsOf = ({ root }: VehicleModel) => {
  const parts: string[] = [];
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const { attributes } = part.geometry as BufferGeometry;
    parts.push(`${part.name} ${attributes.position?.count}`);
  });
  return parts;
};

describe.each(["buggy", "tank"] as const)("the steps of the %s", (id) => {
  it("give the model that is built at once, in many small parts", () => {
    const steps = buildVehicle(id);
    const work: number[] = [];
    /** The numbers that the geometries of a step write: the work that a frame waits for. */
    const written = vi.spyOn(BufferGeometry.prototype, "setAttribute");
    let step = steps.next();
    for (; ; step = steps.next()) {
      work.push(
        written.mock.calls.reduce((sum, [, { array }]) => sum + (array as Float32Array).length, 0),
      );
      written.mockClear();
      if (step.done) break;
    }
    written.mockRestore();
    const total = work.reduce((sum, part) => sum + part, 0);
    expect(Math.max(...work) / total).toBeLessThan(0.3);
    expect(partsOf(step.value)).toEqual(partsOf(createVehicleModel(id)));
  });
});

it("names a late vehicle that somebody wants to build before its file is here (REQ-080)", () => {
  expect(() => buildVehicle("bus")).toThrow('The vehicle "bus" has not loaded');
});

describe("createBuildAhead", () => {
  /** Stand-ins for the vehicles: three steps each. */
  function setup() {
    const steps: string[] = [];
    const build = vi.fn(function* (id: VehicleId): Generator<undefined, VehicleModel> {
      steps.push(`${id} 1`);
      yield;
      steps.push(`${id} 2`);
      yield;
      steps.push(`${id} 3`);
      return { id } as unknown as VehicleModel;
    });
    const finished = vi.fn<(model: VehicleModel) => void>();
    const ahead = createBuildAhead(["buggy", "tank"], build, finished);
    return { ahead, steps, finished, build };
  }

  it("does one step per call, one vehicle after the other, and then nothing", () => {
    const { ahead, steps, finished } = setup();
    expect(steps).toEqual([]);
    for (let call = 1; call <= 6; call++) {
      ahead.step();
      expect(steps).toHaveLength(call);
      expect(finished).toHaveBeenCalledTimes(Math.floor(call / 3));
    }
    expect(steps).toEqual(["buggy 1", "buggy 2", "buggy 3", "tank 1", "tank 2", "tank 3"]);
    ahead.step();
    expect(steps).toHaveLength(6);
    expect(finished.mock.calls).toEqual([[{ id: "buggy" }], [{ id: "tank" }]]);
  });

  it("hands over a finished vehicle, and finishes at once what the player chooses early", () => {
    const { ahead, steps, build, finished } = setup();
    ahead.step();
    expect(ahead.take("buggy")).toEqual({ id: "buggy" });
    expect(steps).toEqual(["buggy 1", "buggy 2", "buggy 3"]);
    expect(finished).toHaveBeenCalledTimes(1);
    const buggy = ahead.take("buggy");
    expect(ahead.take("buggy")).toBe(buggy);
    // One that is not in the list is made when it is asked for.
    expect(ahead.take("hatchback")).toEqual({ id: "hatchback" });
    ahead.step();
    expect(steps.at(-1)).toBe("tank 1");
    expect(build).toHaveBeenCalledTimes(3);
  });

  it("goes on with one whose code has come later (REQ-073)", () => {
    const { ahead, steps } = setup();
    for (let call = 1; call <= 7; call++) ahead.step();
    ahead.add("hatchback");
    for (let call = 1; call <= 4; call++) ahead.step();
    expect(steps.slice(6)).toEqual(["hatchback 1", "hatchback 2", "hatchback 3"]);
  });
});
