// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080, REQ-087, REQ-088: the life of the streets in the game: it comes late and with its shaders
// built, hangs on the layer of now, starts again after an error, and hears where the player is.
import type { InstancedMesh } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { honkGain } from "../../../../src/audio/bridge";
import type { Body, BodyKind } from "../../../../src/game/bodies";
import type { Game } from "../../../../src/game/features";
import type { Seat } from "../../../../src/game/play";
import { createParts } from "../../../../src/guard/parts";
import type { People } from "../../../../src/npc/scene";
import { streetLife } from "../../../../src/npc/street/feature";
import type { LifeStates } from "../../../../src/npc/street/life";
import { createNearBodies, openStreetLife } from "../../../../src/npc/street/open";
import { showSpeech } from "../../../../src/ui/speech";
import { fakePlayer, gameOfOne } from "../../game/players";
import { ONE, picture } from "../alone";
import { DT, GROUND, eyeAt, graph, longCanvas, peopleLayer } from "./street";

afterEach(() => {
  showSpeech(undefined);
  vi.unstubAllGlobals();
});
/** The shaders are built in a moment. */
const built = () => new Promise((done) => setTimeout(done, 0));

function setup(search = "", { compile = () => Promise.resolve() } = {}) {
  let hang: (people: People) => void = () => undefined;
  const log = vi.fn();
  const parts = createParts(log);
  const place = { x: 0, z: -100, state: "car", height: 0 };
  const state: { seat: Seat; held: boolean } = { seat: "red", held: false } as never;
  const audio = { shout: vi.fn(), lighter: vi.fn(), hush: vi.fn() };
  let street: { readonly street: LifeStates | null } | undefined;
  const game = {
    guard: parts,
    onPeople: (listener: typeof hang) => {
      hang = listener;
      listener(layer);
    },
    compile: vi.fn(compile),
    view: { add: ({ npc }: { npc: typeof street }) => (street = npc) },
    place: () => place,
    seat: () => state.seat,
    held: () => state.held,
    ear: () => ({ x: place.x, y: GROUND + 1, z: place.z }),
    groundAt: () => GROUND,
    audio,
    collider: { insideFootprint: () => false },
    bodiesNow: () => [],
    lanes: graph,
  };
  let layer = peopleLayer();
  picture(layer, DT, place, eyeAt(place));
  openStreetLife(gameOfOne(game), longCanvas, search);
  const speech = { say: vi.fn(), hush: vi.fn() };
  showSpeech(speech);
  const names = () => layer.object3d.children.map(({ name }) => name);
  const step = () => {
    picture(layer, DT, place, eyeAt(place));
  };
  /** Somebody sees a hedge break. */
  const witness = () => {
    const [one] = layer.simulation.states().pedestrians;
    if (!one) throw new Error("nobody");
    const { x, z, heading } = one;
    const at = { x: x + 3 * Math.sin(heading), z: z + 3 * Math.cos(heading) };
    layer.harm({ who: ONE, kind: "hedge", ...at, by: "vehicle" });
    step();
  };
  return {
    ...{ game, parts, log, place, state, audio, speech, names, step, witness },
    now: () => street?.street,
    layer: () => layer,
    /** The guard of the people has made a new layer. */
    renew() {
      const old = layer;
      layer = peopleLayer({ seed: 9 });
      picture(layer, DT, place, eyeAt(place));
      hang(layer);
      return old;
    },
  };
}
const OURS = ["Long speech bubbles", "NPC cigarette", "Dogs"];

