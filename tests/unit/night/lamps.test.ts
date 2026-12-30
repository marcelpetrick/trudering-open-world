// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: what shines in one picture of the night: street lamps, traffic, police and the player.
import {
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  type MeshStandardMaterial,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createCarMeshes, STILL, type CarPose } from "../../../src/cars/carFleet";
import { newDamage, type CarDamage } from "../../../src/cars/crashDamage";
import { FULL_HEALTH } from "../../../src/car/damage";
import { createTakenModel, type TakenType } from "../../../src/car/taken";
import { lampLight } from "../../../src/look/lampLight";
import { createLamps, type LampSources } from "../../../src/night/lamps";
import { createPoliceModel } from "../../../src/police/model";
import { createAnyVehicle } from "../car/anyVehicle";

const GROUND = 13;

function fakeRenderer() {
  const render = vi.fn();
  const renderer = {
    ...{ extensions: { has: () => true }, render, setRenderTarget: vi.fn() },
    ...{ getClearColor: (into: Color) => into, setClearColor: vi.fn() },
    ...{ getClearAlpha: () => 1, getRenderTarget: () => null },
  };
  return { renderer: renderer as unknown as WebGLRenderer, render };
}
function lookNorth() {
  const camera = new PerspectiveCamera(60, 1, 0.2, 1400);
  camera.position.set(0, GROUND + 2, 0);
  camera.lookAt(0, GROUND + 2, -10);
  return camera;
}

type Car = ReturnType<NonNullable<ReturnType<LampSources["traffic"]>>["carBoxes"]>[number];
const at = (x: number, z: number, heading = 0): Car => ({ x, z, heading, halfLength: 2 });

/** Traffic with one car for each place; its number is its id. */
function trafficOf(
  boxes: Car[],
  { flash = [], out = [], damages = {} }: Partial<TrafficOptions> = {},
): ReturnType<LampSources["traffic"]> {
  return {
    carBoxes: () => boxes,
    cars: boxes.map((_, id) => ({ id, flash: flash.includes(id) ? 1 : 0 })),
    aftermath: { drivers: out.map((id) => ({ id })), damageOf: (id) => damages[id] },
  };
}
interface TrafficOptions {
  flash: number[];
  out: number[];
  damages: Record<number, CarDamage>;
}

function setUp(sources: Partial<LampSources> = {}) {
  const { renderer, render } = fakeRenderer();
  const lamps = createLamps(renderer, () => ({
    street: undefined,
    heightAt: () => GROUND,
    traffic: () => undefined,
    police: () => [],
    drawn: () => [],
    player: () => undefined,
    others: () => [],
    left: () => [],
    ...sources,
  }));
  const map = () => {
    const scene = render.mock.lastCall?.[0] as Object3D;
    return read(scene.children[0] as Mesh, ["place", "span", "tint"]);
  };
  const glow = () => read(lamps.glow, ["place", "axis", "tint"]);
  return { lamps, renderer, render, map, glow };
}
/** The squares of a mesh, each as its three vectors. */
function read({ geometry }: Mesh, names: readonly string[]) {
  const { instanceCount } = geometry as unknown as { instanceCount: number };
  return Array.from({ length: instanceCount }, (_, i) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        [0, 1, 2, 3].map((k) => geometry.getAttribute(name).getComponent(i, k)),
      ]),
    ),
  ) as Record<string, number[]>[];
}
const brightness = (square: Record<string, number[]> | undefined) =>
  Math.max(...(square?.tint ?? []).slice(0, 3));

