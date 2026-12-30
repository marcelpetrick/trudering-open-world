// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: who crosses the red line flies back about 100 m: each vehicle, the figure and the pogo
// stick. What happens on the way, and who is not thrown.
import { Mesh, type BufferGeometry, type Group, type Material } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FLIGHT, FLIGHT_STEPS } from "../../../src/border/arc";
import type { ChaseCameraState } from "../../../src/car/camera";
import { newCarSession } from "../../../src/car/session";
import { VEHICLES } from "../../../src/car/spec";
import { createFigurePose } from "../../../src/character/pose";
import { mountPogo } from "../../../src/pogo/physics";
import { POUND } from "../../../src/police/quiz";
import { RESTARTS } from "../../../src/guard/parts";
import { setLanguage } from "../../../src/text/language";
import { en } from "../../../src/text/en";
import { MARKED } from "../text/marked";
import { GROUND } from "../game/flatGame";
import { DRIVING, edgeGame, LINE_Z } from "./edgeGame";

afterEach(() => {
  setLanguage();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CHASE: ChaseCameraState = {
  position: { x: 0, y: GROUND + 3, z: LINE_Z - 7 },
  lookAt: { x: 0, y: GROUND + 1, z: LINE_Z },
  fov: 60,
};
const driving = (more: Parameters<typeof edgeGame>[0] = {}) =>
  edgeGame({ ...more, start: { mode: DRIVING, chase: CHASE, ...more.start } });

describe("the line", () => {
  it("throws nobody who stands on it or drives along it, only who is beyond it", async () => {
    const { putCar, picture, play, edge, calls } = await driving();
    putCar(0, LINE_Z);
    picture();
    putCar(LINE_Z, 0, 0, 20);
    picture();
    expect([edge()?.throws, play.toss?.vehicle]).toEqual([0, undefined]);
    expect(edge()?.posts).toBeGreaterThan(50);
    putCar(0, LINE_Z + 0.01);
    picture();
    expect(edge()).toMatchObject({ throws: 1, flying: true });
    expect(calls.burst.mock.calls).toEqual([["bang", 1]]);
    expect(calls.alarm.mock.calls).toEqual([[0, LINE_Z + 0.01]]);
  });
});

describe("a vehicle", () => {
  it.each(VEHICLES)("$id flies 100 m back in 4.2 s and stands on its wheels", async (spec) => {
    const { putCar, picture, run, play, vehicle, calls, edge } = await driving({ spec });
    putCar(0, LINE_Z + 1, 0, 15);
    picture();
    const { damage } = play.session;
    let top = 0;
    let turned = 0;
    for (let step = 1; step < FLIGHT_STEPS; step++) {
      picture();
      top = Math.max(top, play.toss?.vehicle?.height ?? 0);
      turned = Math.min(turned, vehicle.root.rotation.x);
      expect(play.car.flight).toBeDefined();
      // Backwards, so below 0.
      expect(play.car.speed).toBeLessThan(0);
    }
    expect(top).toBeCloseTo(FLIGHT.height, 1);
    expect(turned).toBeCloseTo(-2 * Math.PI, 1);
    picture();
    expect(play.toss?.vehicle).toBeUndefined();
    expect(play.car).toMatchObject({ speed: 0, heading: 0 });
    expect(play.car.flight).toBeUndefined();
    expect(play.car.x).toBeCloseTo(0, 6);
    expect(play.car.z).toBeCloseTo(LINE_Z + 1 - 100, 6);
    expect(play.session.damage).toBe(damage);
    const { x, z } = vehicle.root.rotation;
    expect([x, z]).toEqual([0, 0]);
    expect(calls.crash).toHaveBeenCalledExactlyOnceWith("ground", Math.min(1, spec.length / 4));
    expect(vehicle.ride).toHaveBeenCalledTimes(FLIGHT_STEPS);
    run(100);
    expect(edge()).toMatchObject({ throws: 1, flying: false });
  });

  it("is seen from the side where the camera was, and the camera goes on from there", async () => {
    const { putCar, picture, run, play, camera } = await driving();
    putCar(0, LINE_Z + 1, 0, 15);
    picture();
    run(FLIGHT_STEPS / 2);
    const { x, z } = play.car;
    const height = GROUND + FLIGHT.height;
    expect(play.chase?.lookAt).toMatchObject({ x, z });
    expect(camera.position.x).toBeCloseTo(x, 6);
    expect(camera.position.z).toBeCloseTo(z - 8 - 7, 6);
    expect(camera.position.y).toBeCloseTo(height + 3 + 2.5, 6);
    run(FLIGHT_STEPS / 2 - 1);
    expect(play.chase?.position.z).toBeCloseTo(play.car.z - 8, 0);
    expect(play.chase?.fov).toBe(60);
  });

  it("does not turn over for a player who asks for calm", async () => {
    const { putCar, picture, run, vehicle, now } = await driving();
    now.calm = true;
    putCar(0, LINE_Z + 1);
    picture();
    run(80);
    expect([vehicle.root.rotation.x, vehicle.root.rotation.z]).toEqual([0, 0]);
  });

  it("goes forwards when it backs over the line, and lands as it looked", async () => {
    const { putCar, picture, run, play } = await driving();
    putCar(0, LINE_Z + 1, Math.PI, -5);
    picture();
    run(100);
    expect(play.car.speed).toBeGreaterThan(20);
    run(FLIGHT_STEPS - 100);
    expect(play.car.heading).toBeCloseTo(Math.PI, 9);
  });

  it("without the player flies too, far away without a word and without a shake", async () => {
    const { putCar, picture, run, play, calls, camera } = await edgeGame();
    putCar(0, LINE_Z + 1, 0, 3);
    picture();
    expect(play.toss?.vehicle).toBeDefined();
    expect(calls.note).not.toHaveBeenCalled();
    // The player is 996 m away, so nothing is heard.
    expect(calls.burst.mock.calls).toEqual([["bang", 0]]);
    run(FLIGHT_STEPS);
    expect(play.car.z).toBeCloseTo(LINE_Z + 1 - 100, 6);
    expect(calls.bump).not.toHaveBeenCalled();
    expect(camera.position.length()).toBe(0);
  });

  it("REQ-104 shakes the picture of the player in it at the start and at the landing", async () => {
    const { putCar, picture, run, calls, one } = await driving();
    putCar(0, LINE_Z + 1, 0, 15);
    picture();
    expect(calls.bump.mock.calls).toEqual([[1, one]]);
    run(FLIGHT_STEPS);
    expect(calls.bump.mock.calls).toEqual([
      [1, one],
      [0.7, one],
    ]);
  });

  it("stays where somebody else has put it in the middle of the flight", async () => {
    const { putCar, picture, run, play, vehicle } = await driving();
    putCar(0, LINE_Z + 1);
    picture();
    run(60);
    putCar(100, 100);
    run(2);
    expect(play.toss?.vehicle).toBeUndefined();
    expect(play.car).toMatchObject({ x: 100, z: 100 });
    expect(vehicle.root.rotation.x).toBe(0);
  });

  it("lands beside a car that comes to its place, and on it only when all is full", async () => {
    const cars: { x: number; z: number }[] = [];
    const traffic = () =>
      cars.map((one) => ({ ...one, heading: 0, speed: 0, halfLength: 3, halfWidth: 1 }));
    const { putCar, picture, run, play } = await driving({ bodies: { traffic } });
    putCar(0, LINE_Z + 1);
    picture();
    run(100);
    cars.push({ x: 0, z: LINE_Z - 99 });
    run(FLIGHT_STEPS - 100);
    expect(play.toss?.vehicle).toBeUndefined();
    const { x, z } = play.car;
    expect(Math.hypot(x, z - (LINE_Z - 99))).toBeGreaterThan(3);
    expect(Math.hypot(x, z - (LINE_Z - 99))).toBeLessThan(15);
    // Now everything is full from the start: the best place holds.
    for (let dx = -80; dx <= 80; dx += 2)
      for (let dz = -140; dz <= -60; dz += 5) cars.push({ x: dx, z: LINE_Z + dz });
    putCar(0, LINE_Z + 1);
    picture();
    run(FLIGHT_STEPS);
    expect(play.car.z).toBeCloseTo(LINE_Z - 99, 6);
  });
});

describe("the figure", () => {
  it("flies back with flapping arms and stands on its feet", async () => {
    const { putWalker, picture, run, play, one, calls } = await edgeGame();
    putWalker(0, LINE_Z + 1);
    picture();
    run(FLIGHT_STEPS / 2);
    const { figure } = play.toss ?? {};
    expect(figure?.y).toBeCloseTo(GROUND + FLIGHT.height, 6);
    expect(play.walker).toMatchObject({ x: figure?.x, y: figure?.y, z: figure?.z });
    expect(play.previousWalker.y).not.toBe(play.walker.y);
    expect(one.place()).toMatchObject({ state: "chute" });
    const pose = figure?.pose(createFigurePose());
    expect(Math.abs(pose?.arms[0].roll ?? 0)).toBeGreaterThan(0.6);
    run(FLIGHT_STEPS / 2);
    expect(play.toss?.figure).toBeUndefined();
    expect(play.walker).toMatchObject({ y: GROUND, speed: 0 });
    expect(play.walker.z).toBeCloseTo(LINE_Z + 1 - 100, 6);
    expect(play.previousWalker).toBe(play.walker);
    expect(one.place()).toMatchObject({ state: "foot", height: 0 });
    // A person comes down softly.
    expect(calls.crash.mock.calls[0]?.[1]).toBeCloseTo(0.15, 9);
  });

  it("takes the pogo stick along, and bounces on from the ground", async () => {
    const { putWalker, picture, run, play } = await edgeGame();
    putWalker(0, LINE_Z + 1);
    play.pogo = play.previousPogo = mountPogo(play.walker, {
      ...{ heightAt: () => GROUND, resolve: (_x, _z, x, z) => ({ x, z }) },
    });
    picture();
    run(FLIGHT_STEPS / 2);
    expect(play.pogo).toMatchObject({ y: play.walker.y, z: play.walker.z, airborne: true });
    expect(play.previousPogo.y).not.toBe(play.pogo.y);
    run(FLIGHT_STEPS / 2);
    expect(play.pogo).toMatchObject({ y: GROUND, vx: 0, vy: 0, vz: 0 });
    expect(play.previousPogo).toBe(play.pogo);
  });

  it("stays where a teleport puts it", async () => {
    const { putWalker, picture, run, play } = await edgeGame();
    putWalker(0, LINE_Z + 1);
    picture();
    run(30);
    putWalker(50, 50);
    run(2);
    expect(play.toss?.figure).toBeUndefined();
    expect(play.walker).toMatchObject({ x: 50, z: 50 });
  });

  it("is not in the air any more once the player sits in a vehicle, which would wait for ever", async () => {
    const { putWalker, picture, run, play, edge, parts } = await edgeGame();
    putWalker(0, LINE_Z + 1);
    picture();
    run(30);
    expect(play.toss?.figure).toBeDefined();
    play.mode = DRIVING;
    picture();
    expect(play.toss?.figure).toBeUndefined();
    expect(edge()).toMatchObject({ throws: 1, flying: false });
    expect(parts.caught).toEqual([]);
  });
});

describe("a flight that runs when the police take hold of the player", () => {
  it("ends on the ground for the figure and for the vehicle", async () => {
    const { putCar, putWalker, picture, run, play, now, edge } = await edgeGame();
    putCar(100, LINE_Z + 1);
    putWalker(0, LINE_Z + 1);
    picture();
    expect([play.toss?.figure, play.toss?.vehicle]).not.toContain(undefined);
    now.held = true;
    run(FLIGHT_STEPS);
    expect([play.toss?.figure, play.toss?.vehicle]).toEqual([undefined, undefined]);
    expect(play.walker.y).toBe(GROUND);
    expect(edge()).toMatchObject({ throws: 2, flying: false });
  });
});

describe("a vehicle in the pound (REQ-100)", () => {
  it("is not thrown, and does not keep the player on foot waiting", async () => {
    const { putCar, putWalker, picture, run, play, now, edge, parts } = await edgeGame();
    now.pound = true;
    putCar(POUND.x, POUND.z);
    run(10);
    putWalker(0, LINE_Z + 1);
    picture();
    expect(play.toss?.figure).toBeDefined();
    expect(play.toss?.vehicle).toBeUndefined();
    expect(edge()?.throws).toBe(1);
    expect(parts.caught).toEqual([]);
  });

  it("does not keep a borrowed bicycle on the ground, which the player rides (REQ-101)", async () => {
    const { putCar, picture, play, now, edge } = await driving();
    now.pound = true;
    play.parked = newCarSession(POUND);
    putCar(0, LINE_Z + 1);
    picture();
    expect(play.toss?.vehicle).toBeDefined();
    expect(edge()?.throws).toBe(1);
  });
});

describe("nobody is thrown", () => {
  it("while the police hold the player, and right after it they are", async () => {
    const { putCar, picture, now, edge } = await driving();
    now.held = true;
    putCar(0, LINE_Z + 1);
    picture();
    expect(edge()?.throws).toBe(0);
    now.held = false;
    picture();
    expect(edge()?.throws).toBe(1);
  });

  it("from a wreck, a called car on its way, a picnic, the parachute and the airplane", async () => {
    const { putCar, putWalker, picture, play, now, edge } = await edgeGame();
    putCar(0, LINE_Z + 1);
    play.session = { ...play.session, wreck: { seconds: 0 } as never };
    picture();
    putCar(0, LINE_Z + 1);
    now.called = true;
    picture();
    putCar(0, 0);
    putWalker(0, LINE_Z + 1);
    const { picnic } = play;
    play.picnic = { phase: "sitting" } as never;
    picture();
    play.picnic = picnic;
    play.chute = { x: 0, y: 20, z: LINE_Z + 1, heading: 0 } as never;
    picture();
    play.chute = undefined;
    play.mode = { ground: "walk", flying: true };
    picture();
    expect(edge()?.throws).toBe(0);
    play.flight = { plane: { x: 0, y: 40, z: 999, heading: 0, vx: 0, vz: 0 } } as never;
    picture();
    expect(edge()?.throws).toBe(0);
    play.flight = undefined;
    play.mode = { ground: "walk", flying: false };
    picture();
    expect(edge()?.throws).toBe(1);
  });

  it("where there is no room at all; it looks again after a second", async () => {
    const { putCar, picture, run, now, edge } = await driving();
    now.inHouse = true;
    putCar(0, LINE_Z + 1);
    picture();
    expect([edge()?.throws, edge()?.posts]).toEqual([0, 0]);
    now.inHouse = false;
    run(59);
    expect(edge()?.throws).toBe(0);
    picture();
    expect(edge()?.throws).toBe(1);
  });
});

describe("the words", () => {
  it("say another line at each throw, in the language of now", async () => {
    const { putCar, picture, run, calls } = await driving();
    const said: string[] = [];
    for (let i = 0; i < en.border.thrown.length + 1; i++) {
      putCar(0, LINE_Z + 1);
      picture();
      run(FLIGHT_STEPS);
      said.push(calls.note.mock.calls.at(-1)?.[1]() ?? "");
    }
    expect(calls.note.mock.calls.every(([id]) => id === "border")).toBe(true);
    expect(new Set(said)).toEqual(new Set(en.border.thrown));
    said.slice(1).forEach((line, i) => expect(line).not.toBe(said[i]));
    setLanguage(MARKED);
    expect(calls.note.mock.calls.at(-1)?.[1]()).toBe(`⟦${said.at(-1)}⟧`);
  });

  it("begin at any line for a player, and at the first one in a browser that a test drives", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.01);
    const lines = [];
    for (const webdriver of [false, true]) {
      vi.stubGlobal("navigator", { webdriver });
      const { putCar, picture, calls } = await driving();
      putCar(0, LINE_Z + 1);
      picture();
      lines.push(calls.note.mock.calls[0]?.[1]());
    }
    expect(lines).toEqual([en.border.thrown[1], en.border.thrown[0]]);
  });
});

