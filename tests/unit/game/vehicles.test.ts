// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the step of the city around the vehicles runs once, whatever the number of players, and
// asks each driving in the same order.
import { describe, expect, it, vi } from "vitest";
import { createBody } from "../../../src/cars/flight";
import {
  createVehicles,
  type Driver,
  type VehiclesGame,
  type VehiclesOptions,
} from "../../../src/game/vehicles";
import { STEP } from "../../../src/game/walker";

const SEDAN = { length: 4, width: 1.8, height: 1.4, mass: 1200 };
type Crash = (event: { detail: unknown }) => void;

function setup() {
  const order: string[] = [];
  const note = (name: string) => vi.fn<(...given: unknown[]) => void>(() => void order.push(name));
  let crash: Crash = () => undefined;
  const driver = (id: number) => {
    const hitTraffic = vi.fn();
    const driving = {
      ...{ id, play: {}, events: { hitTraffic }, hull: { x: id }, meet: note(`meet ${id}`) },
      drag: vi.fn(() => {
        order.push(`drag ${id}`);
        return [id];
      }),
      ...{ ride: note(`ride ${id}`), track: note(`track ${id}`), stand: note(`stand ${id}`) },
    };
    return Object.assign(driving, { as: driving as unknown as Driver });
  };
  const places: unknown[] = [];
  const wrecks: unknown[] = [];
  const parts = {
    page: { addEventListener: (_name: string, listener: Crash) => (crash = listener) },
    police: { step: note("police"), patrol: { places } },
    ...{ breaking: { step: note("breaking") }, panelDebris: { step: note("debris") } },
    ...{ scrape: { step: note("scrape") }, stunts: { step: note("marks"), follow: vi.fn() } },
    profile: undefined,
  };
  const game = {
    world: { heightAt: () => 0 },
    npcs: { of: (read: (all: unknown) => unknown[]) => read({ simulation: { wrecks } }) },
  };
  const vehicles = createVehicles(
    game as unknown as VehiclesGame,
    parts as unknown as VehiclesOptions,
  );
  const take = () => order.splice(0);
  return {
    ...{ ...parts, vehicles, driver, take, note, places, wrecks },
    crash: (detail: unknown) => {
      crash({ detail });
    },
  };
}

describe("the step of the city around the vehicles", () => {
  it("runs once for two players, after both have moved, and asks them in their order", () => {
    const all = setup();
    const [red, blue] = [all.driver(0), all.driver(1)];
    all.vehicles.join(red.as);
    all.vehicles.join(blue.as);
    const contacts = all.note("contacts");
    all.vehicles.meet(contacts);
    all.vehicles.step({ steps: 1 });
    expect(all.take()).toEqual([
      ...["debris", "drag 0", "drag 1", "scrape", "meet 0", "meet 1", "contacts"],
      ...["ride 0", "ride 1", "breaking", "track 0", "track 1", "marks", "police"],
      ...["stand 0", "stand 1"],
    ]);
    expect(contacts).toHaveBeenCalledExactlyOnceWith([red.as, blue.as]);
    expect(all.breaking.step).toHaveBeenCalledExactlyOnceWith(STEP, { x: 0 }, { x: 1 });
    expect(all.scrape.step).toHaveBeenCalledExactlyOnceWith(STEP, [0], [1]);
    expect(all.stunts.step).toHaveBeenCalledExactlyOnceWith(STEP);
    expect(blue.stand).toHaveBeenCalledExactlyOnceWith({ steps: 1 });
  });

  it("only shows the vehicles without a step", () => {
    const all = setup();
    all.vehicles.join(all.driver(0).as);
    all.vehicles.step({ steps: 0 });
    expect(all.take()).toEqual(["stand 0"]);
  });

  it("needs no contacts for one player", () => {
    const all = setup();
    all.vehicles.join(all.driver(0).as);
    all.vehicles.step({ steps: 1 });
    expect(all.take()).toContain("police");
  });
});

describe("a crash with the traffic", () => {
  it("hurts who meets the traffic at that moment, and else the first player", () => {
    const all = setup();
    // Nobody is there yet.
    all.crash("early");
    const [red, blue] = [all.driver(0), all.driver(1)];
    all.vehicles.join(red.as);
    all.vehicles.join(blue.as);
    blue.meet.mockImplementation(() => {
      all.crash("in the step");
    });
    all.vehicles.step({ steps: 1 });
    expect(red.events.hitTraffic).not.toHaveBeenCalled();
    expect(blue.events.hitTraffic).toHaveBeenCalledExactlyOnceWith("in the step");
    all.crash("later");
    expect(red.events.hitTraffic).toHaveBeenCalledExactlyOnceWith("later");
    expect(blue.events.hitTraffic).toHaveBeenCalledOnce();
  });
});

describe("the tracks of others (REQ-081)", () => {
  it("are those of a police car and of a hit car on its wheels, each once in a step", () => {
    const all = setup();
    all.vehicles.join(all.driver(0).as);
    all.vehicles.join(all.driver(1).as);
    const pose = { x: 1, z: 2, heading: 3 };
    all.places.push(undefined, pose);
    const at = { x: 5, z: 6, heading: 0, speed: 2 };
    const body = { ...createBody(at, SEDAN, 0), vx: 0, vz: 2, face: "wheels" };
    all.wrecks.push({ id: 4, body }, { id: 5, body: { ...body, vz: 0.3 } });
    all.vehicles.step({ steps: 1 });
    expect(all.stunts.follow.mock.calls).toEqual([
      [1, pose],
      [14, { x: 5, z: 6, heading: 0 }],
    ]);
  });
});