describe("REQ-080 the life of the streets in the game", () => {
  it("loads late, and not for the scenes of the tests or without people", async () => {
    const add = vi.fn();
    const people = vi.fn((): unknown => ({}));
    const game = { scenes: true, people, late: { add } } as unknown as Game;
    streetLife(game);
    people.mockReturnValueOnce(undefined);
    streetLife({ ...game, scenes: false });
    expect(add).not.toHaveBeenCalled();
    const onPeople = vi.fn();
    const parts = {
      ...{ guard: createParts(vi.fn()), view: { add: vi.fn() } },
      ...{ lanes: graph, collider: { insideFootprint: () => false } },
      ...{ compile: () => Promise.resolve(), players: [fakePlayer(0)] },
    };
    streetLife({ ...game, ...parts, onPeople, scenes: false } as unknown as Game);
    expect(add.mock.calls.map(([name]) => name as string)).toEqual(["the life of the streets"]);
    vi.stubGlobal("location", { search: "" });
    await (add.mock.calls[0]?.[1] as () => Promise<void>)();
    expect(onPeople).toHaveBeenCalledOnce();
    // The long bubbles are written on a canvas of the page.
    const createElement = vi.fn(longCanvas);
    vi.stubGlobal("document", { createElement });
    (onPeople.mock.calls[0]?.[0] as (layer: People) => void)(peopleLayer());
    expect(createElement.mock.calls).toEqual([["canvas"]]);
  });

  it("joins the layer of the people once its shaders are built", async () => {
    let ready: () => void = () => undefined;
    const scene = setup("", { compile: () => new Promise<void>((done) => (ready = done)) });
    expect(scene.game.compile).toHaveBeenCalledTimes(3);
    expect(scene.names().filter((name) => OURS.includes(name))).toEqual([]);
    scene.step();
    expect(scene.now()?.dogs).toBeDefined();
    ready();
    await built();
    expect(scene.names().slice(-1)).toEqual(["Dogs"]);
  });

  it("makes a new one for each new layer, and leaves nothing on the old one", async () => {
    const scene = setup();
    await built();
    expect(scene.names().slice(-3)).toEqual(OURS);
    scene.witness();
    expect(scene.now()?.heard).toHaveLength(1);
    const old = scene.renew();
    await built();
    expect(old.object3d.children.some(({ name }) => OURS.includes(name))).toBe(false);
    expect(scene.names().slice(-3)).toEqual(OURS);
    expect(scene.now()?.heard).toEqual([]);
    old.harm({ who: ONE, kind: "hedge", x: 0, z: 0, by: "vehicle" });
    expect(scene.now()?.incidents).toEqual([]);
    scene.witness();
    expect(scene.now()?.heard).toHaveLength(1);
  });

  it("starts again after an error and then stays away; the people walk on", async () => {
    const scene = setup();
    await built();
    for (let i = 0; i < 2; i++) {
      scene.witness();
      scene.parts.breakNext("street life");
      scene.step();
      expect(scene.now()?.heard).toEqual([]);
      await built();
      expect(scene.names().filter((name) => OURS.includes(name))).toEqual(OURS);
    }
    scene.parts.breakNext("street life");
    scene.step();
    await built();
    expect(scene.now()).toBeNull();
    expect(scene.names().filter((name) => OURS.includes(name))).toEqual([]);
    expect(scene.parts.caught).toMatchObject([{ part: "street life", count: 3 }]);
    const { time } = scene.layer().simulation;
    scene.step();
    expect(scene.layer().simulation.time).toBeGreaterThan(time);
    // A new layer does not bring it back.
    scene.renew();
    expect(scene.now()).toBeNull();
  });
});

describe("REQ-088 what the player hears", () => {
  it("is as loud as a honk from there, and on the page", () => {
    const scene = setup();
    scene.witness();
    const [said] = scene.now()?.heard ?? [];
    const speaker = scene
      .layer()
      .simulation.states()
      .pedestrians.find(({ id }) => id === said?.speaker);
    const { x, z } = speaker ?? { x: 0, z: 0 };
    const far = Math.hypot(x - scene.place.x, 1, z - scene.place.z);
    const [gain, manner] = scene.audio.shout.mock.calls[0] as [number, string];
    expect(gain).toBeCloseTo(honkGain(far), 2);
    expect([manner, gain > 0]).toEqual(["talk", true]);
    expect(scene.speech.say).toHaveBeenCalledOnce();
    // The police take the player: nobody speaks on.
    expect(scene.audio.hush).not.toHaveBeenCalled();
    scene.state.held = true;
    scene.step();
    expect(scene.audio.hush).toHaveBeenCalledOnce();
  });

  it.each([
    ["red", false, 1],
    ["walk", false, 1],
    ["inside", false, 0],
    ["fly", false, 0],
    ["chute", false, 0],
    ["walk", true, 0],
  ] as const)("on the seat %s, held by the police: %s, are %d lines", (seat, held, lines) => {
    const scene = setup();
    Object.assign(scene.state, { seat, held });
    scene.witness();
    expect(scene.now()?.heard).toHaveLength(lines);
  });

  it("clicks when a driver lights a cigarette; ?smoke=1 makes the first one smoke", () => {
    const scene = setup("?smoke=1");
    const layer = scene.layer();
    const [car] = layer.simulation.cars;
    const [box] = layer.simulation.carBoxes();
    if (!car || !box) throw new Error("no car");
    Object.assign(scene.place, { x: box.x + 4, z: box.z + 8 });
    const hit = { point: [box.x, box.z + box.halfLength], normal: [0, 1], mass: 1500 } as const;
    layer.simulation.throwCar(car, 0, { ...hit, vx: 0, vz: -6 }, true, ONE);
    for (let i = 0; i < 30 / DT && scene.audio.lighter.mock.calls.length < 2; i++) scene.step();
    expect(scene.audio.lighter.mock.calls.map(([, flame]) => flame as boolean)).toEqual([
      false,
      true,
    ]);
    expect(scene.audio.lighter.mock.calls[0]?.[0]).toBeGreaterThan(0);
    const cigarette = layer.object3d.children.find(({ name }) => name === OURS[1]);
    expect((cigarette as InstancedMesh | undefined)?.visible ?? true).toBe(true);
  });

  it("counts near misses only at the wheel", () => {
    for (const [seat, misses] of [
      ["car", 1],
      ["foot", 0],
    ] as const) {
      const scene = setup();
      scene.place.state = seat;
      const { simulation } = scene.layer();
      const [one] = simulation.states().pedestrians;
      if (!one) throw new Error("nobody");
      for (let far = 14; far > -12; far -= 10 * DT) {
        const car = { x: one.x - 1, z: one.z + far, heading: Math.PI, speed: 10 };
        Object.assign(scene.place, { x: car.x, z: car.z });
        picture(scene.layer(), DT, { ...scene.place, car }, eyeAt(car));
      }
      expect(scene.now()?.incidents.length).toBe(misses);
    }
  });
});