describe("the part", () => {
  it("does nothing in the scenes of the tests", async () => {
    const { late, slots, edge } = await edgeGame({ scenes: true });
    expect([late.length, slots.size, edge()]).toEqual([0, 0, undefined]);
  });

  it("works without the roads and without the people", async () => {
    const { putCar, picture, run, play } = await driving({ bare: true });
    putCar(0, LINE_Z + 1);
    picture();
    run(FLIGHT_STEPS);
    expect(play.car.z).toBeLessThan(LINE_Z - 79);
  });

  it("puts the player down after an error in the air, begins again, and then stays off", async () => {
    const { putCar, putWalker, picture, run, play, vehicle, slots, calls, edge } = await driving();
    for (let error = 0; error <= RESTARTS; error++) {
      putCar(0, LINE_Z + 1);
      picture();
      run(60);
      expect(vehicle.root.rotation.x).not.toBe(0);
      vehicle.ride.mockImplementationOnce(() => {
        throw new Error("no ride");
      });
      picture();
      expect(play.car.flight).toBeUndefined();
      expect(play.car.z).toBeCloseTo(LINE_Z + 1 - 100, 6);
      expect(vehicle.root.rotation.x).toBe(0);
      expect(calls.takeAway).toHaveBeenCalledTimes(error + 1);
    }
    expect([slots.size, play.toss, edge()]).toEqual([0, undefined, {}]);
    putWalker(0, LINE_Z + 1);
    picture();
    expect(play.walker.z).toBe(LINE_Z + 1);
  });

  it("puts the figure down after an error too", async () => {
    const { putWalker, picture, run, play, one } = await edgeGame();
    putWalker(0, LINE_Z + 1);
    picture();
    run(60);
    vi.spyOn(one, "placeWalker").mockImplementationOnce(() => {
      throw new Error("no place");
    });
    picture();
    expect(play.toss?.figure).toBeUndefined();
    expect(play.walker).toMatchObject({ y: GROUND });
    expect(play.walker.z).toBeCloseTo(LINE_Z + 1 - 100, 6);
  });

  it("frees the meshes of each red line on the graphics card: after each error", async () => {
    const { calls, slots } = await edgeGame();
    const freed: string[] = [];
    const watch = (line: number) => {
      const [group] = calls.join.mock.calls[line] as [Group];
      for (const mesh of group.children.filter((child) => child instanceof Mesh)) {
        const say = (what: string) => () => void freed.push(`${line} ${mesh.name} ${what}`);
        (mesh.geometry as BufferGeometry).addEventListener("dispose", say("shape"));
        (mesh.material as Material).addEventListener("dispose", say("paint"));
      }
    };
    const all = (line: number) =>
      ["line shape", "line paint", "posts shape", "posts paint"].map(
        (one) => `${line} edge ${one}`,
      );
    const work = slots.get("step border");
    for (let line = 0; line <= RESTARTS; line++) {
      watch(line);
      expect(freed).toEqual(Array.from({ length: line }, (_, old) => all(old)).flat());
      work?.guard?.run(() => {
        throw new Error("broken");
      }, undefined);
      expect(freed.slice(-4)).toEqual(all(line));
    }
    // It stays off now, so there is no further line.
    expect([slots.size, calls.join.mock.calls.length, freed.length]).toEqual([0, 3, 12]);
  });

  it("gives the scene one group with two meshes, both without a shadow", async () => {
    const { calls } = await edgeGame();
    const [group] = calls.join.mock.calls[0] as [Group];
    expect(group.children.map(({ name, castShadow }) => [name, castShadow])).toEqual([
      ["edge line", false],
      ["edge posts", false],
    ]);
  });
});
