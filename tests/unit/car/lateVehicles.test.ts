// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080, REQ-090, REQ-093: the buggy, the tank, the bus and the bicycle load after the start.
import { BoxGeometry, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createLateVehicles,
  type LateCode,
  type LateHandlers,
} from "../../../src/car/lateVehicles";
import { vehicleSpec } from "../../../src/car/spec";
import { allSteps } from "../../../src/car/vehicleModel";
import { createParts } from "../../../src/guard/parts";
import { asVehicle, fakeVehicle } from "../game/flatGame";

/** A page whose idle time comes when the test says so. */
function idlePage() {
  const waiting: (() => void)[] = [];
  return {
    waiting,
    requestIdleCallback: (work: () => void) => waiting.push(work),
    setTimeout: () => 0,
  } as unknown as Window & { readonly waiting: (() => void)[] };
}
/** Lets everything that waits in the page go on. */
const settled = () => new Promise((done) => setTimeout(done, 5));

function scene(steps = 3) {
  const page = idlePage();
  const parts = createParts(() => undefined);
  const built: string[] = [];
  const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  const freed = vi.spyOn(mesh.geometry, "dispose");
  const inOneStep = (id: "buggy" | "tank" | "bicycle") =>
    vi.fn<LateCode["bus"]>(() =>
      // eslint-disable-next-line require-yield -- built in one step
      Promise.resolve(function* () {
        built.push(id);
        return asVehicle(fakeVehicle(vehicleSpec(id)));
      }),
    );
  const code = {
    ...{ buggy: inOneStep("buggy"), tank: inOneStep("tank"), bicycle: inOneStep("bicycle") },
    bus: vi.fn<LateCode["bus"]>(() =>
      Promise.resolve(function* () {
        for (let step = 1; step < steps; step++) {
          built.push(`step ${step}`);
          yield;
        }
        const vehicle = asVehicle(fakeVehicle(vehicleSpec("bus")));
        vehicle.root.add(mesh);
        return vehicle;
      }),
    ),
  };
  const missing = vi.fn();
  const handlers = {
    finished: vi.fn<LateHandlers["finished"]>(() => Promise.resolve()),
    sound: vi.fn<LateHandlers["sound"]>(),
    lost: vi.fn<LateHandlers["lost"]>(),
    came: vi.fn<LateHandlers["came"]>(),
  };
  const late = createLateVehicles(
    { page, part: (...of) => parts.part(...of), missing, code },
    handlers,
  );
  return { page, parts, built, code, missing, freed, ...handlers, late };
}

/** In the order in which they load ahead. */
const LATE = ["buggy", "tank", "bus", "bicycle"] as const;

