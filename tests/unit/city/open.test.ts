// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the town as main.ts opens it: what stands in the streets and breaks, the people and the
// traffic, the police, and what has lamps at night.
import { type Camera, Group, Mesh, Object3D, PerspectiveCamera, Scene } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { createGarage } from "../../../src/car/change";
import { redHatchback } from "../../../src/car/spec";
import { buildStartVehicle } from "../../../src/car/startVehicles";
import {
  lampsOf,
  openCrowd,
  openGarage,
  openSoftGround,
  openStreets,
  type CrowdHost,
  type LampHost,
  type StreetsHost,
} from "../../../src/city/open";
import { loadSoftGround } from "../../../src/fx/softGround";
import { createParts } from "../../../src/guard/parts";
import {
  createNpcLayer,
  loadRoadGraph,
  type NpcLayerOptions,
  type WreckFx,
} from "../../../src/npc";
import { createJunctionLights, planSignals } from "../../../src/npc/lights";
import { loadSquad } from "../../../src/police/lateSquad";
import { createSquad } from "../../../src/police/squad";
import { MOVER_LAYER } from "../../../src/shadows";
import { createBreakables } from "../../../src/street/breakables";
import { createBreakScene } from "../../../src/street/breakScene";
import { createFenceBetween } from "../../../src/street/fenceBetween";
import { emptyStreetLife } from "../../../src/street/furniture";
import { installRamps } from "../../../src/street/installRamps";
import { createPieces } from "../../../src/street/pieces";
import type { Player } from "../../../src/players/player";
import type { Ramp } from "../../../src/street/ramps";
import { createPoliceBanner } from "../../../src/ui/policeBanner";
import { fakePlayer, lawOf } from "../game/players";

const made = vi.hoisted(() => ({ model: {} as never, stage: {} as never }));
vi.mock("../../../src/fx/softGround", () => ({ loadSoftGround: vi.fn() }));
vi.mock("../../../src/car/change", () => ({ createGarage: vi.fn() }));
vi.mock("../../../src/car/startVehicles", () => ({ buildStartVehicle: vi.fn() }));
vi.mock("../../../src/npc", () => ({ createNpcLayer: vi.fn(), loadRoadGraph: vi.fn() }));
vi.mock("../../../src/npc/lights", () => ({ createJunctionLights: vi.fn(), planSignals: vi.fn() }));
vi.mock("../../../src/police/squad", () => ({ createSquad: vi.fn() }));
vi.mock("../../../src/police/model", () => ({ createPoliceModel: () => made.model }));
vi.mock("../../../src/police/arrestStage", () => ({ createArrestStage: vi.fn(() => made.stage) }));
vi.mock("../../../src/ui/policeBanner", () => ({ createPoliceBanner: vi.fn(() => "banner") }));
vi.mock("../../../src/street/installRamps", () => ({ installRamps: vi.fn() }));
vi.mock("../../../src/street/fenceBetween", () => ({ createFenceBetween: vi.fn(() => "fences") }));
vi.mock("../../../src/street/breakables", async (load) => {
  const real = await load<typeof import("../../../src/street/breakables")>();
  return { ...real, createBreakables: vi.fn(real.createBreakables) };
});
vi.mock("../../../src/street/breakScene", async (load) => {
  const real = await load<typeof import("../../../src/street/breakScene")>();
  return { ...real, createBreakScene: vi.fn(real.createBreakScene) };
});
vi.mock("../../../src/street/pieces", async (load) => {
  const real = await load<typeof import("../../../src/street/pieces")>();
  return { ...real, createPieces: vi.fn(real.createPieces) };
});

beforeEach(() => {
  vi.clearAllMocks();
});

const guardOf = () => ({
  ...createParts(() => undefined),
  missing: vi.fn<(text: string) => void>(),
});
/** The first thing that a mocked function was given. */
const given = <A extends readonly unknown[]>(call: { mock: { calls: readonly A[] } }): A[0] => {
  const [first] = call.mock.calls;
  if (!first) throw new Error("nobody called it");
  return first[0];
};