describe("REQ-075 one picture of the night", () => {
  it("switches the light on for the picture and off behind it", () => {
    const { lamps, renderer, render } = setUp();
    lamps.light(renderer, lookNorth());
    expect(render).toHaveBeenCalledTimes(1);
    expect(lampLight.numbers[0]).toBe(1);
    expect(lampLight.numbers[3]).toBe(1 / 256);
    expect(lampLight.maps[0]).not.toBeNull();
    lamps.rest();
    // A room and the pictures of the trees are drawn between two pictures of the street.
    expect(lampLight.numbers[0]).toBe(0);
    expect(lampLight.maps[0]).toBeNull();
  });

  it("makes up for a map of bytes with the strength in the shaders", () => {
    const { renderer } = fakeRenderer();
    Object.assign(renderer, { extensions: { has: () => false } });
    const lamps = createLamps(renderer, () => ({
      ...{ street: undefined, heightAt: () => GROUND, traffic: () => undefined },
      ...{ police: () => [], drawn: () => [], player: () => undefined },
      ...{ others: () => [], left: () => [] },
    }));
    lamps.light(renderer, lookNorth());
    expect(lampLight.numbers[0]).toBe(50);
    lamps.rest();
  });

  it("has room in a map of bytes for a driver who flashes (REQ-078)", () => {
    const { renderer, render } = fakeRenderer();
    Object.assign(renderer, { extensions: { has: () => false } });
    const lamps = createLamps(renderer, () => ({
      ...{ street: undefined, heightAt: () => GROUND, left: () => [] },
      traffic: () => trafficOf([at(0, -30)], { flash: [0] }),
      ...{ police: () => [], drawn: () => [], player: () => undefined, others: () => [] },
    }));
    lamps.light(renderer, lookNorth());
    const scene = render.mock.lastCall?.[0] as Object3D;
    const [beam] = read(scene.children[0] as Mesh, ["tint"]);
    // The shape of a beam (lampMap.ts) is brightest at a tenth of its length: 0.9 ** 1.4.
    const peak = (brightness(beam) * 0.9 ** 1.4) / (lampLight.numbers[0] as number);
    // A byte ends at 1; a value far below it would show steps instead of a soft edge.
    expect(peak).toBeLessThan(1);
    expect(peak).toBeGreaterThan(0.8);
    lamps.rest();
  });

  it("does nothing before the world is there", () => {
    const { renderer, render } = fakeRenderer();
    const lamps = createLamps(renderer, () => undefined);
    lamps.light(renderer, lookNorth());
    expect(render).not.toHaveBeenCalled();
    expect(lampLight.numbers[0]).toBe(0);
    expect(lamps.glow.visible).toBe(false);
    lamps.rest();
  });

  it("has its shader built before the first picture, without a lamp in it", () => {
    const { lamps, renderer, map } = setUp();
    lamps.prepare(renderer);
    expect(map()).toEqual([]);
    expect(lampLight.numbers[0]).toBe(0);
  });

  it("goes dark after an error in the middle of its work (REQ-080)", () => {
    const { lamps, renderer } = setUp({
      street: { eachLamp: (visit) => visit(0, GROUND + 6.3, -20) },
    });
    lamps.light(renderer, lookNorth());
    expect(lamps.glow.visible).toBe(true);
    lamps.off();
    expect(lamps.glow.visible).toBe(false);
    expect(lampLight.numbers[0]).toBe(0);
    expect(lampLight.maps[0]).toBeNull();
  });
});

describe("REQ-075 the street lamps", () => {
  const street = (places: number[][]) => ({
    eachLamp: (visit: (x: number, y: number, z: number) => void) => {
      for (const [x, y, z] of places) visit(x as number, y as number, z as number);
    },
  });

  it("have a pool on the ground below, a halo and a cone", () => {
    const { lamps, renderer, map, glow } = setUp({ street: street([[3, GROUND + 6.295, -20]]) });
    lamps.light(renderer, lookNorth());
    const [pool, ...more] = map();
    expect(more).toEqual([]);
    expect(pool?.place?.slice(0, 2)).toEqual([3, -20]);
    // The height of the ground, not that of the lamp.
    expect((pool?.place?.[2] ?? 0) * 200 - 50).toBeCloseTo(GROUND, 3);
    const [halo, cone] = glow();
    expect(glow()).toHaveLength(2);
    expect(halo?.tint?.[3]).toBe(0);
    expect(cone?.tint?.[3]).toBe(1);
    expect(cone?.axis?.[1]).toBeLessThan(-5);
    // Warm light.
    expect(pool?.tint?.[0]).toBeGreaterThan(pool?.tint?.[2] ?? Infinity);
    lamps.rest();
  });

  it("far away have a halo without a cone, and farther away nothing", () => {
    const { lamps, renderer, glow } = setUp({
      street: street([
        [0, GROUND + 6.3, -150],
        [0, GROUND + 6.3, -300],
      ]),
    });
    lamps.light(renderer, lookNorth());
    expect(glow().map(({ tint }) => tint?.[3])).toEqual([0]);
    lamps.rest();
  });
});

