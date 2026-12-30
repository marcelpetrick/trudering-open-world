// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: what is drawn in a picture: the effects, the pose of the figure, the shade below everything
// that touches the ground, and the world.
import { Group, Mesh, Object3D, PerspectiveCamera, Scene, type Vector2 } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poseCharacter } from "../../../src/character";
import { createFigurePose } from "../../../src/character/pose";
import { redHatchback } from "../../../src/car/spec";
import { createParts } from "../../../src/guard/parts";
import { createContactShade } from "../../../src/look/contact";
import { emptyStreetLife } from "../../../src/street/furniture";
import {
  createPicture,
  openContact,
  openEffects,
  openMarks,
  type PictureParts,
} from "../../../src/views/picture";
import { createViews } from "../../../src/views/list";
import type { View } from "../../../src/views/view";
import { fakePlayer, lawOf } from "../game/players";

const undone = vi.hoisted(() => [] as string[]);
vi.mock("../../../src/character", () => ({ poseCharacter: vi.fn() }));
vi.mock("../../../src/car/tank", () => ({ rehearseTank: () => () => undone.push("tank") }));
vi.mock("../../../src/car/taken", () => ({ rehearseTaken: () => () => undone.push("taken") }));

beforeEach(() => {
  vi.mocked(poseCharacter).mockClear();
  undone.length = 0;
});

const guardOf = () => ({ ...createParts(() => undefined), missing: vi.fn() });

describe("the effects", () => {
  it("are in the scene, and all of them hide after an error", () => {
    const [scene, guard] = [new Scene(), guardOf()];
    const { effects, groups, part } = openEffects(guard, scene);
    expect(scene.children).toEqual([effects.group]);
    const more = new Object3D();
    groups.push(more);
    guard.breakNext("effects");
    expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
    expect([part.on, effects.group.visible, more.visible]).toEqual([false, false, false]);
  });

  it("have pieces, sparks and the marks of the tyres, but no marks in the scenes of the tests", () => {
    const scene = new Scene();
    const fx = openEffects(guardOf(), scene);
    const ground = { heightAt: () => 0, softAt: () => 0, eyes: () => [{ x: 0, y: 0, z: 0 }] };
    const marks = openMarks({ ...ground, scene, fx, scenes: false });
    expect(fx.groups).toEqual([fx.effects.group, marks.stunts?.mesh]);
    expect(scene.children).toContain(marks.stunts?.mesh);
    const { length } = scene.children;
    const plain = new Scene();
    const none = openMarks({ ...ground, scene: plain, fx, scenes: true });
    expect(none.stunts).toBeUndefined();
    // Without the effects themselves and without the marks.
    expect(plain.children.length).toBeLessThan(length - 1);
    expect(plain.children.length).toBeGreaterThan(0);
  });

  it("after an error a landing has no strength", () => {
    const guard = guardOf();
    const fx = openEffects(guard, new Scene());
    const ground = { heightAt: () => 0, softAt: () => 0, eyes: () => [{ x: 0, y: 0, z: 0 }] };
    const { stunts } = openMarks({ ...ground, scene: new Scene(), fx, scenes: false });
    guard.breakNext("effects");
    expect(stunts?.land({} as never, {} as never, {} as never, { id: 0 })).toBe(0);
  });
});

describe("REQ-079 the contact shade", () => {
  const street = {
    ...emptyStreetLife(),
    hedges: [
      {
        p: [
          [0, 0],
          [10, 0],
        ] as [number, number][],
        h: 1,
      },
    ],
    fences: [
      {
        p: [
          [0, 5],
          [10, 5],
        ] as [number, number][],
        h: 1,
      },
    ],
  };
  const world = { trees: [], outlines: [], heightAt: () => 0 };

  it("is in the scene with its shadows, and hides after an error", () => {
    const [scene, guard] = [new Scene(), guardOf()];
    const make = vi.fn(createContactShade);
    const { contact, part } = openContact({
      ...{ shade: { createContactShade: make }, guard, scene, world, street },
    });
    expect(scene.children).toEqual([contact?.mesh, contact?.casters]);
    const { barriers = [], hedges = [] } = make.mock.calls[0]?.[0] ?? {};
    expect(barriers.map(({ kind }) => kind)).toEqual(["hedge", "fence"]);
    expect(hedges).toEqual([barriers[0]]);
    part.fail(new Error("broken"));
    expect([contact?.mesh.visible, contact?.casters.visible]).toEqual([false, false]);
  });

  it("is not there on low", () => {
    const scene = new Scene();
    const { contact, part } = openContact({
      ...{ shade: undefined, guard: guardOf(), scene, world, street },
    });
    expect(contact).toBeUndefined();
    expect(scene.children).toEqual([]);
    part.fail(new Error("broken"));
    expect(part.on).toBe(false);
  });
});

