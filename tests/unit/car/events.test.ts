// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-020, REQ-041, REQ-051, REQ-058, REQ-067: what each event of the player's vehicle does in the
// game, and that no event is taken for another one.
import { Group, Mesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createCarEvents, type EventHandlers, type EventOptions } from "../../../src/car/events";
import { crushPush } from "../../../src/car/crush";
import { newCarSession, type CarEvent } from "../../../src/car/session";
import { redHatchback, tank } from "../../../src/car/spec";
import { createStunts } from "../../../src/car/stunts";
import { distanceToCar, START_MODE } from "../../../src/game/mode";
import type { Play } from "../../../src/game/play";
import { RADIUS } from "../../../src/game/walker";
import { createCarEffects } from "../../../src/fx";
import { BLAST_REACH, cameraShake, crashShake, crashStrength } from "../../../src/fx/shake";
import type { Post } from "../../../src/street/posts";
import { ONE } from "../npc/alone";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "./../game/flatGame";
import { lawOf } from "../game/players";

const HOME = { x: 50, z: 60 };
const DRIVING: Play["mode"] = { ground: "car", flying: false };
/** A parked car 10 m ahead, across the way. */
const PARKED = { x: 0, z: 10, heading: 0, halfLength: 2, halfWidth: 1 };

interface Setup {
  readonly start?: Partial<Play>;
  readonly options?: Partial<Record<keyof EventOptions, unknown>>;
  readonly carDamage?: boolean;
  readonly effects?: object;
}

function setup({ start, options, carDamage = true, effects }: Setup = {}) {
  const vehicle = fakeVehicle();
  const flat = flatGame({}, { mode: DRIVING, vehicle: asVehicle(vehicle), ...start });
  const game = effects ? { ...flat, effects: effects as typeof flat.effects } : flat;
  const order: string[] = [];
  const [landOn, harm] = [vi.fn(), vi.fn()];
  const breaks = vi.fn((): unknown => undefined);
  const custody = { breakOff: vi.fn() };
  const posts = {
    at: vi.fn((): Partial<Post> | undefined => ({ radius: 0.5 })),
    knockByCar: vi.fn((): unknown => ({ kind: "lamp", id: 3 })),
  };
  const parts = {
    police: lawOf({ hit: vi.fn(), land: vi.fn(), busy: false, custody }),
    who: game,
    breakables: {
      drop: vi.fn((): number | undefined => 5),
      parkedCars: () => [PARKED],
      shoved: () => ["shoved"],
    },
    ...{ posts, breaking: { press: vi.fn(), breaks }, streetLife: { showShoved: vi.fn() } },
    ...{ panelDebris: { detach: vi.fn(), shatter: vi.fn() }, stunts: { land: vi.fn(() => 0.6) } },
    ...{ jumpNotice: { land: vi.fn() }, phases: [1, 2, 3, 4], home: HOME },
    ...{ otherShapes: () => 2, canStand: vi.fn(() => true), players: [game] as unknown[] },
    placeCar: vi.fn(() => order.push("place")),
    showKeys: vi.fn(() => order.push("keys")),
    page: { dispatchEvent: vi.fn((event: Event) => (order.push(event.type), true)) },
  };
  const events = createCarEvents(
    { ...game, npcs: { now: { landOn, harm } }, gameOptions: { current: { carDamage } } } as never,
    { ...parts, ...options } as unknown as EventOptions,
  );
  const { play } = game;
  const send = (...sent: CarEvent[]) => {
    events.apply({ session: play.session, events: sent });
  };
  return { ...game, ...parts, vehicle, events, send, order, landOn, harm, breaks, custody };
}

type Crash = Extract<CarEvent, { type: "crash" }>["crash"];
const crashOf = (more: Partial<Crash> = {}): CarEvent => ({
  type: "crash",
  crash: {
    ...{ kind: "tree", point: [0, 2], normal: [0, -1], impactSpeed: 9, cost: 12 },
    ...more,
  } as Crash,
});
const EXPLODE: CarEvent = { type: "explode", x: 0, z: 0, heading: 0 };
const respawn: CarEvent = {
  type: "respawn",
  car: newCarSession({ x: 0, z: 0, heading: 0 }).car,
};