describe("REQ-075 the traffic", () => {
  it("throws light on the street ahead of each car that somebody drives", () => {
    const { lamps, renderer, map } = setUp({
      traffic: () => trafficOf([at(0, -30), at(20, -30), at(5, 40, Math.PI)], { out: [1] }),
    });
    lamps.light(renderer, lookNorth());
    // The car behind the camera lights the street, too; the one without its driver does not.
    expect(map()).toHaveLength(2);
    const [first, last] = map();
    expect(first?.place?.[0]).toBeCloseTo(0, 5);
    expect(first?.place?.[1]).toBeGreaterThan(-28);
    expect(last?.place?.[1]).toBeLessThan(38);
    lamps.rest();
  });

  it("flashes at least twice as bright (REQ-078)", () => {
    const { lamps, renderer, map } = setUp({
      traffic: () => trafficOf([at(0, -30), at(9, -30)], { flash: [1] }),
    });
    lamps.light(renderer, lookNorth());
    const [steady, flash] = map();
    expect(brightness(flash)).toBeGreaterThanOrEqual(2 * brightness(steady));
    lamps.rest();
  });

  it("has half the light with one broken headlamp, and none with two", () => {
    const [one, two, rear] = [newDamage(), newDamage(), newDamage()];
    one.lamps[1] = true;
    two.lamps[0] = two.lamps[1] = true;
    rear.lamps[2] = rear.lamps[3] = true;
    const { lamps, renderer, map } = setUp({
      traffic: () =>
        trafficOf([at(0, -30), at(9, -30), at(18, -30), at(27, -30)], {
          damages: { 1: one, 2: two, 3: rear },
        }),
    });
    lamps.light(renderer, lookNorth());
    const [whole, half, last] = map();
    expect(map()).toHaveLength(3);
    expect(brightness(half)).toBeCloseTo(brightness(whole) / 2, 6);
    expect(brightness(last)).toBeCloseTo(brightness(whole), 6);
    lamps.rest();
  });

  it("has the light of the police cars, but not of one that is done for", () => {
    const pose = { x: 4, y: GROUND, z: -12, heading: 0, speed: 9 };
    const { lamps, renderer, map } = setUp({ police: () => [pose, { ...pose, x: 9, dead: true }] });
    lamps.light(renderer, lookNorth());
    expect(map()).toHaveLength(1);
    expect(map()[0]?.place?.[0]).toBeCloseTo(4, 5);
    lamps.rest();
  });

  describe("as it is drawn", () => {
    function drawnCar(pose: Partial<CarPose>, z = -20) {
      const [near] = createCarMeshes("cars", 2);
      if (!near) throw new Error("no mesh");
      // Heading 0 is towards +z, so it comes to the camera.
      near.mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, GROUND, z));
      near.look(0, 1, 0xffffff, 0);
      near.pose(0, { ...STILL, ...pose });
      near.mesh.count = 1;
      return near.mesh;
    }
    const picture = (...drawn: Object3D[]) => {
      const { lamps, renderer, map, glow } = setUp({ drawn: () => drawn });
      lamps.light(renderer, lookNorth());
      const all = { map: map(), glow: glow() };
      lamps.rest();
      return all;
    };

    it("has two headlamps with cones, two tail lamps, and a red shine behind it", () => {
      const { map, glow } = picture(drawnCar({ driver: 1 }));
      const halos = glow.filter(({ tint }) => tint?.[3] === 0);
      expect(halos).toHaveLength(4);
      expect(glow.filter(({ tint }) => tint?.[3] === 1)).toHaveLength(2);
      const [ahead, behind] = [1, -1].map((side) => halos.filter(({ axis }) => axis?.[2] === side));
      for (const { place } of ahead ?? []) expect(place?.[2]).toBeGreaterThan(-18);
      for (const { place, tint } of behind ?? []) {
        expect(place?.[2]).toBeLessThan(-22);
        expect(tint?.[0]).toBeGreaterThan(5 * (tint?.[1] ?? 1));
      }
      expect(map).toHaveLength(1);
      expect(map[0]?.tint?.[0]).toBeGreaterThan(5 * (map[0]?.tint?.[1] ?? 1));
    });

    it("has its lamps where a dented car stands, whose mesh is at its place (REQ-082)", () => {
      const turned = (from: Matrix4) => {
        const mesh = drawnCar({ driver: 1 });
        const place = new Matrix4().makeTranslation(3, GROUND, -20).multiply(from);
        mesh.setMatrixAt(0, place);
        return mesh;
      };
      const quarter = new Matrix4().makeRotationY(Math.PI / 2);
      const own = drawnCar({ driver: 1 });
      own.setMatrixAt(0, new Matrix4());
      own.position.set(3, GROUND, -20);
      own.quaternion.setFromRotationMatrix(quarter);
      const [dented, whole] = [picture(own), picture(turned(quarter))];
      expect(whole.glow).toHaveLength(6);
      expect(dented.map).toHaveLength(1);
      const numbers = ({ map, glow }: typeof whole) =>
        [...map, ...glow].flatMap((square) => Object.values(square).flat());
      const wanted = numbers(whole);
      expect(numbers(dented)).toHaveLength(wanted.length);
      numbers(dented).forEach((value, i) => {
        expect(value).toBeCloseTo(wanted[i] as number, 5);
      });
    });

    it("is dark when nobody drives it, and when it is far away", () => {
      expect(picture(drawnCar({ driver: 0 }))).toEqual({ map: [], glow: [] });
      expect(picture(drawnCar({ driver: 1 }, -300))).toEqual({ map: [], glow: [] });
    });

    it("has halos without cones from 110 m on", () => {
      const tints = picture(drawnCar({ driver: 1 }, -150)).glow.map(({ tint }) => tint?.[3]);
      expect(tints).toEqual([0, 0, 0, 0]);
    });

    it("has brighter tail lamps while it brakes, and brighter headlamps while it flashes", () => {
      const lamp = (pose: Partial<CarPose>, side: number) =>
        brightness(picture(drawnCar(pose)).glow.find(({ axis }) => axis?.[2] === side));
      expect(lamp({ driver: 1, brake: 1 }, -1)).toBeGreaterThan(1.7 * lamp({ driver: 1 }, -1));
      expect(lamp({ driver: 2 }, 1)).toBeGreaterThanOrEqual(2 * lamp({ driver: 1 }, 1));
    });

    it("skips what is hidden or no car", () => {
      const hidden = drawnCar({ driver: 1 });
      hidden.visible = false;
      expect(picture(hidden, new Mesh(), new InstancedMesh(new Mesh().geometry, [], 1))).toEqual({
        map: [],
        glow: [],
      });
    });
  });
});