describe("REQ-081 the soft ground", () => {
  const files = { landclass: "land.png", ground: "ground.webp" };
  function setup(more: object = {}) {
    const fetchFile = vi.fn((url: URL) => Promise.resolve(new Response(url.pathname)));
    const covers: Record<number, string> = { 1: "other", 2: "carriageway" };
    const world = {
      ...{ files, fetchFile, area: { bounds: "bounds" } },
      manifestUrl: new URL("https://game.example/world/manifest.json"),
      roads: { coverAt: (x: number) => covers[x] },
      ...more,
    };
    const ramps: Ramp[] = [];
    const missing = vi.fn<(text: string) => void>();
    vi.mocked(loadSoftGround).mockResolvedValue((x) => x / 10);
    const soft = openSoftGround({ world, ramps, missing } as never);
    return { soft, ramps, missing, fetchFile };
  }

  it("is read once, when somebody drives first", async () => {
    const { soft, fetchFile } = setup();
    expect(soft.known).toBe(false);
    expect(soft.at(5, 0)).toBeUndefined();
    soft.read();
    soft.read();
    await vi.waitFor(() => expect(soft.known).toBe(true));
    expect(fetchFile.mock.calls.map(([url]) => url.pathname)).toEqual([
      ...["/world/land.png", "/world/ground.webp"],
    ]);
    const [land, photo, bounds] = vi.mocked(loadSoftGround).mock.calls[0] ?? [];
    expect([await land?.text(), await photo?.text(), bounds]).toEqual([
      ...["/world/land.png", "/world/ground.webp", "bounds"],
    ]);
    expect(soft.at(5, 0)).toBe(0.5);
  });

  it("is hard on a road and a ramp, and soft on a drawn verge", () => {
    const { soft, ramps } = setup();
    expect([soft.at(1, 0), soft.at(2, 0)]).toEqual([1, 0]);
    ramps.push({ x: 1, z: 0, heading: 0, length: 4, width: 4, height: 1 } as unknown as Ramp);
    expect(soft.at(1, 0)).toBe(0);
  });

  it.each([{ landclass: "land.png" }, { ground: "ground.webp" }])(
    "is unknown when the world has only %j",
    (some) => {
      const { soft, fetchFile } = setup({ files: some });
      soft.read();
      expect(fetchFile).not.toHaveBeenCalled();
      expect(soft.known).toBe(false);
    },
  );

  it("is hard without roads, and an error in the map is only told", async () => {
    const { soft, missing } = setup({ roads: undefined });
    vi.mocked(loadSoftGround).mockRejectedValue(new Error("no canvas"));
    soft.read();
    await vi.waitFor(() => expect(missing).toHaveBeenCalledOnce());
    expect(given(missing)).toContain("The map of the soft ground");
    expect(soft.at(1, 0)).toBe(0);
  });
});

