// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079, REQ-080: the grass near a player loads late, once, and goes after an error.
import { Mesh, Object3D, PerspectiveCamera, Scene } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { GARAGE } from "../../../src/city/garage/site";
import { createParts } from "../../../src/guard/parts";
import { openMeadow } from "../../../src/meadow/open";
import { createMeadowView, type MeadowParts } from "../../../src/views/meadow";
import { fakePlayer, fakeView } from "../game/players";

vi.mock("../../../src/meadow/open", () => ({ openMeadow: vi.fn() }));
beforeEach(() => {
  vi.mocked(openMeadow).mockReset();
});

function setup(more: object = {}, play: object = {}) {
  const scene = new Scene();
  const made = { mesh: new Mesh(), show: vi.fn(), renew: vi.fn(), dispose: vi.fn() };
  vi.mocked(openMeadow).mockResolvedValue(made as never);
  const remakes: (() => void)[] = [];
  const guard = { ...createParts(() => undefined), missing: vi.fn() };
  const figure = new Object3D();
  const coverAt = () => undefined;
  const world = {
    roads: { coverAt },
    collider: { insideFootprint: (x: number) => x === 1 },
    outlines: ["house"],
    look: { pictures: ["photo"] },
  };
  const compile = vi.fn(() => {
    // The grass joins the scene after its shaders.
    expect(scene.children).toEqual([]);
    return Promise.resolve();
  });
  const parts = {
    ...{ scenes: false, quality: "high", world, ramps: ["ramp"], goals: ["goal"] },
    figure: () => figure,
    ...{ compile, scene, guard, remakes },
    ...more,
  };
  const car = { x: 0, z: 0, heading: 0 };
  const view = fakeView(
    fakePlayer(0, {
      play: { car, picnic: { phase: "idle" }, vehicle: { spec: redHatchback }, ...play },
    }),
    { camera: new PerspectiveCamera() },
  );
  const meadow = createMeadowView(parts as unknown as MeadowParts);
  return { meadow, made, scene, remakes, guard, figure, compile, coverAt, car, view };
}

describe("REQ-079 the meadow", () => {
  it("loads once, joins the scene when its shaders are built, and comes back after a loss", async () => {
    const { meadow, made, scene, remakes, guard, compile, coverAt } = setup();
    expect(meadow.now).toBeUndefined();
    await Promise.all([meadow.ready(), meadow.ready()]);
    expect(openMeadow).toHaveBeenCalledOnce();
    expect(compile.mock.calls).toEqual([[made.mesh]]);
    expect(scene.children).toEqual([made.mesh]);
    expect(meadow.now).toBe(made);
    const given = vi.mocked(openMeadow).mock.calls[0]?.[0];
    expect(given).toMatchObject({
      ...{ ramps: ["ramp"], coverAt, houses: ["house"], goals: ["goal"], photo: "photo" },
      warn: guard.missing,
    });
    // No blade grows in a house or in the garage of the tank (REQ-105).
    expect([given?.inHouse(1, 0), given?.inHouse(500, 500)]).toEqual([true, false]);
    expect(given?.inHouse(GARAGE.x, GARAGE.z)).toBe(true);
    for (const make of remakes) make();
    expect(made.renew).toHaveBeenCalledOnce();
  });

  it.each([
    ["in the scenes of the tests", { scenes: true }],
    ["on low", { quality: "low" }],
    ["without the roads", { world: { roads: undefined } }],
  ])("has no grass %s", async (_, more) => {
    const { meadow, scene } = setup(more);
    await meadow.ready();
    expect(openMeadow).not.toHaveBeenCalled();
    expect(scene.children).toEqual([]);
  });

  it("has none when its map does not load, and the old ground has no photo", async () => {
    const world = { roads: {}, collider: {}, outlines: [], look: undefined };
    const { meadow, scene, compile } = setup({ world });
    vi.mocked(openMeadow).mockResolvedValue(undefined);
    await meadow.ready();
    expect(vi.mocked(openMeadow).mock.calls[0]?.[0].photo).toBeUndefined();
    expect(compile).not.toHaveBeenCalled();
    expect(scene.children).toEqual([]);
  });

  it("bends below the figure, the blanket and the vehicle", async () => {
    const { meadow, made, view, car, figure } = setup();
    meadow.show(view.player, view.camera);
    await meadow.ready();
    meadow.show(view.player, view.camera);
    const who = { figure: figure.position, blanket: undefined, car, spec: redHatchback };
    expect(made.show.mock.calls).toEqual([[view.camera, who, undefined]]);
    figure.visible = false;
    const site = { x: 1, z: 2, yaw: 3 };
    view.player.play.picnic = { phase: "sitting", tick: 0, site } as never;
    meadow.show(view.player, view.camera, Infinity);
    const seated = { ...who, figure: undefined, blanket: site };
    expect(made.show.mock.lastCall).toEqual([view.camera, seated, Infinity]);
    // REQ-104: two views have no camera for it.
    meadow.show(view.player, undefined);
    expect(made.show.mock.lastCall).toEqual([undefined, seated, undefined]);
  });

  it("REQ-080 is cleared away after an error, before it has loaded too", async () => {
    const { meadow, made, view, guard } = setup();
    await meadow.ready();
    guard.breakNext("meadow");
    meadow.show(view.player, view.camera);
    expect(made.dispose).toHaveBeenCalledOnce();
    meadow.show(view.player, view.camera);
    expect(made.show).not.toHaveBeenCalled();
    const early = setup();
    early.guard.breakNext("meadow");
    early.meadow.show(early.view.player, early.view.camera);
    expect(early.guard.caught).toHaveLength(1);
  });
});