describe("REQ-075 the vehicle of the player", () => {
  const player = (driven: boolean, health = 100, braking = false) => {
    const { root } = createAnyVehicle("hatchback");
    root.position.set(0, GROUND, -5);
    const damage = { ...FULL_HEALTH, health };
    return () => ({ root, id: "hatchback" as const, damage, driven, braking });
  };

  it("has a cone of light in the shader, halos and cones in the air", () => {
    const { lamps, renderer, map, glow } = setUp({ player: player(true) });
    lamps.light(renderer, lookNorth());
    const { numbers } = lampLight;
    expect(numbers[5]).toBeCloseTo(GROUND + 0.66, 1);
    expect(numbers[6]).toBeCloseTo(-3, 1);
    expect(numbers[7]).toBeGreaterThan(1);
    expect(numbers[10]).toBeGreaterThan(0.99);
    expect(numbers[11]).toBeCloseTo(0.42, 6);
    // Two lamps in front with their cones, two behind.
    expect(glow()).toHaveLength(6);
    // Only the red shine is in the map, behind the middle of the car.
    expect(map()).toHaveLength(1);
    expect(map()[0]?.place?.[0]).toBeCloseTo(0, 5);
    expect(map()[0]?.place?.[1]).toBeCloseTo(-8, 1);
    lamps.rest();
  });

  it("has tail lamps and a red shine 2.2 times as bright while it brakes", () => {
    const [steady, braking] = [false, true].map((braking) => {
      const { lamps, renderer, map, glow } = setUp({ player: player(true, 100, braking) });
      lamps.light(renderer, lookNorth());
      const tail = glow().find(({ axis }) => (axis?.[2] ?? 0) < -0.9);
      const light = [brightness(tail), brightness(map()[0])];
      lamps.rest();
      return light;
    });
    for (const i of [0, 1]) expect((braking?.[i] ?? 0) / (steady?.[i] ?? NaN)).toBeCloseTo(2.2, 5);
  });

  it("is dark while it is parked", () => {
    const { lamps, renderer, map, glow } = setUp({ player: player(false) });
    lampLight.numbers[7] = 5;
    lamps.light(renderer, lookNorth());
    expect(lampLight.numbers[7]).toBe(0);
    expect([map(), glow()]).toEqual([[], []]);
    lamps.rest();
  });

  it("has only its tail lamps when its front is broken", () => {
    const { lamps, renderer, glow } = setUp({ player: player(true, 0) });
    lamps.light(renderer, lookNorth());
    expect(lampLight.numbers[7]).toBe(0);
    expect(glow()).toHaveLength(2);
    lamps.rest();
  });
});