describe("the names of the events", () => {
  it("each need a line of their own", () => {
    type Without<T extends CarEvent["type"]> = Omit<EventHandlers, T>;
    // @ts-expect-error -- without a line for the landing the table is not complete
    const incomplete: EventHandlers = {} as Without<"land">;
    // @ts-expect-error -- no event of the car has this name
    const unknown: keyof EventHandlers = "takeoff";
    expect([incomplete, unknown]).toBeDefined();
  });

  it("are never taken for the new vehicle after a wreck", () => {
    const { send, vehicle, events } = setup();
    expect(() => {
      send({ type: "takeoff" } as unknown as CarEvent);
    }).toThrow(TypeError);
    expect(vehicle.repair).not.toHaveBeenCalled();
    expect(events.respawns).toBe(0);
  });

  it("go to the page, each after its work and the buttons", () => {
    const { send, order, page, showKeys } = setup();
    send(crashOf(), respawn);
    expect(order).toEqual(["place", "keys", "car-event", "keys", "car-event"]);
    const details = page.dispatchEvent.mock.calls.map(
      ([event]) => (event as CustomEvent<CarEvent>).detail,
    );
    expect(details).toEqual([crashOf(), respawn]);
    expect(showKeys).toHaveBeenCalledTimes(2);
  });

  it("come after the new session", () => {
    const { play, events, vehicle } = setup();
    const session = newCarSession({ x: 3, z: 4, heading: 0 });
    events.apply({ session, events: [crashOf()] });
    expect(play.session).toBe(session);
    expect(vehicle.dent.mock.calls[0]?.[0]).toBe(session.car);
  });
});

describe("a take-off (REQ-067)", () => {
  const FLIGHT = { y: 1, climb: 4, above: 0.8, top: 0.8, seconds: 0.02, length: 0.3 };
  const session = (z: number, flight?: typeof FLIGHT) => {
    const made = newCarSession({ x: 0, z, heading: 0 });
    return flight ? { ...made, car: { ...made.car, flight } } : made;
  };

  it("goes to the page once, with the place on the ground before it", () => {
    const { events, page, play, showKeys } = setup();
    const told = () =>
      page.dispatchEvent.mock.calls.map(([event]) => event as WindowEventMap["take-off"]);
    play.session = session(3);
    events.apply({ session: session(3.3, FLIGHT), events: [] });
    expect(told().map(({ type }) => type)).toEqual(["take-off"]);
    expect(told()[0]?.detail).toEqual({ from: session(3).car, car: play.car });
    // In the air, at the landing and on the ground there is no other one.
    events.apply({ session: session(3.6, FLIGHT), events: [] });
    events.apply({ session: session(3.9), events: [] });
    events.apply({ session: session(4.2), events: [] });
    expect(told()).toHaveLength(1);
    events.apply({ session: session(4.5, FLIGHT), events: [] });
    expect(told()).toHaveLength(2);
    // It is no event of the vehicle itself.
    expect(showKeys).not.toHaveBeenCalled();
  });
});

describe("a crash", () => {
  it("is heard, dents the vehicle where it stands and shows its damage", () => {
    const { send, audio, vehicle, play, events, police, placeCar } = setup();
    const event = crashOf();
    send(event);
    expect(audio.impact.mock.calls).toEqual([["crash", 9]]);
    expect(placeCar).toHaveBeenCalledExactlyOnceWith(0);
    expect(vehicle.dent.mock.calls).toEqual([[play.car, (event as { crash: Crash }).crash]]);
    expect(vehicle.showDamage.mock.calls).toEqual([[play.session.damage, 0, events.separation]]);
    expect(police.hit).not.toHaveBeenCalled();
  });

  it("leaves no dent when it costs nothing (REQ-052)", () => {
    const { send, vehicle } = setup();
    send(crashOf({ cost: 0 }));
    expect(vehicle.dent).not.toHaveBeenCalled();
    expect(vehicle.showDamage).toHaveBeenCalledOnce();
  });

  it("into a post knocks it over with the way that the car had before (REQ-041)", () => {
    const { send, posts, police, play, events } = setup();
    play.session = newCarSession({ x: 0, z: 0, heading: Math.PI / 2 });
    events.mark();
    play.session = newCarSession({ x: 0, z: 0, heading: 0 });
    const event = crashOf({ kind: "post" });
    send(event);
    const [contact, travel] = posts.knockByCar.mock.calls[0] as unknown as [unknown, number[]];
    expect(contact).toBe((event as { crash: Crash }).crash);
    expect(travel[0]).toBeCloseTo(1, 9);
    expect(police.hit.mock.calls).toEqual([["lamp", 3]]);
    posts.knockByCar.mockReturnValue(undefined);
    send(event);
    expect(police.hit).toHaveBeenCalledTimes(1);
  });

  it("into a parked car is a hit that the police count, into a house it is none (REQ-051)", () => {
    const { send, police } = setup();
    send(crashOf({ kind: "building", point: [0, 8] }));
    expect(police.hit.mock.calls).toEqual([["parked", 0]]);
    send(crashOf({ kind: "building", point: [30, 8] }));
    expect(police.hit).toHaveBeenCalledTimes(1);
  });
});