describe("REQ-087 what stands in the way of a dog", () => {
  const box = (x: number): Body => ({ x, z: 0, heading: 0, halfLength: 2, halfWidth: 1, speed: 0 });

  it("is the police and the own vehicle now, and the parked cars near the player of a moment ago", () => {
    const asked: string[] = [];
    let parked = [box(10), box(140), box(160)];
    const place = { x: 0, z: 0 };
    const kinds: Partial<Record<BodyKind, () => Body[]>> = {
      parked: () => parked,
      vehicle: () => [box(1)],
      police: () => [box(2)],
      traffic: () => [box(3)],
      people: () => [box(4)],
    };
    const bodiesNow: Game["bodiesNow"] = (options) =>
      Object.entries(kinds).flatMap(([kind, bodies]) => {
        if (options?.without.includes(kind as BodyKind)) return [];
        asked.push(kind);
        return bodies();
      });
    const near = createNearBodies({ bodiesNow, players: [{ place: () => place } as never] });
    const xs = () => near().map(({ x }) => x);
    expect(xs()).toEqual([10, 140, 1, 2]);
    parked = [box(11)];
    // The parked cars are read again after 30 steps ...
    for (let i = 0; i < 30; i++) expect(xs()).toEqual([10, 140, 1, 2]);
    expect(xs()).toEqual([11, 1, 2]);
    expect(asked.filter((kind) => kind === "parked")).toHaveLength(2);
    // ... or at once when the player is somewhere else.
    parked = [box(12), box(170)];
    place.x = 19;
    expect(xs()).toEqual([11, 1, 2]);
    place.x = 21;
    expect(xs()).toEqual([12, 170, 1, 2]);
  });

  it("are the parked cars near each of two players, read again when one has moved (REQ-104)", () => {
    const box = (x: number) => ({ x, z: 0, heading: 0, halfLength: 2, halfWidth: 1 });
    let parked = [box(10), box(500), box(1010)];
    const bodiesNow = ({ without }: { without?: readonly string[] }) =>
      without?.includes("parked") ? [] : parked;
    const [red, blue] = [
      { x: 0, z: 0 },
      { x: 1000, z: 0 },
    ];
    for (const places of [
      [red, blue],
      [blue, red],
    ]) {
      parked = [box(10), box(500), box(1010)];
      blue.x = 1000;
      const players = places.map((place) => ({ place: () => place }) as never);
      const near = createNearBodies({ bodiesNow: bodiesNow as never, players });
      const xs = () => near().map(({ x }) => x);
      expect(xs()).toEqual([10, 1010]);
      parked = [box(11), box(1011)];
      expect(xs()).toEqual([10, 1010]);
      blue.x = 1021;
      expect(xs()).toEqual([11, 1011]);
      // Somebody who joins sees at once what is parked near them.
      parked = [box(500)];
      players.push({ place: () => ({ x: 510, z: 0 }) } as never);
      expect(xs()).toEqual([500]);
    }
  });
});