describe("REQ-104 the vehicle of the other player", () => {
  const vehicle = (z: number, { driven = true, health = 100 } = {}) => {
    const { root } = createAnyVehicle("hatchback");
    root.position.set(0, GROUND, z);
    const damage = { ...FULL_HEALTH, health };
    return { root, id: "hatchback" as const, damage, driven, braking: false };
  };

  it("lights the street as a car of the traffic does, and has its lamps", () => {
    const { lamps, renderer, map, glow } = setUp({
      player: () => vehicle(-5),
      others: () => [vehicle(-30)],
    });
    lamps.light(renderer, lookNorth());
    // The cone in the shader is that of the player of this view.
    expect(lampLight.numbers[6]).toBeCloseTo(-3, 1);
    expect(glow()).toHaveLength(12);
    const white = map().filter(({ tint }) => (tint?.[2] ?? 0) > 0.5 * (tint?.[0] ?? 0));
    expect(white).toHaveLength(1);
    expect(map()).toHaveLength(3);
    const [place, tint] = [white[0]?.place, brightness(white[0])];
    lamps.rest();
    const traffic = setUp({ traffic: () => trafficOf([at(0, -30)]) });
    traffic.lamps.light(traffic.renderer, lookNorth());
    const [beam] = traffic.map();
    expect(tint).toBeCloseTo(brightness(beam), 6);
    for (const i of [0, 1, 2]) expect(place?.[i]).toBeCloseTo(beam?.place?.[i] ?? NaN, 1);
    traffic.lamps.rest();
  });

  it("has no light ahead while it is parked or its front is broken", () => {
    const { lamps, renderer, map, glow } = setUp({
      others: () => [vehicle(-30, { driven: false }), vehicle(-20, { health: 0 })],
    });
    lamps.light(renderer, lookNorth());
    expect(lampLight.numbers[7]).toBe(0);
    expect([map().length, glow().length]).toEqual([1, 2]);
    lamps.rest();
  });

  it("asks for each camera who is in its view", () => {
    const [player, others] = [vi.fn(() => undefined), vi.fn(() => [])];
    const { lamps, renderer } = setUp({ player, others });
    const camera = lookNorth();
    lamps.light(renderer, camera);
    expect([player.mock.calls, others.mock.calls]).toEqual([[[camera]], [[camera]]]);
    lamps.rest();
  });
});

