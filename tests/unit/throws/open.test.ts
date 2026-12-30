// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096: the balloons in the game: what a burst does to the marks, the people, the drops and the sound.
import { InstancedMesh, type Mesh, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { bus } from "../../../src/car/busSpec";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";
import { newCarSession } from "../../../src/car/session";
import { vehicleBox } from "../../../src/game/bodies";
import type { Play } from "../../../src/game/play";
import { MAX_MARKS } from "../../../src/throws/marks";
import { paintOf, WATER } from "../../../src/throws/burst";
import { openThrows, SPLASH_BELOW } from "../../../src/throws/open";
import { DRIVING, flightAt, throwGame, vehicleOf, type Setup } from "./game";
import { line } from "./fixtures";

async function setup(options: Setup = {}) {
  const made = throwGame(options);
  const { first } = made;
  const throws = await openThrows(made.game);
  const run = (steps: number) => {
    for (let step = 0; step < steps; step++) throws.step(1);
  };
  /** Drops one from this high above the place and lets it fall. */
  const drop = (load: "water" | "paint", x = 0, y = 6, z = 0) => {
    throws.drop(first, flightAt(x, y, z).plane, load);
    run(120);
  };
  const [group] = made.scene.children as [Object3D];
  return { ...made, throws, run, drop, group };
}

describe("the meshes", () => {
  it("join the scene only when their shaders are built", async () => {
    const made = throwGame();
    let built: () => void = () => undefined;
    made.calls.compile.mockImplementation(() => new Promise((done) => (built = done)));
    const opening = openThrows(made.game);
    await vi.waitFor(() => expect(made.calls.compile).toHaveBeenCalledOnce());
    expect(made.scene.children).toHaveLength(0);
    const [group] = made.calls.compile.mock.calls[0] as unknown as [Object3D];
    expect(group.children.map(({ name }) => name)).toEqual(["throw marks", "balloons"]);
    built();
    await opening;
    expect(made.scene.children).toEqual([group]);
  });

  it("leave the scene and the graphics card together", async () => {
    const { throws, group, scene } = await setup();
    const [marks, balls] = group.children as [Mesh, InstancedMesh];
    const freed = vi.fn();
    for (const { geometry } of [marks, balls]) geometry.addEventListener("dispose", freed);
    balls.addEventListener("dispose", freed);
    throws.remove();
    expect(scene.children).toHaveLength(0);
    expect(freed).toHaveBeenCalledTimes(3);
  });
});

describe("a drop", () => {
  it("falls and bursts once: a mark, drops and a sound that is quieter far away", async () => {
    const { first, throws, calls, puffs, run, now } = await setup();
    now.ear = { x: 0, y: 24, z: 0 };
    throws.drop(first, flightAt(0, 6, 0).plane, "water");
    run(1);
    expect(throws.state).toMatchObject({ balls: 1, marks: 0, bursts: 0, last: undefined });
    run(240);
    const { last } = throws.state;
    expect(throws.state).toMatchObject({ balls: 0, marks: 1, bursts: 1 });
    expect(last).toMatchObject({ on: "ground", load: "water", colour: WATER });
    // It gets 14 m/s ahead from the airplane.
    expect(last?.z).toBeGreaterThan(8);
    expect(puffs).toHaveLength(42);
    expect(calls.burst.mock.calls).toEqual([
      ["splash", expect.closeTo(12 / Math.hypot(24, last?.z ?? 0), 2)],
    ]);
  });

  it.each(["water", "paint"] as const)(
    "of %s makes a larger burst when the camera is far, with as many drops, and the same mark",
    async (load) => {
      const { drop, puffs, camera, throws } = await setup();
      camera.position.set(0, 0, 9);
      drop(load);
      const near = puffs.splice(0);
      const { last } = throws.state;
      camera.position.set(last?.x ?? 0, (last?.y ?? 0) + 45, last?.z ?? 0);
      drop(load);
      expect(puffs).toHaveLength(near.length);
      expect(puffs[0]?.size0).toBeCloseTo(3 * (near[0]?.size0 ?? 0), 9);
      expect(throws.state.marks).toBe(2);
    },
  );

  it("of paint has the next of the six colours, and the one that hangs shows it", async () => {
    const { throws, drop, calls, group } = await setup();
    const balls = group.children[1] as InstancedMesh;
    const hanging = () => {
      throws.draw(0, 0, { x: 1, y: 20, z: 2, load: "paint" });
      expect(balls.count).toBe(1);
      const { r, g, b } = {
        r: balls.instanceColor?.getX(0),
        g: balls.instanceColor?.getY(0),
        b: balls.instanceColor?.getZ(0),
      };
      return [r, g, b];
    };
    const shown = hanging();
    drop("water");
    // Water takes no paint.
    expect(hanging()).toEqual(shown);
    drop("paint");
    expect(throws.state.last?.colour).toBe(paintOf(0));
    expect(hanging()).not.toEqual(shown);
    drop("paint");
    expect(throws.state.last?.colour).toBe(paintOf(1));
    expect(calls.burst.mock.calls.map(([kind]) => kind)).toEqual(["splash", "splat", "splat"]);
    throws.draw(0, 0);
    expect(balls.visible).toBe(false);
  });

  it("marks the wall that it hits, and the ground below a car, but not the own vehicle", async () => {
    const wall = { x0: -5, x1: 5, z0: 5, z1: 15, top: 9 };
    const front = await setup({ yard: { houses: [wall] } });
    front.drop("paint");
    expect(front.throws.state.last).toMatchObject({ on: "house", nz: -1 });

    const car = { x: 0, z: 9, heading: 0, halfLength: 4, halfWidth: 3, speed: 0 };
    const street = await setup({ bodies: { traffic: () => [car] } });
    street.drop("paint");
    expect(street.throws.state.last).toMatchObject({ on: "body", ny: 1 });
    expect(street.throws.state.marks).toBe(1);

    const own = await setup();
    own.play.session = { ...own.play.session, car: { ...own.play.car, x: 0, z: 9 } };
    own.drop("paint");
    expect(own.throws.state.last?.on).toBe("ground");
  });

  it("asks for the cars once for all steps of a picture, and not while none flies", async () => {
    const traffic = vi.fn(() => []);
    const { first, throws } = await setup({ bodies: { traffic } });
    throws.step(4);
    expect(traffic).not.toHaveBeenCalled();
    throws.drop(first, flightAt(0, 30, 0).plane, "water");
    throws.step(4);
    expect(traffic).toHaveBeenCalledOnce();
    throws.step(4);
    expect(traffic).toHaveBeenCalledTimes(2);
  });
});

describe("a shot of the tank", () => {
  const MUZZLE = { x: 1, y: 2.12, z: 2, heading: Math.PI / 2 };

  it("flies out of the muzzle with the speed of the tank, in a puff of smoke", async () => {
    const { first, throws, puffs, run, calls } = await setup();
    throws.fire(first, MUZZLE, 3, 0);
    expect(puffs).toHaveLength(8);
    for (const { x, y, z, vx } of puffs) {
      expect([x, y, z]).toEqual([MUZZLE.x, MUZZLE.y, MUZZLE.z]);
      expect(vx).toBeGreaterThan(1);
    }
    run(200);
    const { last } = throws.state;
    expect(last).toMatchObject({ on: "ground", load: "paint", colour: paintOf(0) });
    // 35 m from a tank that stands, and 1.4 s with 3 m/s more.
    expect(last?.x).toBeGreaterThan(36);
    expect(last?.x).toBeLessThan(42);
    expect(last?.z).toBeCloseTo(2, 1);
    expect(calls.burst.mock.calls).toEqual([["splat", expect.any(Number)]]);
    throws.fire(first, MUZZLE, 0, 0);
    run(200);
    expect(throws.state.last?.colour).toBe(paintOf(1));
    expect(throws.state.last?.x).toBeLessThan(last?.x ?? 0);
  });

  it("paints the wall of a house in front of it", async () => {
    const wall = { x0: 16, x1: 26, z0: -5, z1: 9, top: 12 };
    const { first, throws, run } = await setup({ yard: { houses: [wall] } });
    throws.fire(first, MUZZLE, 0, 0);
    run(60);
    expect(throws.state).toMatchObject({ marks: 1, last: { on: "house", nx: -1 } });
  });
});

describe("two players, each with a gun", () => {
  /** A shot along +x: it comes down through 2.5 m after 26 m, and through 1 m after 33 m. */
  const MUZZLE = { x: 0, y: 2.12, z: 0, heading: Math.PI / 2 };
  const seated = (x: number, spec: VehicleSpec = redHatchback, more: object = {}) => ({
    ...{ mode: DRIVING, vehicle: vehicleOf(spec, more) },
    session: newCarSession({ x, z: 0, heading: 0 }),
  });
  const onFoot = (x: number) => ({ walker: { x, z: 0 } as Play["walker"] });

  it("a shot of red bursts on the car of blue: paint below it, and no damage", async () => {
    const { first, throws, join, run, calls } = await setup();
    const { play } = join(seated(33));
    const { session } = play;
    throws.fire(first, MUZZLE, 0, 0);
    run(120);
    const { last, marks } = throws.state;
    expect(last).toMatchObject({ on: "body", ny: 1, colour: paintOf(0) });
    expect(Math.abs((last?.x ?? 0) - 33)).toBeLessThan(1.2);
    expect(marks).toBe(1);
    expect(play.session).toBe(session);
    // Only those who walk in the city get wet clothes.
    expect(calls.splash.mock.results).toEqual([{ type: "return", value: 0 }]);
  });

  it("a shot of blue bursts on red on foot, and their empty car stays in its way too", async () => {
    const { play, throws, join, run } = await setup();
    const { player } = join(seated(-4));
    Object.assign(play, onFoot(33), { session: newCarSession({ x: 60, z: 0, heading: 0 }) });
    const { session } = play;
    throws.fire(player, MUZZLE, 0, 0);
    run(120);
    expect(throws.state).toMatchObject({ marks: 1, last: { on: "person", ny: 1 } });
    expect(Math.abs((throws.state.last?.x ?? 0) - 33)).toBeLessThan(0.6);
    expect(play.session).toBe(session);
    Object.assign(play, onFoot(-20), { session: newCarSession({ x: 33, z: 0, heading: 0 }) });
    throws.fire(player, MUZZLE, 0, 0);
    run(120);
    expect(throws.state.last?.on).toBe("body");
  });

  it("the own vehicle and the own figure of blue stop none of their balls", async () => {
    // The list of the game is that of the first player: there blue is one of the others.
    const boxes: { now: () => ReturnType<typeof vehicleBox>[] } = { now: () => [] };
    const { throws, join, run } = await setup({ bodies: { others: () => boxes.now() } });
    const { player, play } = join(seated(33));
    boxes.now = () => [vehicleBox({ car: play.car, spec: play.vehicle.spec })];
    throws.fire(player, MUZZLE, 0, 0);
    run(120);
    expect(throws.state.last?.on).toBe("ground");
    Object.assign(play, onFoot(33), { mode: { ground: "walk", flying: false } });
    play.session = newCarSession({ x: -4, z: 0, heading: 0 });
    throws.fire(player, MUZZLE, 0, 0);
    run(120);
    expect(throws.state.last?.on).toBe("ground");
  });

  it.each([
    ["flies over a car", redHatchback, {}, "ground"],
    ["bursts on a bus", bus, {}, "body"],
  ] as const)("27 m away a ball %s", async (_, spec, more, on) => {
    const { first, throws, join, run } = await setup();
    join(seated(27, spec, more));
    throws.fire(first, MUZZLE, 0, 0);
    run(120);
    expect(throws.state.last?.on).toBe(on);
  });

  it("bursts on who rides a bicycle, above its frame", async () => {
    const { first, throws, join, run } = await setup();
    join(seated(31.5, bicycle, { mount: vi.fn() }));
    throws.fire(first, MUZZLE, 0, 0);
    run(120);
    expect(throws.state.last?.on).toBe("person");
    expect(throws.state.last?.y).toBeGreaterThan(bicycle.height);
  });

  it("the balls of both fly at once, each with the next colour, and are drawn together", async () => {
    const { first, throws, join, run, group } = await setup();
    const { player } = join(seated(-4));
    throws.fire(first, MUZZLE, 0, 0);
    throws.fire(player, { ...MUZZLE, z: 40 }, 0, 0);
    run(1);
    throws.draw(0, 0);
    expect(throws.state.balls).toBe(2);
    expect(throws.watched).toHaveLength(2);
    expect((group.children[1] as InstancedMesh).count).toBe(2);
    run(120);
    expect(throws.state).toMatchObject({ balls: 0, bursts: 2, marks: 2 });
    expect(throws.watched.map(({ colour }) => colour)).toEqual([paintOf(0), paintOf(1)]);
  });

  it("a burst has the size for the nearer of the two cameras", async () => {
    const { first, throws, join, puffs, camera, drop } = await setup();
    const blue = join(seated(-100));
    camera.position.set(0, 0, 9);
    blue.camera.position.set(0, 300, 0);
    drop("paint");
    const [near] = puffs.splice(0);
    camera.position.set(0, 300, 0);
    blue.camera.position.set(0, 0, 9);
    drop("paint");
    expect(puffs[0]?.size0).toBe(near?.size0);
    puffs.length = 0;
    blue.camera.position.set(0, 300, 0);
    throws.drop(first, flightAt(0, 6, 0).plane, "paint");
    while (throws.state.balls > 0) throws.step(1);
    expect(puffs[0]?.size0).toBeCloseTo(3 * (near?.size0 ?? 0), 9);
  });
});

describe("the people", () => {
  it("near a burst get wet or painted, each kind with its reach, once", async () => {
    const people = [{ x: 0, z: 9.5 }];
    const { throws, drop, calls } = await setup({ people });
    drop("water");
    const { last } = throws.state;
    expect(last?.on).toBe("person");
    expect(calls.splash.mock.calls).toEqual([[last?.x, last?.z, 2.5, "water", WATER]]);
    drop("paint");
    expect(calls.splash).toHaveBeenCalledTimes(2);
    expect(calls.splash).toHaveBeenLastCalledWith(
      expect.any(Number),
      expect.any(Number),
      1.5,
      "paint",
      paintOf(0),
    );
    expect(throws.state.hit).toBe(2);
  });

  it("stay dry below a burst high up on a wall", async () => {
    const wall = { x0: -5, x1: 5, z0: 5, z1: 15, top: 30 };
    const { throws, drop, calls } = await setup({
      yard: { houses: [wall] },
      people: [{ x: 0, z: 4 }],
    });
    drop("water", 0, SPLASH_BELOW + 6);
    expect(throws.state.last?.y).toBeGreaterThan(SPLASH_BELOW);
    expect(calls.splash).not.toHaveBeenCalled();
    drop("water", 0, SPLASH_BELOW);
    expect(throws.state.last?.y).toBeLessThan(SPLASH_BELOW);
    expect(calls.splash).toHaveBeenCalledOnce();
  });

  it("shake drops off for 2.4 s after water, and only those who are near", async () => {
    const people = [
      { x: 0, z: 9.5 },
      { x: 40, z: 9.5 },
    ];
    const { first, throws, drop, puffs, run } = await setup({ people });
    drop("paint");
    run(200);
    expect(puffs).toHaveLength(32);
    puffs.length = 0;
    throws.drop(first, flightAt(0, 6, 0).plane, "water");
    while (throws.state.balls > 0) throws.step(1);
    run(400);
    const shaken = puffs.slice(42);
    // Every 0.2 s two drops.
    expect(shaken).toHaveLength(24);
    expect(new Set(shaken.map(({ x }) => x))).toEqual(new Set([0]));
  });

  it("may be missing in the game", async () => {
    const { throws, drop } = await setup({ empty: true });
    drop("water");
    expect(throws.state).toMatchObject({ bursts: 1, hit: 0 });
  });
});

describe("the marks", () => {
  it("lose the hedge that a car has broken, also when the last balloon fell far away", async () => {
    const { throws, drop, place, run, group } = await setup({
      yard: { street: { hedges: [line([-6, 8], [6, 8], 1.6)] } },
    });
    drop("paint", 0, 4);
    expect(throws.state.last?.on).toBe("barrier");
    const marks = group.children[0] as Mesh;
    const shown = () => {
      const at = marks.geometry.getAttribute("markPlace");
      return Array.from({ length: 49 }, (_, point) => at.getZ(point)).filter((on) => on > 0).length;
    };
    const before = shown();
    expect(before).toBeGreaterThan(10);
    drop("paint", 300, 4, 300);
    expect(shown()).toBe(before);
    const hedge = [...place.breakables.grid.cells.values()].flat()[0] ?? {};
    const contact = { point: [0, 7.6], normal: [0, -1], impactSpeed: 20 };
    const car = { x: 0, z: 5, heading: 0, speed: 20, mass: 1300, width: 1.8 };
    expect(place.breakables.strike(hedge, contact as never, car)).toBeDefined();
    run(1);
    expect(shown()).toBeLessThan(before / 2);
  });

  it("dry after 12 s, and paint goes after 130 s", async () => {
    const { throws, drop } = await setup();
    drop("water");
    drop("paint");
    expect(throws.state.marks).toBe(2);
    throws.draw(12.1, 0);
    expect(throws.state.marks).toBe(1);
    throws.draw(117, 0);
    expect(throws.state.marks).toBe(1);
    throws.draw(1, 0);
    expect(throws.state.marks).toBe(0);
  });

  it("have a shape of their own each", async () => {
    const { drop, group } = await setup();
    for (let i = 0; i < 3; i++) drop("paint");
    const marks = group.children[0] as Mesh;
    const at = marks.geometry.getAttribute("markPlace");
    expect(new Set([0, 1, 2].map((slot) => at.getW(slot * 49))).size).toBe(3);
    expect(MAX_MARKS).toBe(64);
  });
});