describe("REQ-059 what stands in the streets", () => {
  function setup(more: object = {}) {
    const [scene, guard] = [new Scene(), guardOf()];
    const part = guard.part("effects", { off: vi.fn() });
    const fx = { part, groups: [] as Object3D[] };
    const roads = { surfaceAt: (x: number) => (x === 1 ? "carriageway" : "other") };
    const world = {
      ...{ trees: [], heightAt: () => 0, roads },
      carGrid: createCarCollisionGrid([]),
    };
    const sign = { x: 30, z: 40, ref: 0 };
    const street = { ...emptyStreetLife(), lamps: [[50, 60]] };
    const host = { scene, world, streetData: street, signs: { signs: [sign] }, fx, guard, ...more };
    return { scene, guard, fx, street, streets: openStreets(host as unknown as StreetsHost) };
  }

  it("has the posts as obstacles for vehicles, and the pieces that fly in the scene", () => {
    const { streets, street, scene, fx } = setup();
    expect(streets.street).toBe(street);
    expect(streets.posts.posts.length).toBeGreaterThan(0);
    for (const { x, z } of streets.posts.posts) {
      const items = [...streets.breakables.grid.cells.values()].flat();
      expect(items).toContainEqual(expect.objectContaining({ x, z, kind: "post" }));
    }
    expect(scene.children).toEqual([streets.pieces.mesh]);
    expect(fx.groups).toEqual([streets.pieces.mesh]);
  });

  it("knows the carriageway, and none without roads", () => {
    setup();
    const { onStreet } = given(vi.mocked(createBreakables));
    expect([onStreet?.(1, 0), onStreet?.(2, 0)]).toEqual([true, false]);
    vi.mocked(createBreakables).mockClear();
    const world = { trees: [], heightAt: () => 0, carGrid: createCarCollisionGrid([]) };
    setup({ world });
    expect(given(vi.mocked(createBreakables)).onStreet?.(1, 0)).toBe(false);
  });

  it("is empty when the data of the streets did not load", () => {
    const { streets } = setup({ streetData: undefined, signs: { signs: [] } });
    expect(streets.street).toEqual(emptyStreetLife());
    expect(streets.posts.posts).toEqual([]);
  });

  it("REQ-080 goes on without the pieces and without the bark", async () => {
    const { streets, guard } = setup();
    given(vi.mocked(createPieces)).warn(new Error("offline"));
    streets.barkMissing(new Error("404"));
    expect(guard.missing.mock.calls).toEqual([
      ["The flying pieces do not load: offline"],
      ["The torn bark does not load: 404"],
    ]);
    guard.breakNext("effects");
    await expect(streets.pieces.load()).resolves.toBeUndefined();
  });
});

const LANES = { lanes: "lanes", walk: "walk" };
interface Setup {
  readonly scenes?: boolean;
  readonly search?: string;
  readonly webdriver?: boolean;
  /** The lanes do not load. */
  readonly lost?: boolean;
  /** The driving of the police cars does not load. */
  readonly noSquad?: boolean;
  readonly more?: object;
  readonly world?: object;
  readonly streetData?: object | undefined;
}

