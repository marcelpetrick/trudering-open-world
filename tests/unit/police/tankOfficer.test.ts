// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-095: an officer pulls the player out of a tank that stands: the real rules of the chase, of the
// officer and of the arrest scene together, from the fourth hit to the free player.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { tank } from "../../../src/car/spec";
import type { Body } from "../../../src/game/bodies";
import type { Game } from "../../../src/game/features";
import type { ChasePhase } from "../../../src/police/chase";
import type { PolicePose } from "../../../src/police/drive";
import { createPoliceScene } from "../../../src/police/scene";
import { bodyOf } from "../../../src/police/squad";
import { bringTankOfficer } from "../../../src/police/tankOfficer";
import type { Breakables } from "../../../src/street/breakables";
import { asVehicle, fakeVehicle, flatGame, GROUND } from "../game/flatGame";
import { policeOfOne } from "./alone";

const BESIDE: PolicePose = { x: 8, z: 0, heading: 0, speed: 0, y: GROUND };

/** A tank at the origin, and a police car that stands 8 m beside it. */
function setup({
  scene = true,
  bodies,
  fencesNear,
}: {
  scene?: boolean;
  bodies?: () => Body[];
  fencesNear?: Breakables["fencesNear"];
} = {}) {
  const poses: (PolicePose | undefined)[] = [BESIDE];
  const game = flatGame(
    {
      bodies: {
        police: () => poses.flatMap((pose) => (pose ? [bodyOf(pose)] : [])),
        ...(bodies && { traffic: bodies }),
      },
      ...(fencesNear && { fencesNear }),
    },
    {
      mode: { ground: "car", flying: false },
      vehicle: asVehicle(fakeVehicle(tank)),
    },
  );
  const options = { policeChases: true, arrestScene: scene };
  const squad = {
    step: vi.fn((phase: ChasePhase) => (phase === "idle" ? [] : poses)),
    ...{ begin: vi.fn(), leave: vi.fn(), stall: vi.fn(), wanted: 1, warmUp: vi.fn() },
  };
  const stage = { group: new Group(), update: vi.fn(), officers: [] };
  const npcs = {
    part: game.guard.part("people", { off: () => undefined }),
    ...{ now: undefined, cars: () => [], everybody: () => [] },
  };
  const city = createPoliceScene(
    {
      ...{ ...game, who: { id: 0, notes: { show: vi.fn() } } },
      ...{ npcs, level: () => 0, knock: vi.fn(), dismount: vi.fn(), watch: vi.fn() },
      sight: { canSee: () => true },
      solids: { prepare: vi.fn(), touch: () => 0 },
      gameOptions: { current: options },
    },
    { squad, stage, model: undefined, banner: undefined },
  );
  const police = policeOfOne(city);
  bringTankOfficer({ guard: game.guard, police: city, groundAt: () => GROUND } as unknown as Game);
  const phases: ChasePhase[] = [];
  const step = () => {
    police.step();
    const phase = police.patrol?.phase ?? "idle";
    if (phases.at(-1) !== phase) phases.push(phase);
  };
  const until = (done: () => boolean, most = 3000) => {
    for (let count = 1; count <= most; count++) {
      step();
      if (done()) return count;
    }
    throw new Error("it never came");
  };
  for (const id of [1, 2, 3, 4]) police.hit("traffic", id);
  /** The officer as the picture shows them. */
  const shown = () => {
    police.show({ rest: 0, ticks: 1 });
    return (stage.update.mock.lastCall as unknown as [{ x: number; z: number }[]] | undefined)?.[0];
  };
  const walk = (dz: number, speed = 6) => {
    const { car } = game.play;
    game.play.session = { ...game.play.session, car: { ...car, z: car.z + dz, speed } };
  };
  return { ...game, police, options, poses, stage, phases, until, step, shown, walk };
}