const CAR = { x: 10, z: 20, heading: Math.PI / 2 };
/** Everything that a picture reads, as little as it needs. */
function setup(more: object = {}, play: object = {}) {
  const scene = new Scene();
  const guard = guardOf();
  const character = { group: new Group() };
  const contact = {
    ...{ begin: vi.fn(), vehicle: vi.fn(), person: vi.fn(), cat: vi.fn(), herds: vi.fn() },
    update: vi.fn(),
  };
  const police = lawOf({
    part: guard.part("police", { off: vi.fn() }),
    arrested: undefined as { pose: object } | undefined,
  });
  const effects = {
    ...{ update: vi.fn(), shake: vi.fn(() => ({ x: 1, y: 2, z: 3 })), setViewport: vi.fn() },
  };
  const parts = {
    ...{ scenes: false, scene, effects, contact, police, character, profile: undefined },
    renderer: {
      info: { render: { calls: 7, triangles: 90 } },
      getDrawingBufferSize: (out: Vector2) => out.set(800, 600),
    },
    signs: { show: vi.fn() },
    look: { render: vi.fn() },
    sunShadows: { pending: vi.fn(() => false), use: vi.fn<(view: number) => void>() },
    world: { heightAt: () => 5, layers: { terrain: {} } },
    streetLife: undefined,
    policeModel: undefined,
    arrestStage: undefined,
    npcs: { now: undefined },
    cats: { group: Object.assign(new Group(), { visible: false }) },
    taking: { left: [] },
    walkerFrame: { pose: "walking" },
    pogoFrame: { spring: 0 },
    air: { pose: vi.fn() },
    yard: () => undefined,
    ...more,
  };
  const player = fakePlayer(0, {
    play: {
      car: CAR,
      session: { car: CAR, damage: { health: 80 }, wreck: undefined },
      vehicle: { spec: redHatchback, root: new Object3D(), mount: undefined },
      picnic: { phase: "idle", tick: 0 },
      ...play,
    },
  });
  const camera = new PerspectiveCamera();
  const views = createViews(camera, () => undefined);
  const view = views.join({ player, page: {} as HTMLElement });
  const picture = createPicture({ ...parts, views } as unknown as PictureParts);
  return { ...parts, parts, picture, player, views, view, camera, guard };
}
const NOW = {
  ...{ seconds: 0, steps: 0, rest: 0, ticks: 120, first: false, view: "walk" as const },
  indoors: false,
};

describe("smoke and fire", () => {
  const { ahead, height } = redHatchback.engineAt;
  const burnt = { damage: { health: 0 }, wreck: 3 };

  it("rise from the engine for the time since the last picture", () => {
    const { picture, player, effects } = setup();
    picture.pass(0.25);
    picture.pass(0.5);
    picture.drawEffects([player]);
    expect(effects.update.mock.calls).toEqual([
      [
        0.75,
        {
          ...{ x: 10 + ahead, y: 5 + height, z: expect.closeTo(20, 9) as number },
          ...{ of: player, health: 80, wreck: false },
        },
      ],
    ]);
    picture.drawEffects([player]);
    expect(effects.update.mock.lastCall?.[0]).toBe(0);
  });

  it("REQ-104 rise from the vehicle of each player, by its own damage, in one step", () => {
    const { picture, player, effects } = setup();
    const { vehicle } = player.play;
    const car = { x: -90, z: 40, heading: 0 };
    const rival = fakePlayer(1, { play: { session: { ...burnt, car }, vehicle } });
    picture.pass(0.5);
    picture.drawEffects([player, rival]);
    expect(effects.update).toHaveBeenCalledExactlyOnceWith(
      0.5,
      expect.objectContaining({ of: player, health: 80, wreck: false }),
      {
        ...{ x: -90, y: 5 + height, z: 40 + ahead },
        ...{ of: rival, health: 0, wreck: true },
      },
    );
  });

  it("REQ-104 a vehicle that one of two has left burns on where it stands; alone it does not", () => {
    const vehicle = { spec: redHatchback, root: new Object3D() };
    const session = { ...burnt, car: { x: 70, z: 30, heading: 0 } };
    const { picture, player, effects } = setup({ taking: { left: [{ vehicle, session }] } });
    picture.drawEffects([player]);
    expect(effects.update.mock.lastCall).toHaveLength(2);
    picture.drawEffects([player, player]);
    expect(effects.update.mock.lastCall?.slice(3)).toEqual([
      {
        ...{ x: 70, y: 5 + height, z: 30 + ahead },
        ...{ of: vehicle, health: 0, wreck: true },
      },
    ]);
  });
});