async function crowd(from: Setup = {}) {
  const { scenes = false, search = "", webdriver = false, lost = false, more = {} } = from;
  const order: string[] = [];
  const scene = new Scene();
  const guard = guardOf();
  const layer = {
    ...{ object3d: new Group(), dispose: vi.fn(), scatter: vi.fn(), ownShapes: 2 },
    ...{ rehearse: vi.fn(), collideCar: vi.fn(), simulation: {} },
  };
  vi.mocked(createNpcLayer).mockReturnValue(layer as never);
  if (lost) vi.mocked(loadRoadGraph).mockRejectedValue(new Error("404"));
  else vi.mocked(loadRoadGraph).mockResolvedValue(LANES as never);
  const plan = { crossings: "crossings", signals: "phases" };
  vi.mocked(planSignals).mockReturnValue(plan as never);
  const junctions = { lights: "lights", walkLight: "walkLight", darken: vi.fn() };
  vi.mocked(createJunctionLights).mockReturnValue(junctions as never);
  const warmUp = vi.fn(() => void order.push("trial chase"));
  vi.mocked(createSquad).mockReturnValue({ warmUp } as never);
  vi.mocked(installRamps).mockImplementation(() => void order.push("ramps"));
  const [model, stage] = [1, 2].map(() => ({ group: new Group().add(new Mesh()), ownShapes: 5 }));
  made.model = model as never;
  made.stage = stage as never;
  const usual = {
    ...emptyStreetLife(),
    ...{ signalApproaches: [[17, 0, 0]], signals: ["signal"], busStops: [{ x: 8, z: 9 }] },
  };
  const streetData = "streetData" in from ? from.streetData : usual;
  const streetLife = {
    ...{
      followTimes: vi.fn(),
      trafficLightState: vi.fn(() => "red"),
      walkLight: vi.fn(() => "go"),
    },
    ...{ setBarrier: vi.fn(), setThingPose: vi.fn(), showShoved: vi.fn() },
    ...{
      dentShoved: vi.fn((): unknown => undefined),
      setPostPose: vi.fn(),
      carHost: "parked cars",
    },
  };
  const world = {
    ...{ heightAt: () => 1, carSpawn: [3, 0, 4, 0], files: { roadgraph: "roadgraph.json" } },
    ...{
      area: { contains: () => true },
      manifestUrl: new URL("https://game.example/world/m.json"),
    },
    ...{ fetchFile: vi.fn(), setTreePose: vi.fn(), trees: [], streetLife, roads: undefined },
    setTreeWounds: vi.fn(() => Promise.resolve()),
    carGrid: createCarCollisionGrid([]),
    collider: { insideFootprint: () => false, removeTrunk: vi.fn() },
    ...from.world,
  };
  const fx = { part: guard.part("effects", { off: vi.fn() }), groups: [] };
  const signs = { signs: [], setPostPose: vi.fn() };
  const streets = openStreets({ scene, world, streetData, signs, fx, guard } as never);
  scene.clear();
  const element = vi.fn((tag: string) => ({ tag }));
  const page = {
    ...{ dispatchEvent: vi.fn<(event: Event) => void>(), document: { createElement: element } },
    ...{ location: { search }, navigator: { webdriver } },
  };
  const calls = {
    ...{ effects: { dust: vi.fn() }, audio: { crash: vi.fn(), shout: vi.fn() } },
    ...{ scrape: { burst: vi.fn() }, panelDebris: { shardsAt: vi.fn() } },
    ...{ contact: { open: vi.fn(), fell: vi.fn() }, sunShadows: { renew: vi.fn() } },
  };
  const solids = { fell: vi.fn() };
  const camera = new PerspectiveCamera();
  const host = {
    ...{
      ...calls,
      scenes,
      page,
      scene,
      cameras: [camera],
      guard,
      world,
      streets,
      streetData,
      signs,
    },
    ...{ quality: "high", profile: undefined, ramps: [], notices: "notices", honk: vi.fn() },
    squadCode: await loadSquad(guard.missing, () =>
      from.noSquad ? Promise.reject(new Error("404")) : Promise.resolve({ createSquad }),
    ),
    shops: Promise.resolve([{ kind: "bakery", visit: { x: 6, z: 7 } }]),
    ...{ compile: () => Promise.resolve(), solids: () => solids, earDistance: (x: number) => x },
    ...more,
  };
  const city = await openCrowd(host as unknown as CrowdHost);
  const people = () => vi.mocked(createNpcLayer).mock.calls[0]?.[1] as NpcLayerOptions;
  const breaks = () => given(vi.mocked(createBreakScene));
  return {
    ...{ ...calls, city, people, breaks, scene, guard, layer, page, streets, streetLife, world },
    ...{ model, stage, warmUp, order, solids, junctions, camera, honk: host.honk },
  };
}

