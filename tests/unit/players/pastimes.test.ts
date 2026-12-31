// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-012, REQ-047, REQ-057, REQ-104: the cats, the picnic, the pogo stick and the airplane of a player.
import { Object3D, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { ACTION_IDS, type ActionId } from "../../../src/game/actionTable";
import type { Point } from "../../../src/game/collision";
import { STEP } from "../../../src/game/walker";
import { createParts } from "../../../src/guard/parts";
import { barePicnic, type PicnicModel } from "../../../src/picnic/load";
import { createPicnicModel } from "../../../src/picnic/model";
import { picnicSeats } from "../../../src/picnic/placement";
import { IDLE_PICNIC } from "../../../src/picnic/state";
import { NO_PASTIMES } from "../../../src/players/noPastimes";
import { addToys, openPastimes } from "../../../src/players/pastimes";
import { soleHeight } from "../../../src/pogo/model";
import { MOVER_LAYER } from "../../../src/shadows";
import { heightAt } from "../game/flatGame";
import { solidsOf } from "../plane/fixtures";
import { flatPerson, moment, thrownAt } from "./people";

const STAY = { forward: 0, strafe: 0, run: false };
const AHEAD = { ...STAY, forward: 1 };

function setup(createPicnic: () => PicnicModel = createPicnicModel) {
  const { flat, person, play, press } = flatPerson();
  const scene = new Scene();
  const guard = createParts(() => undefined);
  const made = addToys({ scene, guard, world: flat.world, createPicnic }, 0.5);
  const update = vi.fn(made.cats.update);
  const cats = Object.create(made.cats, { update: { value: update } }) as typeof made.cats;
  const toys = { ...made, cats };
  const allowed = new Set<ActionId>(ACTION_IDS);
  const state = { refuses: false };
  const calls = {
    ...{ stepErrands: vi.fn(), showControls: vi.fn(), crushHedge: vi.fn() },
    ...{ boing: vi.fn(), picnic: vi.fn(), setMode: vi.fn(), watch: vi.fn() },
  };
  const figure = { character: { group: new Object3D() } };
  const pastimes = openPastimes(
    person,
    {
      ...{ who: flat.who, setMode: calls.setMode, watch: calls.watch, effects: flat.effects },
      ...{
        audio: calls,
        solids: solidsOf({ houses: [], groundAt: heightAt }),
        bodiesNow: flat.bodiesNow,
      },
      world: { ...flat.world, area: { contains: () => true, clampFlyTarget: at } },
    },
    {
      ...{ toys, figure: figure as never, rules: () => ({ actions: allowed }) },
      ...{ canStand: () => true, canReach: () => () => true, home: { x: 0, z: 0 } },
      ...{ refuses: () => state.refuses, stepErrands: calls.stepErrands },
      ...{ showControls: calls.showControls, crushHedge: calls.crushHedge },
    },
  );
  return { ...{ flat, person, play, press, scene, guard, toys, update }, ...calls, ...rest() };
  function rest() {
    return { allowed, state, figure, pastimes };
  }
}
const at = (x: number, z: number): Point => ({ x, z });

describe("the toys", () => {
  it("come into the scene in one order, hidden, with the shadows that move", () => {
    const { scene, toys } = setup();
    const { cats, picnic, stick, plane, chute } = toys;
    const groups = [cats, picnic, stick, plane, chute].map(({ group }) => group);
    expect(scene.children).toEqual(groups);
    for (const group of groups) {
      expect(group.visible).toBe(false);
      expect(group.children[0]?.layers.isEnabled(MOVER_LAYER)).toBe(true);
    }
  });

  it("go on without the cats after an error of theirs (REQ-080)", () => {
    const { guard, toys, pastimes } = setup();
    pastimes.stepCats({ seconds: STEP, view: "walk" });
    expect(toys.cats.state()).toEqual([expect.anything(), expect.anything()]);
    expect(toys.cats.group.visible).toBe(true);
    guard.breakNext("cats");
    pastimes.stepCats({ seconds: STEP, view: "walk" });
    expect(toys.cats.group.visible).toBe(false);
    expect(toys.cats.state()).toEqual([undefined, undefined]);
    expect(toys.cats.picnicState()).toEqual([undefined, undefined]);
  });
});

describe("the pogo stick (REQ-047)", () => {
  it("J gets on it and off again, where it stands", () => {
    const { play, press, showControls, person } = setup();
    press("KeyJ");
    expect(play.pogo).toMatchObject({ x: 20, z: 5 });
    expect(play.previousPogo).toBe(play.pogo);
    expect(showControls).toHaveBeenCalledTimes(1);
    play.pogo = { ...(play.pogo as NonNullable<typeof play.pogo>), x: 22, heading: 2 };
    press("KeyJ");
    expect([play.pogo, play.previousPogo]).toEqual([undefined, undefined]);
    expect(person.place()).toMatchObject({ state: "foot", x: 22, z: 5, heading: 2 });
    expect(showControls).toHaveBeenCalledTimes(2);
  });

  it("J changes nothing at a picnic, in a flight with the stick, or while something refuses", () => {
    const { play, press, state } = setup();
    play.picnic = { phase: "packing", tick: 9 } as never;
    press("KeyJ");
    expect(play.pogo).toBeUndefined();
    play.picnic = IDLE_PICNIC;
    press("KeyJ");
    const on = play.pogo;
    expect(on).toBeDefined();
    state.refuses = true;
    press("KeyJ");
    expect(play.pogo).toBe(on);
    state.refuses = false;
    // Fly mode without the airplane: the view flies, and the stick waits.
    play.mode = { ground: "walk", flying: true };
    press("KeyJ");
    expect(play.pogo).toBe(on);
  });

  it("jumps with a boing, and takes the walker and the errands along", () => {
    const { play, press, pastimes, boing, stepErrands, crushHedge, person } = setup();
    pastimes.bounce(moment(1), { ...AHEAD, jump: false });
    expect(stepErrands).not.toHaveBeenCalled();
    press("KeyJ");
    pastimes.bounce(moment(120, STEP / 2), { ...AHEAD, jump: false });
    expect(boing).toHaveBeenCalled();
    expect(boing.mock.calls.length).toBe(play.pogo?.bounces);
    expect([stepErrands, crushHedge].map(({ mock }) => mock.calls.length)).toEqual([120, 120]);
    expect(crushHedge).toHaveBeenLastCalledWith(play.previousPogo, play.pogo);
    const { x, z, vx, vz, heading } = play.pogo as NonNullable<typeof play.pogo>;
    expect(z).toBeGreaterThan(5.5);
    const speed = Math.hypot(vx, vz);
    expect(play.walker).toMatchObject({ x, y: heightAt(), z, heading, speed });
    expect(play.previousWalker).toBe(play.walker);
    const { walkerFrame, pogoFrame } = person;
    expect(walkerFrame).toMatchObject({ x: pogoFrame.x, z: pogoFrame.z });
    expect(pogoFrame.z).toBeCloseTo(((play.previousPogo?.z ?? 0) + z) / 2, 9);
  });

  it("stands still in a picture without a step", () => {
    const { play, press, pastimes, person } = setup();
    press("KeyJ");
    play.previousPogo = undefined;
    pastimes.bounce(moment(0), { ...STAY, jump: false });
    expect(person.pogoFrame).toMatchObject({ x: 20, z: 5 });
  });

  it("is drawn under the figure, and only in the open", () => {
    const { play, press, pastimes, person, toys, figure } = setup();
    const { stick } = toys;
    pastimes.placeStick();
    expect(stick.group.visible).toBe(false);
    press("KeyJ");
    Object.assign(person.pogoFrame, { x: 1, y: 3, z: 2, heading: 0.5, spring: 0.05 });
    pastimes.placeStick();
    expect(stick.group.visible).toBe(true);
    expect(stick.group.position.toArray()).toEqual([1, 3, 2]);
    expect(stick.group.rotation.y).toBe(0.5);
    expect(figure.character.group.position.y).toBe(3 + soleHeight(0.05));
    play.flight = {} as never;
    pastimes.placeStick();
    expect(stick.group.visible).toBe(false);
  });
});

describe("the picnic (REQ-012)", () => {
  it("P lays it out and ends the walk; P again packs it up", () => {
    const { play, press, person } = setup();
    const { actions } = person;
    actions.down("KeyW", false, undefined);
    actions.down("Space", false, undefined);
    actions.touched.stick = { x: 1, y: 1 };
    press("KeyP");
    const asked = () => play.picnic.phase;
    expect(play.picnic).toMatchObject({ phase: "settingUp", tick: 0 });
    expect([...actions.pressed]).toEqual(["Space"]);
    expect(actions.touched.stick).toEqual({ x: 0, y: 0 });
    expect(play.walker).toMatchObject({ x: 20, z: 5 });
    play.picnic = { ...play.picnic, tick: 20 } as never;
    press("KeyP");
    expect(asked()).toBe("packing");
  });

  it("P gets off the pogo stick first, and does nothing in the air or while something refuses", () => {
    const { play, press, state } = setup();
    state.refuses = true;
    press("KeyP");
    expect(play.picnic.phase).toBe("idle");
    state.refuses = false;
    press("KeyJ");
    press("KeyP");
    expect([play.pogo, play.picnic.phase]).toEqual([undefined, "settingUp"]);
    play.picnic = IDLE_PICNIC;
    play.mode = { ground: "walk", flying: true };
    press("KeyP");
    expect(play.picnic.phase).toBe("idle");
  });

  it("takes its steps from the walker, sounds and shows, until somebody wants to walk", () => {
    const { play, press, pastimes, toys, picnic } = setup();
    pastimes.stepTea({ steps: 5 }, AHEAD);
    expect([pastimes.picnicSteps, toys.picnic.group.visible]).toEqual([0, false]);
    press("KeyP");
    pastimes.stepTea({ steps: 5 }, STAY);
    expect([pastimes.picnicSteps, toys.picnic.group.visible]).toEqual([5, false]);
    pastimes.stepTea({ steps: 90 }, STAY);
    expect([pastimes.picnicSteps, toys.picnic.group.visible]).toEqual([90, true]);
    expect([play.picnic.phase, pastimes.tea.posture]).toEqual(["sitting", 1]);
    expect(picnic.mock.calls).toEqual([["clink"]]);
    pastimes.stepTea({ steps: 60 }, STAY);
    expect(picnic.mock.calls).toEqual([["clink"], ["pour"]]);
    pastimes.stepTea({ steps: 1 }, { ...STAY, strafe: 1 });
    expect(play.picnic.phase).toBe("packing");
    // The walker gets what is left of the picture.
    pastimes.stepTea({ steps: 90 }, STAY);
    expect(play.picnic.phase).toBe("idle");
    expect(pastimes.picnicSteps).toBeLessThan(90);
    expect(toys.picnic.group.visible).toBe(false);
  });
});

it("REQ-080 there is a picnic also when its model did not load", () => {
  const { play, press, pastimes, toys } = setup(barePicnic);
  press("KeyP");
  pastimes.stepTea({ steps: 95 }, STAY);
  expect([play.picnic.phase, toys.picnic.group.visible]).toEqual(["sitting", true]);
  press("KeyP");
  pastimes.stepTea({ steps: 90 }, STAY);
  expect([play.picnic.phase, toys.picnic.group.visible]).toEqual(["idle", false]);
});

describe("the cats (REQ-012)", () => {
  it("follow the player, bound after the pogo stick, and see no throw from the edge", () => {
    const { play, press, pastimes, update, person } = setup();
    const step = (view: "walk" | "car" = "walk") => {
      pastimes.stepCats({ seconds: 0.1, view });
      return update.mock.lastCall;
    };
    expect(step()).toEqual([0.1, person.walkerFrame, "walk", undefined]);
    expect(step("car")).toEqual([0.1, person.walkerFrame, "car", undefined]);
    play.toss = { vehicle: undefined, figure: thrownAt(0, 0) };
    expect(step()?.[2]).toBe("fly");
    play.toss = undefined;
    press("KeyJ");
    expect(step()?.[1]).toEqual({ ...person.walkerFrame, bounding: true });
  });

  it("come to the blanket once it lies there", () => {
    const { play, press, pastimes, update } = setup();
    press("KeyP");
    const seats = () => {
      pastimes.stepCats({ seconds: 0.1, view: "walk" });
      return update.mock.lastCall?.[3];
    };
    expect(seats()).toBeUndefined();
    pastimes.stepTea({ steps: 20 }, STAY);
    expect(seats()).toEqual(
      picnicSeats((play.picnic as Exclude<typeof play.picnic, typeof IDLE_PICNIC>).site),
    );
    pastimes.stepTea({ steps: 80 }, STAY);
    expect(play.picnic.phase).toBe("sitting");
    expect(seats()).toBeDefined();
  });
});

describe("the airplane (REQ-057)", () => {
  it("V starts it, and it is the one of the scene", () => {
    const { play, press, setMode, pastimes, toys } = setup();
    press("KeyV");
    expect(play.flight).toBeDefined();
    expect(setMode).toHaveBeenCalledExactlyOnceWith({ ground: "walk", flying: true });
    pastimes.show("fly");
    expect(toys.plane.group.visible).toBe(true);
    expect([pastimes.landing, pastimes.glide(1, STAY)]).toEqual([false, false]);
  });
});

it("REQ-104 asks the rules for each of them: another mode has none", () => {
  const { play, press, pastimes, allowed, update, person } = setup();
  const buttons = () => person.actions.shown("walk").map(({ button }) => button);
  expect(buttons()).toEqual(expect.arrayContaining(["pogo", "picnic", "fly"]));
  for (const action of ["pogo", "picnic", "fly"] as const) allowed.delete(action);
  for (const key of ["KeyJ", "KeyP", "KeyV"]) press(key);
  expect([play.pogo, play.picnic.phase, play.flight]).toEqual([undefined, "idle", undefined]);
  expect(buttons()).toEqual([]);
  pastimes.stepCats({ seconds: 0.1, view: "walk" });
  expect(update.mock.lastCall?.[2]).toBe("fly");
});

it("REQ-104 a player without pastimes walks from the first step on", () => {
  const none = NO_PASTIMES;
  none.show("walk");
  none.stand();
  none.leavePogo();
  none.bounce(moment(1), { ...STAY, jump: true });
  expect(none).toMatchObject({ landing: false, picnicSteps: 0, tea: { deploy: 0 } });
  expect(none.glide(1, STAY)).toBe(false);
});