describe("smoke that nobody sees", () => {
  it("REQ-104 a left wreck far from every camera takes no smoke from the others", () => {
    const vehicle = { spec: redHatchback, root: new Object3D() };
    const session = { damage: { health: 0 }, wreck: 3, car: { x: 400, z: 0, heading: 0 } };
    const { picture, player, effects, camera } = setup({
      taking: { left: [{ vehicle, session }] },
    });
    picture.drawEffects([player, player]);
    expect(effects.update.mock.lastCall).toHaveLength(3);
    camera.position.set(150, 2, 0);
    picture.drawEffects([player, player]);
    expect(effects.update.mock.lastCall).toHaveLength(4);
  });
});

describe("the shake of the camera", () => {
  it("is there for the picture only", () => {
    const { picture, view, camera, effects, player } = setup();
    picture.shake({ ...NOW, view: "car" }, view);
    // REQ-104: the crash of this player, and not that of the other one.
    expect(effects.shake).toHaveBeenCalledExactlyOnceWith(player, camera.position);
    expect(camera.position.toArray()).toEqual([1, 2, 3]);
    view.steady();
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
  });

  it("leaves the fly camera without an airplane alone", () => {
    const still = setup();
    still.picture.shake({ ...NOW, view: "fly" }, still.view);
    still.view.steady();
    expect(still.camera.position.toArray()).toEqual([0, 0, 0]);
    const plane = setup({}, { flight: {} });
    plane.picture.shake({ ...NOW, view: "fly" }, plane.view);
    expect(plane.camera.position.toArray()).toEqual([1, 2, 3]);
  });
});

describe("the pose of the figure", () => {
  const pose = (more: object, play: object, view: "walk" | "car" | "fly" = "walk") => {
    const { picture, player } = setup(more, play);
    picture.poseFigure({ ...NOW, view }, player);
    return vi.mocked(poseCharacter).mock.calls.at(-1)?.slice(1);
  };

  it("is that of the walk, or of somebody who feeds the crows", () => {
    expect(pose({}, {})).toEqual(["walking"]);
    expect(pose({ yard: () => ({ pose: (of: string) => `${of} and throwing` }) }, {})).toEqual([
      "walking and throwing",
    ]);
  });

  it("is that of the arrest before that of the throw, and that before the parachute", () => {
    const air = { pose: () => "hanging" };
    const police = lawOf({ ...setup().police, arrested: { pose: "caught" } });
    const toss = { figure: { pose: (of: string) => `${of} in the air` } };
    expect(pose({ air, police }, { toss })).toEqual(["caught"]);
    expect(pose({ air }, { toss })).toEqual(["walking in the air"]);
    expect(pose({ air }, { toss: { figure: undefined } })).toEqual(["hanging"]);
  });

  it("sits at the picnic with the knees apart, but not in a vehicle", () => {
    const walkerFrame = { pose: createFigurePose() };
    const picnic = { phase: "sitting", tick: 0, site: { x: 0, z: 0, yaw: 0 } };
    const [seated, knees] = pose({ walkerFrame }, { picnic }) ?? [];
    expect(seated).not.toBe(walkerFrame.pose);
    expect(knees).toBeGreaterThan(0);
    expect(pose({ walkerFrame }, { picnic }, "car")).toEqual([walkerFrame.pose]);
  });

  it("rides the bicycle, which has a pose of its own", () => {
    const mount = vi.fn();
    const { picture, player, character } = setup({}, { vehicle: { spec: redHatchback, mount } });
    picture.poseFigure({ ...NOW, view: "car" }, player);
    expect(mount).toHaveBeenCalledExactlyOnceWith(character);
    expect(poseCharacter).not.toHaveBeenCalled();
    picture.poseFigure({ ...NOW, view: "walk" }, player);
    expect(mount).toHaveBeenCalledOnce();
  });

  it("holds the pogo stick, also when it is thrown with it", () => {
    const [riding] = pose({}, { pogo: {} }) as [object];
    expect(riding).toHaveProperty("pelvis");
    const toss = { figure: { pose: (of: object) => of } };
    const [thrown] = pose({}, { pogo: {}, toss }) as [object];
    expect(thrown).toHaveProperty("pelvis");
  });
});