describe("the people, the traffic and the police", () => {
  it("come into the scene in this order, after the ramps", async () => {
    const { city, scene, layer, model, stage, order, warmUp } = await crowd();
    expect(scene.children).toEqual([layer.object3d, model?.group, stage?.group]);
    // The police and the officers move, so their shadows are drawn in each picture.
    for (const one of [model, stage])
      expect(one?.group.children[0]?.layers.isEnabled(MOVER_LAYER)).toBe(true);
    expect(order).toEqual(["ramps", "trial chase"]);
    expect(warmUp).toHaveBeenCalledExactlyOnceWith({ x: 3, z: 4 });
    expect(city).toMatchObject({
      ...{ lanes: LANES, policeModel: model, arrestStage: stage, policeBanner: "banner" },
    });
    expect(createPoliceBanner).toHaveBeenCalledExactlyOnceWith("notices");
    expect(city.npcs.now?.object3d).toBe(layer.object3d);
    expect(city.otherShapes()).toBe(7);
    expect(vi.mocked(loadRoadGraph).mock.calls[0]?.[0].href).toBe(
      "https://game.example/world/roadgraph.json",
    );
  });

  it("the scenes of the tests have none of them, and no ramps, but for ?npc=1", async () => {
    const none = await crowd({ scenes: true });
    expect(none.scene.children).toEqual([]);
    expect(none.city).toMatchObject({
      ...{ lanes: undefined, junctions: undefined, squad: undefined, policeModel: undefined },
      ...{ arrestStage: undefined, policeBanner: undefined },
    });
    expect(none.city.otherShapes()).toBe(0);
    expect(loadRoadGraph).not.toHaveBeenCalled();
    expect(installRamps).not.toHaveBeenCalled();
    const { city, people, scene, layer } = await crowd({ scenes: true, search: "?npc=1" });
    expect(scene.children).toEqual([layer.object3d]);
    expect(city.squad).toBeUndefined();
    // REQ-087: the scenes stay as they are, so nobody walks a dog there.
    expect([people().fencesNear, people().fenceBetween]).toEqual([undefined, undefined]);
  });

  it("a browser test has the police on their lanes, and people only with ?npc=1", async () => {
    const { city } = await crowd({ webdriver: true });
    expect(city.lanes).toBe(LANES);
    expect(city.squad).toBeDefined();
    expect(createNpcLayer).not.toHaveBeenCalled();
    await crowd({ webdriver: true, search: "?npc=1" });
    expect(createNpcLayer).toHaveBeenCalledOnce();
  });

  it("REQ-080 are not there without the lanes, and the game goes on", async () => {
    const { city, guard } = await crowd({ lost: true });
    expect(given(guard.missing)).toContain("The lanes of the streets");
    expect(city).toMatchObject({ lanes: undefined, junctions: undefined, squad: undefined });
    expect(createNpcLayer).not.toHaveBeenCalled();
    expect(vi.mocked(installRamps).mock.calls[0]?.[3]).toBeUndefined();
  });

  it("REQ-073, REQ-080 have their models in the scene also when the driving did not load", async () => {
    const { city, guard, scene, layer, model, stage } = await crowd({ noSquad: true });
    expect(guard.missing.mock.calls).toEqual([["The police cars do not load: 404"]]);
    expect(createSquad).not.toHaveBeenCalled();
    expect(scene.children).toEqual([layer.object3d, model?.group, stage?.group]);
    expect(city.squad?.ready).toBe(false);
  });

  it("are where the shops and the bus stops are, and the police look at the grid of now", async () => {
    const { people, streets, world } = await crowd();
    expect(people()).toMatchObject({
      ...{ seed: 1, carHost: "parked cars", trafficLightState: "lights", walkLight: "walkLight" },
      busyPlaces: [
        { x: 6, z: 7, kind: "shop" },
        { x: 8, z: 9, kind: "busStop" },
      ],
      ...{ canvas: { tag: "canvas" }, fenceBetween: "fences" },
      fencesNear: streets.breakables.fencesNear,
    });
    expect(vi.mocked(createFenceBetween).mock.calls[0]?.[1]()).toBe(streets.breakables.breaks);
    const police = given(vi.mocked(createSquad));
    expect(police.grid()).toBe(streets.breakables.grid);
    expect(police.contains).toBe(world.area.contains);
    const picks = Array.from({ length: 50 }, () => police.pick(3));
    expect(new Set(picks)).toEqual(new Set([0, 1, 2]));
  });
});

describe("REQ-021 the lights at the junctions", () => {
  it("follow the plan, and people see the lights that the street shows", async () => {
    const { city, streetLife, junctions } = await crowd();
    expect(city.junctions).toBe(junctions);
    expect(streetLife.followTimes.mock.calls).toEqual([
      [{ crossings: "crossings", signals: "phases" }],
    ]);
    const [lanes, nodes, signals, light, people] =
      vi.mocked(createJunctionLights).mock.calls[0] ?? [];
    expect([lanes, nodes, signals]).toEqual([LANES, [17], ["signal"]]);
    expect(light?.(17, 0.5)).toBe("red");
    expect(streetLife.trafficLightState).toHaveBeenCalledExactlyOnceWith(17, 0.5);
    expect(people).toMatchObject({ crossings: "crossings", phases: "phases" });
    expect(people?.light(4)).toBe("go");
    expect(streetLife.walkLight).toHaveBeenCalledExactlyOnceWith(4);
  });

  it("are off without the street life, also without its data", async () => {
    await crowd({ world: { streetLife: undefined } });
    const [, , , light, people] = vi.mocked(createJunctionLights).mock.calls[0] ?? [];
    expect(light?.(17, 0)).toBe("off");
    expect(people).toBeUndefined();
    vi.mocked(createJunctionLights).mockClear();
    vi.mocked(planSignals).mockClear();
    vi.mocked(createNpcLayer).mockClear();
    const { people: npcs } = await crowd({ streetData: undefined });
    expect(planSignals).not.toHaveBeenCalled();
    expect(vi.mocked(createJunctionLights).mock.calls[0]?.slice(1, 3)).toEqual([[], []]);
    expect(npcs().busyPlaces).toEqual([{ x: 6, z: 7, kind: "shop" }]);
  });
});