describe("REQ-095 a tank that stands in a chase", () => {
  it("one officer gets out, pulls the player out, and one arrest scene follows", () => {
    const { police, phases, until, shown, play } = setup();
    const caught = until(() => police.patrol?.phase === "caught");
    // 2 s for the tank to stand, half a second in the door, and the run to the hull.
    expect(caught / 60).toBeGreaterThan(2.5);
    expect(caught / 60).toBeLessThan(7);
    expect(police.arrest.running).toBe(true);
    const officer = police.arrest.officers[0] ?? { x: 0, z: 0 };
    // Beside the hull.
    expect(officer.x).toBeGreaterThan(tank.width / 2 + 0.4);
    expect(officer.x).toBeLessThan(tank.width / 2 + 0.6);
    const { x = 0, z = 0 } = police.custody?.place ?? {};
    expect(Math.hypot(x - officer.x, z - officer.z)).toBeCloseTo(0.85, 6);
    until(() => police.out);
    expect(shown()?.length).toBeGreaterThan(0);
    until(() => police.patrol?.phase !== "caught", 6000);
    expect(phases).toEqual(["chasing", "caught", "leaving"]);
    // The player is free beside the tank.
    expect(play.mode.ground).toBe("walk");
    expect(play.walker.x).toBeGreaterThan(tank.width / 2);
  });

  describe("with a fence between the tank and the police car (CR-09)", () => {
    /** Along z at this x, from -half to half. */
    const fence = (x: number, half: number) => ({
      ...{ x, z: 0, heading: 0, halfLength: half, halfWidth: 0, height: 1 },
    });

    it("they run round its end, and never through it", () => {
      const { until, shown, police } = setup({ fencesNear: () => [fence(5, 2)] });
      const beside: number[] = [];
      let before = 9;
      until(() => {
        const at = shown()?.[0];
        if (at && before > 5 && at.x <= 5) beside.push(Math.abs(at.z));
        before = at?.x ?? before;
        return police.patrol?.phase === "caught";
      });
      expect(beside).toHaveLength(1);
      expect(beside[0]).toBeGreaterThan(2.3);
    });

    it("nobody gets across one without an end: the plain hold stays, as behind a wall", () => {
      const { until, shown, police, play } = setup({ fencesNear: () => [fence(4, 40)] });
      const places: number[] = [];
      const isIn = (phase: ChasePhase) => () => {
        places.push(...(shown() ?? []).map(({ x }) => x));
        return police.patrol?.phase === phase;
      };
      until(isIn("caught"), 6000);
      until(isIn("leaving"), 6000);
      expect(places.filter((x) => x < 4)).toEqual([]);
      expect(play.mode.ground).toBe("car");
    });

    it("the player is put out on the side of the tank that the fence leaves free", () => {
      // Beside the left side of the hull, where the player gets out otherwise.
      const x = tank.width / 2 + 0.2;
      const { until, police, play } = setup({ fencesNear: () => [fence(x, 2)] });
      until(() => police.patrol?.phase === "caught");
      until(() => police.patrol?.phase !== "caught", 6000);
      expect(play.mode.ground).toBe("walk");
      expect(play.walker.x).toBeLessThan(-tank.width / 2);
    });
  });

  it("the officer goes back when the tank drives on, and nobody is caught", () => {
    const { police, phases, until, shown, walk, poses } = setup();
    until(() => (shown()?.length ?? 0) > 0);
    const out = shown()?.[0]?.x ?? 0;
    until(() => (shown()?.[0]?.x ?? 0) < out - 0.5);
    until(() => {
      walk(0.1);
      return shown()?.length === 0;
    }, 900);
    expect(phases).toEqual(["chasing"]);
    expect(poses[0]).toBe(BESIDE);
    expect(police.busy).toBe(false);
  });

  it("without the arrest scene they stay at the hull for the hold, and walk back after it", () => {
    const { police, phases, until, shown } = setup({ scene: false });
    until(() => police.patrol?.phase === "caught");
    const at = shown()?.[0];
    expect(until(() => police.patrol?.phase === "leaving")).toBeGreaterThan(250);
    expect(shown()?.[0]).toMatchObject({ x: at?.x, z: at?.z });
    until(() => shown()?.length === 0);
    expect(phases.slice(0, 3)).toEqual(["chasing", "caught", "leaving"]);
    expect(phases.filter((phase) => phase === "caught")).toHaveLength(1);
  });

  it("goes back when the tank explodes, and when the player turns the chases off", () => {
    for (const end of [
      ({ play }: ReturnType<typeof setup>) => (play.session = { ...play.session, wreck: 3 }),
      ({ options }: ReturnType<typeof setup>) => (options.policeChases = false),
    ]) {
      const all = setup();
      all.until(() => (all.shown()?.length ?? 0) > 0);
      end(all);
      all.until(() => all.shown()?.length === 0, 900);
      expect(all.phases).not.toContain("caught");
    }
  });

  it("an error of the officer leaves the plain rule, and a new one comes", () => {
    const { police, parts, until, shown, step } = setup();
    until(() => (shown()?.length ?? 0) > 0);
    parts.breakNext("officer at the tank");
    // It happens while they are drawn.
    expect(shown()).toEqual([]);
    step();
    expect(police.patrol?.phase).toBe("chasing");
    // The next one has to wait for the tank to stand again, and pulls the player out.
    expect(until(() => police.patrol?.phase === "caught")).toBeGreaterThan(120);
    expect(police.arrest.running).toBe(true);
    const other = setup();
    other.until(() => (other.shown()?.length ?? 0) > 0);
    other.parts.breakNext("officer at the tank");
    other.step();
    expect([other.shown(), other.police.patrol?.phase]).toEqual([[], "chasing"]);
    // Before anybody is out, the watch over the tank fails.
    const early = setup();
    early.step();
    early.parts.breakNext("officer at the tank");
    early.step();
    expect(early.police.patrol?.phase).toBe("chasing");
    expect(early.until(() => early.police.patrol?.phase === "caught")).toBeGreaterThan(120);
  });
});
