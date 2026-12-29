// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080, REQ-090, REQ-093: the bus and the bicycle load after the start.
import { BoxGeometry, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createLateVehicles,
  type LateCode,
  type LateHandlers,
} from "../../../src/car/lateVehicles";
import { vehicleSpec } from "../../../src/car/spec";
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
  const code = {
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
    bicycle: vi.fn<LateCode["bicycle"]>(() =>
      // eslint-disable-next-line require-yield -- built in one step
      Promise.resolve(function* () {
        built.push("bicycle");
        return asVehicle(fakeVehicle(vehicleSpec("bicycle")));
      }),
    ),
  };
  const missing = vi.fn();
  const handlers = {
    finished: vi.fn<LateHandlers["finished"]>(() => Promise.resolve()),
    sound: vi.fn<LateHandlers["sound"]>(),
    lost: vi.fn<LateHandlers["lost"]>(),
  };
  const late = createLateVehicles(
    { page, part: (...of) => parts.part(...of), missing, code },
    handlers,
  );
  return { page, parts, built, code, missing, freed, ...handlers, late };
}

describe("the vehicles that load after the start (REQ-073)", () => {
  it("knows which vehicles are late, and has none of them at first", () => {
    const { late, code } = scene();
    expect(late.of("hatchback")).toBeUndefined();
    expect(late.of("constructor")).toBeUndefined();
    expect([late.of("bus")?.ready, late.of("bicycle")?.ready]).toEqual([false, false]);
    expect(code.bus).not.toHaveBeenCalled();
  });

  it("builds both ahead, one step for each idle moment", async () => {
    const { late, page, built, finished } = scene();
    const both = late.ahead();
    await settled();
    expect(built).toEqual(["step 1"]);
    expect(page.waiting).toHaveLength(1);
    page.waiting[0]?.();
    await settled();
    expect(built).toEqual(["step 1", "step 2"]);
    expect(late.of("bus")?.ready).toBe(false);
    page.waiting[1]?.();
    await both;
    expect(built).toEqual(["step 1", "step 2", "bicycle"]);
    expect(finished.mock.calls.map(([id, { spec }]) => [id, spec.id])).toEqual([
      ["bus", "bus"],
      ["bicycle", "bicycle"],
    ]);
    expect([late.of("bus")?.ready, late.of("bicycle")?.ready]).toEqual([true, true]);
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

  it("brings the models of the bus and the bicycle in the game", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const { page, parts } = scene();
    const finished = vi.fn<LateHandlers["finished"]>(() => Promise.resolve());
    const late = createLateVehicles(
      { page, part: (...of) => parts.part(...of), missing: vi.fn() },
      { finished, sound: vi.fn(), lost: vi.fn() },
    );
    expect(await late.of("bus")?.get(true)).toBe(true);
    expect(await late.of("bicycle")?.get(true)).toBe(true);
    expect(finished.mock.calls.map(([, { root }]) => root.name)).toEqual(["bus", "bicycle"]);
    // The figure of the player rides only the bicycle.
    expect(finished.mock.calls.map(([, model]) => "mount" in model)).toEqual([false, true]);
    vi.unstubAllGlobals();
  }, 60_000);
});