describe("what the people and the traffic tell the game", () => {
  it("a crash goes to the page, a honk to the horns, and a shout is quieter from afar", async () => {
    const { people, page, honk, audio } = await crowd();
    people().onCrash?.("crash" as never);
    const event = given(page.dispatchEvent) as CustomEvent;
    expect([event.type, event.detail]).toEqual(["traffic-crash", "crash"]);
    expect(people().onHonk).toBe(honk);
    people().onShout?.({ x: 10, z: 0, time: 1 } as never);
    expect(audio.shout.mock.calls).toEqual([[0.5]]);
  });

  const WRECK: WreckFx = {
    ...{ kind: "hit", id: 1, x: 2, y: 3, z: 4, speed: 20, vx: 3, vy: 0, vz: 4 },
    ...{ paint: 0, who: { id: 1 } },
  };

  it("a hit has sparks, and only its first sound merges with that of the player", async () => {
    const { people, scrape, effects, audio, panelDebris } = await crowd();
    people().onWreck?.(WRECK);
    expect(scrape.burst.mock.calls).toEqual([[{ x: 2, y: 3, z: 4 }, 50, expect.anything()]]);
    expect(effects.dust).not.toHaveBeenCalled();
    expect(
      audio.crash.mock.calls.map(([kind, , mine, whose]) => [kind, mine, whose] as unknown),
    ).toEqual([
      ["metal", true, WRECK.who],
      ["glass", false, WRECK.who],
    ]);
    expect(panelDebris.shardsAt).not.toHaveBeenCalled();
  });

  it("a landing has dust on the ground, and sparks on a carriageway only", async () => {
    const land = { ...WRECK, kind: "ground" as const };
    const street = await crowd();
    street.people().onWreck?.(land);
    expect(street.scrape.burst).toHaveBeenCalledOnce();
    expect(street.effects.dust.mock.calls).toEqual([[{ x: 2, y: 1, z: 4 }, 24]]);
    vi.clearAllMocks();
    const roads = { surfaceAt: () => "other" };
    const lawn = await crowd({ world: { roads } });
    lawn.people().onWreck?.(land);
    expect(lawn.scrape.burst).not.toHaveBeenCalled();
    expect(lawn.effects.dust).toHaveBeenCalledOnce();
  });

  it("glass flies on with the car", async () => {
    const { people, panelDebris } = await crowd();
    const glass = { ...WRECK, kind: "glass" as const };
    people().onWreck?.(glass);
    expect(panelDebris.shardsAt.mock.calls).toEqual([
      [glass, { x: 2, z: 4, heading: Math.atan2(3, 4), speed: 5 }],
    ]);
  });

  it("REQ-041 they knock posts over, and thrown cars ask the grid of now", async () => {
    const { people, city, streets } = await crowd();
    const knock = { point: [0, 0], normal: [1, 0], speed: 9, travel: [0, 1] } as const;
    // No post stands there.
    expect(people().knock?.(knock)).toBe("none");
    expect(city.postScene.knock([0, 0], [1, 0], 9, [0, 1])).toBe("none");
    const pose = { x: 0, z: 0, heading: 0 };
    expect(people().wall?.(pose, pose)).toBeUndefined();
    expect(people().railings).toBe(streets.breakables.railings);
  });
});

