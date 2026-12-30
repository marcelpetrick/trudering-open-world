// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: a player is made by a function, so there can be two; and how they change their seat.
import { BoxGeometry, Float32BufferAttribute, Scene } from "three";
import { createReadings } from "../../../src/ui/gauges";
import { describe, expect, it, vi } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { newCarSession, WRECK_SECONDS } from "../../../src/car/session";
import { redHatchback } from "../../../src/car/spec";
import { ACTIONS } from "../../../src/game/actionTable";
import { exitPlacement, START_MODE } from "../../../src/game/mode";
import { RADIUS } from "../../../src/game/walker";
import { MOVER_LAYER } from "../../../src/shadows";
import {
  createPerson,
  createSeats,
  isThrown,
  openFigure,
  refusalOf,
  type PersonOptions,
} from "../../../src/players/open";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "../game/flatGame";
import { lawOf } from "../game/players";

const DRIVING = { ground: "car", flying: false } as const;

function person(more: Partial<PersonOptions> = {}, blocked?: (x: number, z: number) => boolean) {
  const flat = flatGame(blocked && { blocked });
  const state = { inside: false, held: false, called: false };
  const made = createPerson({
    ...{ id: 0, spot: { x: 20, z: 5, heading: 1 }, pose: { x: 0, z: 0, heading: 0 } },
    vehicle: asVehicle(fakeVehicle()),
    places: { ...flat.world, contains: () => true, bodiesNow: flat.bodiesNow },
    ...{ inside: () => state.inside, held: () => state.held, called: () => state.called },
    ...{ notes: { show: vi.fn() }, gauges: createReadings() },
    ...more,
  });
  return { flat, state, made };
}

describe("a player", () => {
  it("stands on their feet beside their vehicle, and looks ahead", () => {
    const { made } = person();
    expect(made.play).toMatchObject({
      ...{ mode: START_MODE, orbit: { yaw: 1, pitch: 0.35, distance: 6 } },
      ...{ picnic: { phase: "idle" }, session: newCarSession({ x: 0, z: 0, heading: 0 }) },
    });
    expect(made.place()).toEqual({ state: "foot", x: 20, z: 5, heading: 1, speed: 0, height: 0 });
    expect(made.walkerFrame).toMatchObject({ x: 20, y: GROUND, z: 5, heading: 1 });
    expect(made.play.previousWalker).toBe(made.play.walker);
    expect([made.id, made.seat(), made.drawn()]).toEqual([0, "walk", made.walkerFrame]);
  });

  it("shares nothing with a second one", () => {
    const [first, second] = [person().made, person({ id: 1 }).made];
    second.placeWalker({ x: 1, z: 2 }, 3);
    second.actions.down("KeyW", false, undefined);
    second.play.mode = DRIVING;
    expect(first.place()).toMatchObject({ state: "foot", x: 20, z: 5 });
    expect(first.walkerFrame).toMatchObject({ x: 20, z: 5 });
    expect([...first.actions.pressed]).toEqual([]);
    expect([...second.actions.pressed]).toEqual(["KeyW"]);
    expect([second.id, second.seat()]).toEqual([1, "hatchback"]);
  });

  it("is where their vehicle, their airplane or their parachute is", () => {
    const { made, state } = person();
    const { play } = made;
    const at = { x: 1, y: GROUND + 7, z: 2, heading: 0 };
    play.mode = DRIVING;
    expect([made.place().state, made.drawn()]).toEqual(["car", play.car]);
    play.flight = { plane: { ...at, vx: 0, vz: 3 }, pose: at } as never;
    expect(made.place()).toMatchObject({ state: "plane", height: 7, speed: 3 });
    expect(made.drawn()).toBe(at);
    play.flight = undefined;
    play.mode = START_MODE;
    state.inside = true;
    expect(made.seat()).toBe("inside");
    state.inside = false;
    play.toss = { figure: at } as never;
    expect(made.place()).toMatchObject({ state: "chute", height: 7 });
    play.chute = { ...at, y: GROUND + 9 } as never;
    expect(made.place().height).toBe(9);
    play.chute = play.toss = undefined;
    play.picnic = { phase: "sitting" } as never;
    expect(made.place().state).toBe("picnic");
  });

  it("is put on their feet at a place, or in the air", () => {
    const { made } = person();
    made.placeWalker({ x: 3, z: 4 }, 2);
    expect(made.play.walker).toMatchObject({ x: 3, y: GROUND, z: 4, heading: 2 });
    made.placeWalker({ x: 3, z: 4 }, 2, 30);
    expect(made.play.previousWalker).toMatchObject({ y: 30 });
    expect(made.walkerFrame.y).toBe(30);
  });

  it("is held by the police and waits for their car as the game says, and then no key counts", () => {
    const { made, state } = person();
    const press = vi.fn();
    const [key = ""] = ACTIONS.honk.codes;
    const honk = () => {
      made.actions.down(key, false, undefined);
      made.actions.up(key, 0);
      return press.mock.calls.length;
    };
    made.actions.give("honk", { press });
    made.play.mode = DRIVING;
    expect([made.held(), made.called(), honk()]).toEqual([false, false, 1]);
    state.held = state.called = true;
    expect([made.held(), made.called(), honk()]).toEqual([true, true, 1]);
  });

  it("does not walk into their own vehicle", () => {
    const { made } = person();
    const { x, z } = made.walkerWorld.resolve(3, 0, 0.5, 0);
    expect(Math.abs(x)).toBeGreaterThan(redHatchback.width / 2);
    expect(z).toBeCloseTo(0, 1);
  });
});