describe("what comes off the vehicle (REQ-038)", () => {
  it("flies with the car before the crash and sounds as hard as the crash", () => {
    const { send, events, play, panelDebris, audio } = setup();
    const { separation } = events;
    const [hinge, pane] = [new Group(), new Mesh()];
    play.session = { ...play.session, car: { ...play.car, speed: -4 } };
    separation.detach("frontLeft", hinge);
    separation.shatter("windscreen" as never, pane);
    expect(panelDebris.detach.mock.calls).toEqual([["frontLeft", hinge, play.car, undefined]]);
    expect(panelDebris.shatter.mock.calls).toEqual([[pane, play.car]]);
    expect(audio.impact.mock.calls).toEqual([
      ["debris", 4],
      ["glass", 4],
    ]);
    events.mark();
    const before = play.car;
    play.session = newCarSession({ x: 1, z: 1, heading: 0 });
    send(crashOf());
    separation.detach("frontLeft", hinge);
    separation.shatter("windscreen" as never, pane);
    expect(panelDebris.detach.mock.calls[1]?.[3]).toMatchObject({ car: before, impactSpeed: 9 });
    expect(audio.impact.mock.calls.slice(-2)).toEqual([
      ["debris", 9],
      ["glass", 9],
    ]);
  });
});

describe("the tank rolls over something (REQ-058)", () => {
  const obstacle = {};
  const crush = (kind: "post" | "parked"): CarEvent =>
    ({ type: "crush", kind, x: 1, z: 5, speed: 6, obstacle }) as unknown as CarEvent;

  it("presses a parked car flat: it leaves the grid, is heard and counts as a hit", () => {
    const all = setup();
    all.send(crush("parked"));
    expect(all.breakables.drop).toHaveBeenCalledExactlyOnceWith(obstacle);
    expect(all.effects.bump).toHaveBeenCalledExactlyOnceWith(crashStrength(6) / 2, { id: 0 });
    expect(all.effects.dust).toHaveBeenCalledExactlyOnceWith({ x: 1, y: GROUND, z: 5 }, 14);
    expect(all.audio.impact.mock.calls).toEqual([["crash", crushPush("parked", 6)]]);
    expect(all.streetLife.showShoved).toHaveBeenCalledExactlyOnceWith(["shoved"], 2);
    expect(all.police.hit.mock.calls).toEqual([["parked", 5]]);
  });

  it("counts nothing for a car that is no parked one, and needs no street", () => {
    const other = setup();
    other.breakables.drop.mockReturnValue(undefined);
    other.send(crush("parked"));
    expect(other.police.hit).not.toHaveBeenCalled();
    expect(other.streetLife.showShoved).not.toHaveBeenCalled();
    const bare = setup({ options: { streetLife: undefined } });
    bare.send(crush("parked"));
    expect(bare.police.hit).toHaveBeenCalledOnce();
  });

  it("breaks a post at its rim, on the side of the tank", () => {
    const { send, posts, police, audio } = setup();
    send(crush("post"));
    const [contact] = posts.knockByCar.mock.calls[0] as unknown as [Crash];
    expect(contact.point[0]).toBeCloseTo(1, 9);
    expect(contact.point[1]).toBeCloseTo(4.5, 9);
    expect(contact.normal[1]).toBeCloseTo(-1, 9);
    expect(contact.impactSpeed).toBe(crushPush("post", 6));
    expect(police.hit.mock.calls).toEqual([["lamp", 3]]);
    expect(audio.impact).not.toHaveBeenCalled();
    posts.at.mockReturnValue(undefined);
    send(crush("post"));
    expect(posts.knockByCar).toHaveBeenCalledTimes(1);
  });
});