describe("REQ-075 a car of the street that the player drives", () => {
  const taken = (type: TakenType, { driven = true, health = 100 } = {}) => {
    const model = createTakenModel({ type, colour: 0x2f6aa8, health: 100 });
    const move = (dt: number) => {
      model.place({ x: 0, z: -5, heading: 0, speed: 0, steerAngle: 0 }, () => GROUND, dt);
    };
    move(0);
    const damage = { ...FULL_HEALTH, health };
    const player = () => ({ root: model.root, id: type, damage, driven, braking: false });
    return { model, move, player };
  };
  /** The strength of the headlamps, and how many squares are in the map and in the air. */
  function picture(sources: Partial<LampSources>) {
    const { lamps, renderer, map, glow } = setUp(sources);
    lamps.light(renderer, lookNorth());
    const all = { power: lampLight.numbers[7], map: map(), glow: glow() };
    lamps.rest();
    return all;
  }

  it.each([0, 1, 2, 3, 4, 5, 6, 7, "police"] as const)("lights the street as type %s", (type) => {
    const { power, map, glow } = picture({ player: taken(type).player });
    const { root } = createAnyVehicle("hatchback");
    const red = {
      root,
      id: "hatchback" as const,
      damage: FULL_HEALTH,
      driven: true,
      braking: false,
    };
    expect(power).toBe(picture({ player: () => red }).power);
    // Two lamps in front with their cones, two behind, and the red shine.
    expect([map.length, glow.length]).toEqual([1, 6]);
  });

  it("is dark while it is parked, and has only its tail lamps with a broken front", () => {
    const parked = picture({ player: taken(6, { driven: false }).player });
    expect(parked).toEqual({ power: 0, map: [], glow: [] });
    const broken = picture({ player: taken(6, { health: 0 }).player });
    expect([broken.power, broken.map.length, broken.glow.length]).toEqual([0, 1, 2]);
  });

  describe("and the blue lights of the police", () => {
    const blueIn = (map: Record<string, number[]>[]) =>
      map.filter(({ tint }) => (tint?.[2] ?? 0) > 3 * (tint?.[0] ?? 0));

    it("throw a soft light to the side of the one that is lit, while they flash", () => {
      const { model, move, player } = taken("police");
      expect(blueIn(picture({ player }).map)).toEqual([]);
      if (!model.siren) throw new Error("no siren");
      model.siren.on = true;
      // The first light is on the left, and with heading 0 that is +x.
      const sides = [1 / 60, 0.35].map((dt) => {
        move(dt);
        const [blue, ...more] = blueIn(picture({ player }).map);
        expect(more).toEqual([]);
        expect((blue?.place?.[2] ?? 0) * 200 - 50).toBeCloseTo(GROUND, 3);
        return blue?.place?.[0] ?? NaN;
      });
      expect(sides[0]).toBeGreaterThan(1);
      expect(sides[1]).toBeCloseTo(-(sides[0] as number), 5);
      model.siren.on = false;
      move(1 / 60);
      expect(blueIn(picture({ player }).map)).toEqual([]);
    });

    it("shine from each police car of a chase, but not from one that is done for", () => {
      const model = createPoliceModel();
      const pose = { x: 4, y: GROUND, z: -12, heading: Math.PI / 2, speed: 9 };
      const poses = [pose, { ...pose, x: 30 }, { ...pose, x: -30, dead: true as const }];
      const draw = (flashing: boolean) => {
        model.update(poses, [{ x: 0, y: GROUND, z: 0 }], () => flashing, 0);
        return blueIn(picture({ drawn: () => model.group.children }).map);
      };
      expect(draw(false)).toEqual([]);
      const blue = draw(true);
      expect(blue).toHaveLength(2);
      // The next picture has the same light at the same place.
      expect(draw(true)).toEqual(blue);
      // Heading a quarter turn: ahead is +x, and the left side is -z.
      expect(Math.abs((blue[0]?.place?.[0] ?? NaN) - 4)).toBeLessThan(0.5);
      expect(blue[0]?.place?.[1]).toBeLessThan(-13);
      // After an error the police cars are hidden with their lights as they were (REQ-080).
      model.clear();
      const lights = [...model.group.children];
      expect(blueIn(picture({ drawn: () => lights }).map)).toEqual([]);
      model.group.clear();
      expect(blueIn(picture({ drawn: () => lights }).map)).toEqual([]);
    });
  });
});

describe("REQ-075 the vehicles that the player has left", () => {
  it("have dark glass at night, and their glass of the day after the picture", () => {
    const { root } = createAnyVehicle("hatchback");
    const strengths = () =>
      ["headlight", "taillight"].map((name) => {
        const { material } = root.getObjectByName(name) as Mesh<never, MeshStandardMaterial>;
        return material.emissiveIntensity;
      });
    const day = strengths();
    const { lamps, renderer, map, glow } = setUp({ left: () => [root] });
    lamps.light(renderer, lookNorth());
    expect(Math.max(...strengths())).toBeLessThan(0.05);
    expect([map(), glow(), lampLight.numbers[7]]).toEqual([[], [], 0]);
    lamps.rest();
    expect(strengths()).toEqual(day);
  });
});