it("somebody is thrown back from the edge with or without their vehicle (REQ-102)", () => {
  expect([
    isThrown({}),
    isThrown({ toss: {} as never }),
    isThrown({ toss: { vehicle: {} } as never }),
    isThrown({ toss: { figure: {} } as never }),
  ]).toEqual([false, false, true, true]);
});

describe("the figure of a player", () => {
  function setup() {
    const scene = new Scene();
    const { made, flat } = person();
    const { audio } = flat;
    return { scene, made, audio, figure: openFigure(made, { scene, audio }) };
  }

  it("is in the scene for the shadows that move, and stands where the walker is drawn", () => {
    const { scene, made, figure } = setup();
    const { group } = figure.character;
    expect(scene.children).toEqual([group]);
    expect(group.children[0]?.layers.isEnabled(MOVER_LAYER)).toBe(true);
    Object.assign(made.walkerFrame, { x: 5, y: 6, z: 7, heading: 2 });
    figure.stand();
    expect(group.position.toArray()).toEqual([5, 6, 7]);
    expect(group.rotation.toArray().slice(0, 3)).toEqual([0, 2, 0]);
  });

  it("may wear clothes of its own (REQ-104)", () => {
    const { made, audio } = setup();
    const body = new BoxGeometry();
    for (const name of ["skinIndex", "skinWeight"])
      body.setAttribute(name, new Float32BufferAttribute(new Array(4 * 24).fill(0), 4));
    const { character } = openFigure(made, { scene: new Scene(), audio }, body);
    expect(character.rig.mesh.geometry).toBe(body);
    expect(setup().figure.character.rig.mesh.geometry).not.toBe(body);
  });

  it("shows on foot and on the bicycle, and the engine runs in a car", () => {
    const { made, audio, figure } = setup();
    const { play } = made;
    const shown = () => {
      figure.show();
      return [figure.character.group.visible, audio.setMode.mock.lastCall];
    };
    expect(shown()).toEqual([true, ["walk"]]);
    play.mode = DRIVING;
    expect(shown()).toEqual([false, ["car"]]);
    play.vehicle = asVehicle(Object.assign(fakeVehicle(bicycle), { mount: vi.fn() }));
    expect(shown()).toEqual([true, ["walk"]]);
  });
});