describe("a jump (REQ-067)", () => {
  const roof = (kind: string): CarEvent =>
    ({ type: "roof", roof: { kind, id: 9 }, point: [1, 2], speed: 7 }) as unknown as CarEvent;

  it("that ends on a car presses that one down, by its kind", () => {
    const all = setup();
    all.send(roof("traffic"));
    expect(all.landOn).toHaveBeenCalledExactlyOnceWith(9, [1, 2], 7, redHatchback, ONE);
    expect(all.breaking.press).not.toHaveBeenCalled();
    all.send(roof("parked"));
    expect(all.landOn).toHaveBeenCalledOnce();
    expect(all.breaking.press).toHaveBeenCalledExactlyOnceWith(9, [1, 2], 7, redHatchback.mass);
    expect(all.police.hit.mock.calls).toEqual([
      ["traffic", 9],
      ["parked", 9],
    ]);
    all.send(roof("police"));
    expect(all.police.hit).toHaveBeenCalledTimes(2);
    expect(all.police.land.mock.calls).toEqual([[9, 7]]);
    expect(all.effects.bump.mock.calls).toEqual(Array(3).fill([crashStrength(7), { id: 0 }]));
  });

  it("is heard at its end, and its length is on the page", () => {
    const land = { type: "land", length: 12, seconds: 1, speed: 4 } as unknown as CarEvent;
    const { send, audio, stunts, jumpNotice, play } = setup();
    send(land);
    expect(stunts.land).toHaveBeenCalledExactlyOnceWith(play.car, redHatchback, 4, ONE);
    expect(audio.wheelThump).toHaveBeenCalledExactlyOnceWith(0.6);
    expect(jumpNotice.land).toHaveBeenCalledExactlyOnceWith(land);
    const quiet = setup({ options: { stunts: undefined } });
    quiet.send(land);
    expect(quiet.audio.wheelThump).toHaveBeenCalledExactlyOnceWith(0);
  });
});

describe("what the player breaks, for those who see it (REQ-088)", () => {
  const strike = ({ events }: ReturnType<typeof setup>) =>
    events.breaks({}, { point: [1, 2] } as never, {} as never, 0, { mass: 1, width: 2 });

  it("is told with its kind and place when something gives way to the vehicle", () => {
    const all = setup();
    expect(strike(all)).toBeUndefined();
    expect(all.harm).not.toHaveBeenCalled();
    const done = { kind: "hedge", point: [3, 4], share: 0.9 };
    all.breaks.mockReturnValue(done);
    expect(strike(all)).toBe(done);
    expect(all.breaks.mock.calls[1]).toEqual([{}, { point: [1, 2] }, {}, 0, { mass: 1, width: 2 }]);
    expect(all.harm.mock.calls).toEqual([[{ who: ONE, kind: "hedge", x: 3, z: 4, by: "vehicle" }]]);
  });

  it("is not theirs when nobody is at the wheel: a car that rolls on", () => {
    const rolling = setup({ start: { mode: START_MODE } });
    rolling.breaks.mockReturnValue({ kind: "hedge", point: [3, 4] });
    strike(rolling);
    rolling.send(
      crashOf({ kind: "post", point: [5, 6] }),
      { type: "crush", kind: "parked", x: 1, z: 5, speed: 6, obstacle: {} } as unknown as CarEvent,
      {
        type: "roof",
        roof: { kind: "parked", id: 9 },
        point: [1, 2],
        speed: 7,
      } as unknown as CarEvent,
    );
    expect(rolling.harm).not.toHaveBeenCalled();
  });

  it("is a post that falls, a car under the tank and a parked car under the jump", () => {
    const all = setup();
    const { send, harm, posts } = all;
    send(crashOf({ kind: "post", point: [5, 6] }));
    posts.knockByCar.mockReturnValue(undefined);
    send(crashOf({ kind: "post" }));
    const crushed = { type: "crush", kind: "parked", x: 1, z: 5, speed: 6, obstacle: {} };
    send(crushed as unknown as CarEvent);
    all.breakables.drop.mockReturnValue(undefined);
    send(crushed as unknown as CarEvent);
    const roof = (kind: string) =>
      ({ type: "roof", roof: { kind, id: 9 }, point: [1, 2], speed: 7 }) as unknown as CarEvent;
    send(roof("parked"), roof("traffic"), roof("police"));
    expect(harm.mock.calls).toEqual([
      [{ who: ONE, kind: "lamp", x: 5, z: 6, by: "vehicle" }],
      [{ who: ONE, kind: "parkedCar", x: 1, z: 5, by: "vehicle" }],
      [{ who: ONE, kind: "parkedCar", x: 1, z: 2, by: "vehicle" }],
    ]);
  });

  it("is told to nobody when there are no people", () => {
    const events = createCarEvents(
      { ...setup(), npcs: { now: undefined } } as never,
      {
        police: lawOf({}),
        breaking: { breaks: () => ({ kind: "hedge", point: [3, 4] }) },
      } as never,
    );
    expect(() =>
      events.breaks({}, {} as never, {} as never, 0, { mass: 1, width: 2 }),
    ).not.toThrow();
  });
});