describe("REQ-059 a break in the town", () => {
  it("changes the street, its shade, what the airplane meets, and the sound", async () => {
    const all = await crowd();
    const { breaks, streetLife, contact, world, solids, effects, audio, sunShadows } = all;
    const it = breaks();
    it.setBarrier(3, [[0, 1]]);
    expect(streetLife.setBarrier.mock.calls).toEqual([[3, [[0, 1]]]]);
    expect(contact.open.mock.calls).toEqual([[3, [[0, 1]]]]);
    it.setThingPose("bench", "pose" as never);
    expect(streetLife.setThingPose.mock.calls).toEqual([["bench", "pose"]]);
    // These two go straight to the trees and to the sun.
    expect(it).toMatchObject({
      ...{ setTreePose: world.setTreePose, refreshShadows: sunShadows.renew },
    });
    it.removeTrunk(1, 2);
    for (const gone of [world.collider.removeTrunk, contact.fell, solids.fell])
      expect(gone.mock.calls).toEqual([[1, 2]]);
    it.dust({ x: 1, y: 2, z: 3 }, 4);
    expect(effects.dust.mock.calls).toEqual([[{ x: 1, y: 2, z: 3 }, 4]]);
    it.sound("metal", 0.5);
    expect(audio.crash.mock.calls).toEqual([["metal", 0.5]]);
  });

  it("shoves parked cars, whose parts lie on the road", async () => {
    const { breaks, streetLife, layer } = await crowd();
    const it = breaks();
    it.showShoved(["car"] as never);
    // As many damaged cars have a shape of their own besides (REQ-082).
    expect(streetLife.showShoved.mock.calls).toEqual([[["car"], 7]]);
    it.dentShoved("knock" as never);
    expect(layer.scatter).not.toHaveBeenCalled();
    streetLife.dentShoved.mockReturnValue("parts");
    it.dentShoved("knock" as never);
    expect(layer.scatter.mock.calls).toEqual([["parts"]]);
  });

  it("needs neither the street life nor the shade nor the people", async () => {
    const { breaks, solids } = await crowd({
      ...{ scenes: true, world: { streetLife: undefined }, more: { contact: undefined } },
    });
    const it = breaks();
    it.setBarrier(3, []);
    it.setThingPose("bench", "pose" as never);
    it.showShoved([]);
    it.dentShoved("knock" as never);
    it.removeTrunk(1, 2);
    expect(solids.fell).toHaveBeenCalledOnce();
    const parked = await crowd({ scenes: true });
    parked.streetLife.dentShoved.mockReturnValue("parts");
    expect(() => {
      given({ mock: { calls: vi.mocked(createBreakScene).mock.calls.slice(-1) } }).dentShoved(
        "knock" as never,
      );
    }).not.toThrow();
  });

  it("REQ-076 tells when the bark of a tree does not load", async () => {
    const { breaks, guard, world } = await crowd();
    world.setTreeWounds.mockRejectedValue(new Error("404"));
    breaks().setTreeWounds("tree" as never);
    await vi.waitFor(() => expect(guard.missing).toHaveBeenCalledOnce());
    expect(given(guard.missing)).toBe("The torn bark does not load: 404");
  });

  it("asks the camera what it sees", async () => {
    const { breaks, camera, city } = await crowd();
    camera.position.set(0, 1, 0);
    city.sight.refresh();
    // It looks along -z.
    expect([breaks().canSee(0, -20), breaks().canSee(0, 20)]).toEqual([true, false]);
  });
});

it("REQ-058 the garage of the vehicles has no memory in the scenes of the tests", async () => {
  vi.mocked(createGarage).mockResolvedValue("garage" as never);
  const guard = guardOf();
  const [compile, storage, page] = [vi.fn(), vi.fn(), {} as Window];
  const sounds = [
    { vehicle: vi.fn(), ride: vi.fn() },
    { vehicle: vi.fn(), ride: vi.fn() },
  ];
  let now = 0;
  const host = { compile, guard, page, storage, audio: () => sounds[now] as never };
  expect(await openGarage({ ...host, scenes: false })).toBe("garage");
  const options = given(vi.mocked(createGarage));
  expect(options).toMatchObject({ storage, compile, build: buildStartVehicle });
  expect(options.late.page).toBe(page);
  expect(guard).toMatchObject({ part: options.late.part, missing: options.late.missing });
  // After an error the guard makes a new sound.
  expect(options.audio).toBe(sounds[0]);
  now = 1;
  expect(options.audio).toBe(sounds[1]);
  await openGarage({ ...host, scenes: true });
  expect(vi.mocked(createGarage).mock.calls[1]?.[0].storage).toBeUndefined();
});