describe("the seat of a player", () => {
  function setup(blocked?: (x: number, z: number) => boolean) {
    const { made, flat } = person({}, blocked);
    const police = lawOf({ busy: false });
    const order: string[] = [];
    const note = (name: string) => vi.fn<(...told: unknown[]) => void>(() => void order.push(name));
    const door = { refuse: vi.fn(() => false) };
    const taking = {
      ...{ giveBack: note("back"), press: vi.fn(() => false), offers: false },
      text: undefined as undefined | "text",
    };
    const parts = {
      figure: { show: note("figure") },
      pastimes: { show: note("pastimes"), stand: note("stand"), leavePogo: note("pogo") },
      showControls: note("keys"),
    };
    const seats = createSeats(
      made,
      { footing: flat.footing },
      { ...parts, taking: taking as never, refuses: refusalOf(made, { police, door: () => door }) },
    );
    const { play } = made;
    play.chase = {} as never;
    return { ...{ made, play, police, order, door, taking, seats }, ...parts };
  }
  const ON_FOOT = { ...START_MODE };

  it("changes: the figure, the keys and the view follow, and the picnic ends", () => {
    const { seats, play, order, pastimes } = setup();
    play.picnic = { phase: "settingUp", tick: 0 } as never;
    seats.set(DRIVING);
    expect(play.mode).toBe(DRIVING);
    expect(order).toEqual(["keys", "pastimes", "figure"]);
    expect(pastimes.show).toHaveBeenCalledExactlyOnceWith("car");
    expect(play).toMatchObject({ picnic: { phase: "idle" }, chase: undefined });
  });

  it("on foot is the one with the own vehicle again (REQ-101); a picnic goes on", () => {
    const { seats, play, order } = setup();
    play.picnic = { phase: "sitting", tick: 3 } as never;
    seats.set(ON_FOOT);
    expect(order).toEqual(["back", "keys", "pastimes", "figure"]);
    expect(play).toMatchObject({ picnic: { phase: "sitting" } });
  });

  it("stays the same: only the keys are shown again", () => {
    const { seats, play, order } = setup();
    seats.set(play.mode);
    expect(order).toEqual(["back", "keys"]);
    expect(play.chase).toBeDefined();
  });

  it("F takes a car of the street first (REQ-098)", () => {
    const { made, taking, play, order } = setup();
    taking.press.mockReturnValue(true);
    made.actions.down("KeyF", false, undefined);
    expect([play.mode.ground, order]).toEqual(["walk", []]);
  });

  it("F gets into the own vehicle within reach, off the pogo stick, and not into a wreck", () => {
    const { made, play, order } = setup();
    const press = () => {
      made.actions.down("KeyF", false, undefined);
      return play.mode.ground;
    };
    // 20 m away.
    expect(press()).toBe("walk");
    expect(order).not.toContain("stand");
    made.placeWalker({ x: 2, z: 0 }, 0);
    play.session = { ...play.session, wreck: WRECK_SECONDS };
    expect(press()).toBe("walk");
    play.session = { ...play.session, wreck: undefined };
    order.length = 0;
    expect(press()).toBe("car");
    expect(order.slice(0, 2)).toEqual(["stand", "pogo"]);
  });

  it("F gets out beside the door and looks ahead, but not in the air", () => {
    const { made, play } = setup();
    const { car } = play;
    play.mode = DRIVING;
    play.session = { ...play.session, car: { ...car, heading: 1, flight: {} as never } };
    made.actions.down("KeyF", false, undefined);
    expect(play.mode.ground).toBe("car");
    play.session = { ...play.session, car: { ...car, heading: 1 } };
    const spot = exitPlacement(play.car, RADIUS, () => true, redHatchback);
    made.actions.down("KeyF", false, undefined);
    expect(play.mode.ground).toBe("walk");
    expect(play.walker).toMatchObject({ x: spot?.x, z: spot?.z, heading: 1, y: heightAt() });
    expect(play.orbit.yaw).toBe(1);
  });

  it("F stays inside where no place beside the vehicle is free", () => {
    const { made, play } = setup(() => true);
    play.mode = DRIVING;
    const before = play.orbit;
    made.actions.down("KeyF", false, undefined);
    expect([play.mode.ground, play.orbit]).toEqual(["car", before]);
  });

  it.each<[string, (all: ReturnType<typeof setup>) => unknown]>([
    ["the police are busy with them", ({ police }) => (police.busy = true)],
    ["they hang under the parachute", ({ play }) => (play.chute = {} as never)],
    ["they fly back from the edge", ({ play }) => (play.toss = { vehicle: {} } as never)],
    ["a door refuses", ({ door }) => door.refuse.mockReturnValue(true)],
  ])("F does nothing while %s", (_, change) => {
    const all = setup();
    all.play.mode = DRIVING;
    change(all);
    all.seats.use();
    expect([all.play.mode.ground, all.order]).toEqual(["car", []]);
  });

  it("asks the police for the case of this player, and works without doors", () => {
    const { made, police } = setup();
    expect(police.of).toHaveBeenCalledExactlyOnceWith(made);
    expect(refusalOf(made, { police, door: () => undefined })()).toBe(false);
  });

  it("has a touch button to get in, but beside a wreck only for another car", () => {
    const { made, play, taking } = setup();
    const shown = (group: "walk" | "car") =>
      made.actions.shown(group).filter(({ button }) => /^(enter|exit)Car$/.test(button));
    expect(shown("walk")).toHaveLength(1);
    play.session = { ...play.session, wreck: WRECK_SECONDS };
    expect(shown("walk")).toEqual([]);
    Object.assign(taking, { offers: true, text: "text" });
    expect(shown("walk")).toEqual([{ button: "enterCar", text: "text" }]);
    play.mode = DRIVING;
    const [leave] = shown("car");
    expect(leave?.button).toBe("exitCar");
    expect(leave?.text).not.toBe("text");
  });
});