describe("the shade of what stands and moves", () => {
  it("is not drawn on low", () => {
    const { picture, view } = setup({ contact: undefined });
    expect(() => {
      picture.shadeContacts(view);
    }).not.toThrow();
  });

  it("is below the vehicles and the figure, and then goes to the picture", () => {
    const left = { vehicle: { root: new Object3D(), spec: redHatchback }, box: { heading: 2 } };
    const { picture, view, contact, camera, character, player, scene } = setup({
      taking: { left: [left] },
    });
    picture.shadeContacts(view);
    expect(contact.begin).toHaveBeenCalledExactlyOnceWith(camera.position, true, false);
    const { car, vehicle } = player.play;
    expect(contact.vehicle.mock.calls).toEqual([
      [vehicle.root.position, car.heading, redHatchback],
      [left.vehicle.root.position, 2, redHatchback],
    ]);
    expect(contact.person.mock.calls).toEqual([[character.group.position]]);
    expect(contact.cat).not.toHaveBeenCalled();
    // Nobody in the street, and no meshes of the parked cars: only what is in the scene itself.
    expect(contact.herds.mock.calls).toEqual([[scene.children], [[]]]);
    expect(contact.update).toHaveBeenCalledOnce();
    character.group.visible = false;
    picture.shadeContacts(view);
    expect(contact.person).toHaveBeenCalledOnce();
  });

  it("is below cats, officers, people and all cars that are there", () => {
    const cat = new Object3D();
    const cats = { group: new Group().add(cat) };
    const officers = [true, false].map((visible) => Object.assign(new Object3D(), { visible }));
    const arrestStage = { group: new Group(), officers };
    const people = { object3d: new Group() };
    const mesh = new Mesh();
    const streetLife = { group: new Group(), carHost: { meshes: [{ mesh }] } };
    const policeModel = { group: new Group() };
    const { picture, view, contact, character, scene } = setup({
      ...{ cats, arrestStage, streetLife, policeModel, npcs: { now: people } },
    });
    picture.shadeContacts(view);
    expect(contact.cat.mock.calls).toEqual([[cat.position]]);
    expect(contact.person.mock.calls).toEqual([
      [character.group.position],
      [officers[0]?.position],
    ]);
    const herds = () => contact.herds.mock.calls.map(([of]) => of as unknown);
    // New people have no shade before they are in the scene (REQ-080).
    expect(herds()).toEqual([
      ...[scene.children, [mesh], streetLife.group.children, policeModel.group.children],
    ]);
    scene.add(people.object3d);
    contact.herds.mockClear();
    [arrestStage.group.visible, policeModel.group.visible] = [false, false];
    picture.shadeContacts(view);
    expect(herds()).toHaveLength(4);
    expect(herds()[0]).toBe(people.object3d.children);
    expect(contact.person).toHaveBeenCalledTimes(3);
  });
});

describe("REQ-073 the first picture", () => {
  it("draws every kind of car once, and takes them away also after an error", () => {
    const rehearse = (name: string) => () => () => undone.push(name);
    const { picture } = setup({
      streetLife: { rehearse: rehearse("street") },
      npcs: { now: { rehearse: rehearse("people") } },
      policeModel: { rehearse: rehearse("police") },
    });
    const all = ["tank", "taken", "street", "people", "police"];
    picture.withEveryCar(() => expect(undone).toEqual([]), true);
    expect(undone).toEqual(all);
    undone.length = 0;
    expect(() => {
      picture.withEveryCar(() => {
        throw new Error("lost");
      }, true);
    }).toThrow("lost");
    expect(undone).toEqual(all);
  });

  it("needs none of them, and later pictures and the scenes of the tests draw what is there", () => {
    const work = vi.fn();
    const { picture } = setup();
    picture.withEveryCar(work, true);
    expect(undone).toEqual(["tank", "taken"]);
    undone.length = 0;
    picture.withEveryCar(work, false);
    setup({ scenes: true }).picture.withEveryCar(work, true);
    expect(work).toHaveBeenCalledTimes(3);
    expect(undone).toEqual([]);
  });
});