describe("REQ-075 what has lamps at night", () => {
  function setup(more: object = {}, play: object = {}) {
    const [root, other, left] = [new Object3D(), new Object3D(), new Object3D()];
    const parts = {
      heightAt: () => 0,
      ...{ streetLife: undefined, policeModel: undefined, npcs: { now: undefined } },
      tankGarage: { lamp: undefined },
      police: lawOf({ drawn: ["police car"], out: false }),
      left: () => [{ vehicle: { root: left } }],
      ...more,
    };
    const driver = (id: number, own: object) =>
      fakePlayer(id, {
        play: {
          ...{ mode: { ground: "car", flying: false }, car: {} },
          vehicle: { root: own, spec: redHatchback },
          session: { damage: "damage", wreck: undefined },
          ...play,
        },
      });
    const players = [driver(0, root), driver(1, other)];
    /** Each camera follows one player. */
    const eyes = players.map(() => new PerspectiveCamera());
    const follows = (seen: Camera) => (player: Player) => eyes[player.id] === seen;
    const lamps = lampsOf({ ...parts, players, follows } as unknown as LampHost);
    return { lamps, root, other, left, eyes, eye: eyes[0] as Camera };
  }
  const lit = ({ street }: ReturnType<typeof lampsOf>) => {
    const places: number[][] = [];
    street?.eachLamp((...at) => places.push(at));
    return places;
  };

  it("are the lamps of the streets and that of the tank garage, once it has loaded", () => {
    expect(lit(setup().lamps)).toEqual([]);
    const tankGarage = { lamp: undefined as object | undefined };
    const eachLamp = (visit: (x: number, y: number, z: number) => void) => {
      visit(1, 2, 3);
    };
    const { lamps } = setup({ streetLife: { eachLamp }, tankGarage });
    expect(lit(lamps)).toEqual([[1, 2, 3]]);
    tankGarage.lamp = { x: 4, y: 5, z: 6 };
    expect(lit(lamps)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it("are the meshes of all cars, the police and the vehicles that somebody left", () => {
    const { lamps, left } = setup();
    expect([lamps.drawn(), lamps.traffic(), lamps.police(), lamps.left()]).toEqual([
      ...[[], undefined, ["police car"], [left]],
    ]);
    const [parked, blue, person] = [new Mesh(), new Mesh(), new Mesh()];
    const streetLife = { carHost: { meshes: [{ mesh: parked }] } };
    const policeModel = { group: new Group().add(blue) };
    const now = { simulation: "traffic", object3d: new Group().add(person) };
    const all = setup({ streetLife, policeModel, npcs: { now } }).lamps;
    expect(all.drawn()).toEqual([parked, blue, person]);
    expect(all.traffic()).toBe("traffic");
  });

  it("REQ-104 are those of the player whom the view follows, and beside them those of the others", () => {
    const { lamps, root, other, eyes } = setup();
    const lit = { damage: "damage", id: redHatchback.id, driven: true, braking: false };
    const [red, blue] = [
      { ...lit, root },
      { ...lit, root: other },
    ];
    const [one, two] = eyes as [PerspectiveCamera, PerspectiveCamera];
    expect([lamps.player(one), lamps.others(one)]).toEqual([red, [blue]]);
    expect([lamps.player(two), lamps.others(two)]).toEqual([blue, [red]]);
  });

  it("are dark in the arrest scene, whose driver is out of the vehicle", () => {
    const { lamps, eye } = setup({ police: lawOf({ drawn: [], out: true }) });
    expect(lamps.player(eye)?.driven).toBe(false);
  });
});