describe("an explosion (REQ-020)", () => {
  it("throws the driver out beside the wreck, with the wreck in view", () => {
    const { send, vehicle, effects, play, setMode, placeWalker, custody, events } = setup();
    send(EXPLODE);
    expect(vehicle.burn).toHaveBeenCalledOnce();
    expect(effects.explode).toHaveBeenCalledExactlyOnceWith(
      ...[{ x: 0, y: GROUND, z: 0 }, heightAt, { id: 0 }],
    );
    expect(events.explosions).toBe(1);
    expect(placeWalker).toHaveBeenCalledOnce();
    expect(distanceToCar(play.walker, play.car, redHatchback)).toBeGreaterThan(RADIUS);
    const { x, z } = play.walker;
    expect(play.orbit.yaw).toBeCloseTo(Math.atan2(-x, -z) + Math.PI / 6, 9);
    expect(setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
    expect(custody.breakOff).not.toHaveBeenCalled();
  });

  it("leaves a player on foot where they are", () => {
    const { send, setMode, placeWalker, effects } = setup({ start: { mode: START_MODE } });
    send(EXPLODE);
    expect(effects.explode).toHaveBeenCalledOnce();
    expect(placeWalker).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
  });

  it("ends an arrest scene (REQ-061)", () => {
    const custody = { breakOff: vi.fn() };
    const { send } = setup({
      options: { police: lawOf({ hit: vi.fn(), land: vi.fn(), busy: true, custody }) },
    });
    send(EXPLODE);
    expect(custody.breakOff).toHaveBeenCalledOnce();
  });

  it("puts the player where they got in, or at the start, when no place beside it is free", () => {
    // The walker waits 20 m away; only that place is free.
    const there = setup({ options: { canStand: (x: number) => x > 15 } });
    there.send(EXPLODE);
    expect(there.placeWalker.mock.calls[0]?.[0]).toMatchObject({ x: 20, z: 0 });
    const nowhere = setup({ options: { canStand: () => false } });
    nowhere.send(EXPLODE);
    expect(nowhere.placeWalker.mock.calls[0]?.[0]).toBe(HOME);
  });

  it("throws the driver of the tank clear of the tank", () => {
    const { send, play } = setup({ start: { vehicle: asVehicle(fakeVehicle(tank)) } });
    send(EXPLODE);
    expect(distanceToCar(play.walker, play.car, tank)).toBeGreaterThan(RADIUS);
  });
});

describe("the new vehicle after the wreck (REQ-020)", () => {
  it("is whole, its wheels stand at the start, and the smoke is gone", () => {
    const { send, vehicle, phases, effects, events } = setup();
    send(respawn);
    expect(vehicle.repair).toHaveBeenCalledOnce();
    expect(phases).toEqual([0, 0, 0, 0]);
    expect(effects.clear).toHaveBeenCalledExactlyOnceWith(ONE);
    expect(events.respawns).toBe(1);
  });
});

describe("a car of the traffic (REQ-026)", () => {
  const hit = { kind: "car", point: [0, 2], normal: [0, -1], impactSpeed: 9 } as const;

  it("damages the vehicle, shakes the view and counts as a hit", () => {
    const { events, play, police, effects, vehicle } = setup();
    events.hitTraffic({ ...hit, id: 8 });
    expect(play.session.damage.health).toBeLessThan(100);
    expect(vehicle.dent).toHaveBeenCalledOnce();
    expect(effects.bump).toHaveBeenCalledExactlyOnceWith(crashStrength(9), { id: 0 });
    expect(police.hit.mock.calls).toEqual([["traffic", 8]]);
  });

  it("counts nothing without its number, and costs nothing with car damage off (REQ-052)", () => {
    const { events, play, police, vehicle } = setup({ carDamage: false });
    events.hitTraffic(hit);
    expect(police.hit).not.toHaveBeenCalled();
    expect(play.session.damage.health).toBe(100);
    expect(vehicle.dent).not.toHaveBeenCalled();
  });
});

describe("REQ-104 the shake of the view with two players", () => {
  const RIVAL = { id: 1 };
  const NOWHERE = { x: 0, y: 0, z: 0 };
  const sent = {
    crush: { type: "crush", kind: "parked", x: 1, z: 5, speed: 20, obstacle: {} },
    roof: { type: "roof", roof: { kind: "traffic", id: 9 }, point: [1, 2], speed: 20 },
    land: { type: "land", length: 12, seconds: 1, speed: 20 },
  } as unknown as Record<string, CarEvent>;
  /** The real effects, and the shake of both, seen from so far (m) beside the vehicle of the first. */
  function shaken(mode: Play["mode"], happens: (all: ReturnType<typeof setup>) => void, count = 2) {
    const effects = createCarEffects(7);
    const stunts = createStunts({
      ...{ parent: new Group(), groundAt: heightAt, softAt: () => 0, effects, eyes: () => [] },
    });
    const all = setup({
      ...{ start: { mode }, effects },
      options: { stunts, players: Array(count).fill({}) },
    });
    happens(all);
    effects.update(0);
    effects.update(0.05);
    return (metres: number) =>
      [ONE, RIVAL].map((whom) => effects.shake(whom, new Vector3(metres, GROUND, 0)));
  }
  const ram = ({ events }: ReturnType<typeof setup>) => {
    events.hitTraffic({ kind: "car", point: [0, 2], normal: [0, -1], impactSpeed: 20 });
  };
  const bumps = [
    ["a hit", ram, crashStrength(20)],
    ["a car under the tank", ({ send }) => send(sent.crush as CarEvent), crashStrength(20) / 2],
    ["the roof of a car", ({ send }) => send(sent.roof as CarEvent), crashStrength(20)],
    ["a landing", ({ send }) => send(sent.land as CarEvent), 0.6],
  ] as [string, (all: ReturnType<typeof setup>) => void, number][];

  it.each(bumps)("%s is felt by who sits in it, and in an empty one by nobody", (_, hit, power) => {
    const own = crashShake(0.05, power);
    expect(shaken(DRIVING, hit)(0)).toEqual([own, NOWHERE]);
    expect(shaken(START_MODE, hit)(0)).toEqual([NOWHERE, NOWHERE]);
    // A player alone feels it as before.
    expect(shaken(START_MODE, hit, 1)(0)[0]).toEqual(own);
  });

  it("a blast is felt in full by who sat in it, and that of an empty one by distance", () => {
    const blast = ({ send }: ReturnType<typeof setup>) => {
      send(EXPLODE);
    };
    const [full, half] = [1, 0.5].map((share) => cameraShake(0.05, share));
    expect(shaken(DRIVING, blast)(500)).toEqual([full, NOWHERE]);
    const empty = shaken(START_MODE, blast);
    expect(empty(500)).toEqual([NOWHERE, NOWHERE]);
    expect(empty(BLAST_REACH / 2)).toEqual([half, half]);
    expect(shaken(START_MODE, blast, 1)(500)[0]).toEqual(full);
  });
});