describe("the world", () => {
  it("is drawn with the look, for the camera of the view", () => {
    const updateVisibility = vi.fn();
    const world = { layers: { terrain: { updateVisibility } } };
    const { picture, view, camera, look, effects, signs } = setup({ world });
    picture.draw(NOW, view);
    expect(updateVisibility).toHaveBeenCalledExactlyOnceWith(camera);
    expect(look.render).toHaveBeenCalledExactlyOnceWith(camera);
    expect(effects.setViewport).toHaveBeenCalledExactlyOnceWith(600, camera.fov);
    // The names of the streets turned with the step already.
    expect(signs.show).not.toHaveBeenCalled();
    // The ground of format 2 has no such function.
    const plain = setup();
    plain.picture.draw(NOW, plain.view);
    expect(plain.look.render).toHaveBeenCalledOnce();
  });

  it("REQ-104 is drawn for each view with its own shadows, and the names of the streets turn to it", () => {
    const { picture, views, sunShadows, look, contact, signs, parts } = setup();
    Object.assign(parts.renderer, {
      ...{ getPixelRatio: () => 1, getSize: (out: Vector2) => out.set(800, 600) },
      ...{ setViewport: vi.fn(), setScissor: vi.fn(), setScissorTest: vi.fn() },
    });
    views.join({ player: fakePlayer(1), page: {} as HTMLElement });
    for (const view of views.all) picture.draw(NOW, view);
    expect(sunShadows.use.mock.calls).toEqual([[0], [1]]);
    expect(look.render.mock.calls).toEqual(views.cameras.map((eye) => [eye]));
    // The posts are chosen once for all views.
    expect(signs.show.mock.calls).toEqual([[views.cameras[0]?.position]]);
    picture.shadeContacts(views.all[0] as View);
    expect(contact.begin.mock.lastCall?.[1]).toBe(false);
  });

  it("REQ-104 chooses the fences of a view when the maps of this view are drawn", () => {
    const { picture, player, views, sunShadows, contact } = setup();
    views.join({ player, page: {} as HTMLElement });
    let now = 0;
    sunShadows.use.mockImplementation((view: number) => (now = view));
    // Only those of the second view are due.
    sunShadows.pending.mockImplementation(() => now === 1);
    for (const view of views.all) picture.shadeContacts(view);
    expect(contact.begin.mock.calls).toEqual(
      views.cameras.map(({ position }, view) => [position, false, view === 1]),
    );
  });

  it("counts the cached shadows that a picture drew again", () => {
    const { picture, view, sunShadows } = setup();
    picture.draw(NOW, view);
    expect(picture.staticShadowUpdates).toBe(0);
    sunShadows.pending.mockReturnValueOnce(true).mockReturnValueOnce(true);
    picture.draw(NOW, view);
    expect(picture.staticShadowUpdates).toBe(0);
    sunShadows.pending.mockReturnValueOnce(true).mockReturnValueOnce(false);
    picture.draw(NOW, view);
    expect(picture.staticShadowUpdates).toBe(1);
  });

  it("says what the picture had, for the tests and the profile", () => {
    const profile = { add: vi.fn() };
    const { picture, player, character } = setup({ profile });
    expect(picture.shadow).toBeUndefined();
    character.group.visible = false;
    picture.count(player);
    expect(profile.add.mock.calls).toEqual([
      ["calls", 7],
      ["triangles", 90],
    ]);
    expect(picture.shadow).toEqual({ x: 10, z: 20, heading: Math.PI / 2, walkerVisible: false });
    const plain = setup();
    plain.picture.count(plain.player);
    expect(plain.picture.shadow).toMatchObject({ walkerVisible: true });
  });
});