describe("the vehicles that load after the start (REQ-073)", () => {
  it("knows which vehicles are late, and has none of them at first", () => {
    const { late, code } = scene();
    expect(late.of("hatchback")).toBeUndefined();
    expect(late.of("constructor")).toBeUndefined();
    expect(LATE.map((id) => late.of(id)?.ready)).toEqual([false, false, false, false]);
    for (const load of Object.values(code)) expect(load).not.toHaveBeenCalled();
  });

  it("builds all ahead, one step for each idle moment", async () => {
    const { late, page, built, finished } = scene();
    const all = late.ahead();
    await settled();
    expect(built).toEqual(["step 1"]);
    expect(page.waiting).toHaveLength(1);
    page.waiting[0]?.();
    await settled();
    expect(built).toEqual(["step 1", "step 2"]);
    expect(late.of("bus")?.ready).toBe(false);
    page.waiting[1]?.();
    await all;
    expect(built).toEqual(["step 1", "step 2", "bicycle"]);
    expect(finished.mock.calls.map(([id, { spec }]) => [id, spec.id])).toEqual([
      ["bus", "bus"],
      ["bicycle", "bicycle"],
    ]);
    expect(LATE.map((id) => late.of(id)?.ready)).toEqual([true, true, true, true]);
  });

  it("hurries when the player asks, also in the middle of the steps", async () => {
    const { late, page, built, code } = scene();
    void late.ahead();
    await settled();
    expect(built).toEqual(["step 1"]);
    expect(await late.of("bus")?.get(true)).toBe(true);
    // No idle moment came.
    expect(page.waiting).toHaveLength(1);
    expect(built.slice(0, 2)).toEqual(["step 1", "step 2"]);
    expect(code.bus).toHaveBeenCalledOnce();
    expect(await late.of("bus")?.get(true)).toBe(true);
    expect(code.bus).toHaveBeenCalledOnce();
  });

  it("is ready only when its shaders are built", async () => {
    const { late, finished } = scene();
    let shaders: (value?: unknown) => void = () => undefined;
    finished.mockReturnValue(new Promise((done) => (shaders = done)));
    const there = late.of("bus")?.get(true);
    await vi.waitFor(() => {
      expect(finished).toHaveBeenCalledOnce();
    });
    expect(late.of("bus")?.ready).toBe(false);
    shaders();
    expect(await there).toBe(true);
    expect(late.of("bus")?.ready).toBe(true);
  });

  it("says that it did not load, and loads again at the next wish (REQ-080)", async () => {
    const { late, code, missing, parts } = scene();
    code.bus.mockRejectedValueOnce(new Error("offline"));
    expect(await late.of("bus")?.get(true)).toBe(false);
    expect(missing).toHaveBeenCalledExactlyOnceWith("The school bus does not load: offline");
    expect(await late.of("bus")?.get(true)).toBe(true);
    expect(parts.caught).toEqual([]);
  });

  it("is off for the visit when it cannot be built, and the other one still comes", async () => {
    const { late, code, parts, lost, freed } = scene();
    code.bus.mockResolvedValueOnce(() => {
      throw new Error("no paint");
    });
    await late.ahead();
    expect(parts.caught).toEqual([{ part: "school bus", message: "no paint", count: 1 }]);
    expect(lost).toHaveBeenCalledExactlyOnceWith("bus");
    expect(freed).not.toHaveBeenCalled();
    expect(await late.of("bus")?.get(true)).toBe(false);
    expect(code.bus).toHaveBeenCalledOnce();
    expect(late.of("bicycle")?.ready).toBe(true);
  });

  it("is off and frees its model after an error while it drives (REQ-080)", async () => {
    const { late, parts, finished, lost, freed } = scene();
    await late.of("bus")?.get(true);
    const model = finished.mock.calls[0]?.[1];
    if (!model) throw new Error("no model");
    model.repair();
    expect(freed).not.toHaveBeenCalled();
    parts.breakNext("school bus");
    model.repair();
    expect(lost).toHaveBeenCalledExactlyOnceWith("bus");
    expect(freed).toHaveBeenCalledOnce();
    expect(late.of("bus")?.ready).toBe(false);
    expect(await late.of("bus")?.get(true)).toBe(false);
  });

  it("brings the code of the buggy and the tank first, and leaves the steps to the game", async () => {
    const { late, code, came, built, parts } = scene();
    late.soon();
    expect(late.of("tank")?.ready).toBe(false);
    await settled();
    // A choice counts at once from now on.
    expect(LATE.map((id) => late.of(id)?.ready)).toEqual([true, true, false, false]);
    expect(LATE.map((id) => code[id].mock.calls.length)).toEqual([1, 1, 0, 0]);
    expect(built).toEqual([]);
    expect(came.mock.calls.map(([id, build]) => [id, allSteps(build()).spec.id])).toEqual([
      ["buggy", "buggy"],
      ["tank", "tank"],
    ]);
    // It comes once, also when more ask for it.
    late.soon();
    expect(await late.of("buggy")?.get(true)).toBe(true);
    expect(came).toHaveBeenCalledTimes(2);
    expect(code.buggy).toHaveBeenCalledOnce();
    expect(parts.caught).toEqual([]);
  });

  it("loads the code of the tank again at the next wish when it did not come (REQ-080)", async () => {
    const { late, code, missing, came } = scene();
    code.tank.mockRejectedValueOnce(new Error("offline"));
    late.soon();
    await settled();
    expect(missing).toHaveBeenCalledExactlyOnceWith("The tank does not load: offline");
    expect([late.of("buggy")?.ready, late.of("tank")?.ready]).toEqual([true, false]);
    expect(await late.of("tank")?.get(true)).toBe(true);
    expect(came.mock.calls.map(([id]) => id)).toEqual(["buggy", "tank"]);
  });

  it("says that the buggy is not there while it does not load (REQ-080)", async () => {
    const { late, code, came } = scene();
    code.buggy.mockRejectedValue(new Error("offline"));
    expect(await late.of("buggy")?.get(true)).toBe(false);
    expect(came).not.toHaveBeenCalled();
  });

  it("brings the models of all four in the game", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const { page, parts } = scene();
    const finished = vi.fn<LateHandlers["finished"]>(() => Promise.resolve());
    const came = vi.fn<LateHandlers["came"]>();
    const late = createLateVehicles(
      { page, part: (...of) => parts.part(...of), missing: vi.fn() },
      { finished, came, sound: vi.fn(), lost: vi.fn() },
    );
    for (const id of LATE) expect(await late.of(id)?.get(true)).toBe(true);
    const models = [
      ...came.mock.calls.map(([, build]) => allSteps(build())),
      ...finished.mock.calls.map(([, model]) => model),
    ];
    expect(models.map(({ spec }) => spec.id)).toEqual(LATE);
    // The figure of the player rides only the bicycle, and only the tank has a gun.
    const having = (what: string) =>
      models.filter((model) => what in model).map(({ spec }) => spec.id);
    expect([having("mount"), having("muzzle")]).toEqual([["bicycle"], ["tank"]]);
    vi.unstubAllGlobals();
  }, 60_000);
});
