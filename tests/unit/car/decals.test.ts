// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-083: where the decals lie on the vehicles, and what the paint does with them.
import {
  Box3,
  BoxGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
  ShaderChunk,
  ShaderLib,
  Vector2,
  type BufferAttribute,
  type BufferGeometry,
  type WebGLRenderer,
  Raycaster,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { DECAL_IDS } from "../../../src/car/decalChoice";
import {
  addDecals,
  DECAL_PLACES,
  bothSides,
  MOST_MARKS,
  planOf,
  STRIPE_MIDDLE,
  unfold,
  type Mark,
} from "../../../src/car/decals";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createVehicleModel, EARLY_VEHICLES, type EarlyVehicleId } from "../../../src/car/vehicles";
import { CAR_COLOURS } from "../../../src/missions/paint";

const BLUE = CAR_COLOURS.find(({ id }) => id === "blue")?.hex ?? 0;
const WHITE = 0xffffff;
const NAVY = 0x16233f;
const HEART = 0xd3123f;

/** What the shader of a paint gets. */
function shaderOf(material: MeshStandardMaterial) {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader = { vertexShader, fragmentShader, uniforms: {} } as Parameters<
    MeshStandardMaterial["onBeforeCompile"]
  >[0];
  material.onBeforeCompile(shader, undefined as unknown as WebGLRenderer);
  const value = (name: string) => shader.uniforms[name]?.value as unknown;
  const ink = (name: string) => (value(name) as Color).getHex();
  return { shader, value, ink };
}

/** The meshes with the paint of the vehicle. */
function paintedOf({ root, wear }: VehicleModel): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((part) => {
    if (part instanceof Mesh && part.material === wear.looks[0]?.material) found.push(part as Mesh);
  });
  return found;
}

type Triangle = [Vector2, Vector2, Vector2];
/** The triangles of the paint in the plan that the shader draws the decals in. */
function planTriangles(...meshes: Mesh[]): Triangle[] {
  return meshes.flatMap(({ geometry }) => {
    if (!geometry.hasAttribute("uv")) return [];
    const plan = geometry.getAttribute("uv") as BufferAttribute;
    return Array.from({ length: plan.count / 3 }, (_, index) =>
      [0, 1, 2].map((corner) => new Vector2().fromBufferAttribute(plan, index * 3 + corner)),
    ) as Triangle[];
  });
}

function covers([a, b, c]: Triangle, p: Vector2): boolean {
  const side = (from: Vector2, to: Vector2) =>
    (to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x);
  // What stays bare has no area in the plan, and covers nothing.
  if (Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-9) return false;
  const sides = [side(a, b), side(b, c), side(c, a)];
  return sides.every((one) => one >= -1e-6) || sides.every((one) => one <= 1e-6);
}

/** Places over the whole mark: a net over the disc or the box around the heart. */
function net([face, across, up, size, turn = 0]: Mark, round: boolean): Vector2[] {
  const [u, v] = planOf(face, across, up);
  const steps = [-0.95, -0.5, 0, 0.5, 0.95];
  return steps
    .flatMap((x) => steps.map((y) => new Vector2(x, y)))
    .filter((p) => (round ? p.length() < 1 : Math.abs(p.x) * 0.6 < 0.55 + p.y * 0.5 - 0.1))
    .map((p) => (round ? p : new Vector2(p.x * 0.55, p.y * 0.5)))
    .filter((p) => round || Math.abs(p.x) + p.y < 0.6)
    .map((p) => p.multiplyScalar(size).rotateAround(new Vector2(), turn).add(new Vector2(u, v)));
}

const flat = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

describe("the plan of the paint (REQ-083)", () => {
  const plan = (geometry: BufferGeometry) => {
    const uv = unfold(geometry).getAttribute("uv");
    return Array.from({ length: uv.count }, (_, i) => [uv.getX(i), uv.getY(i)]);
  };

  it("lays each side out flat, reads from outside, and leaves the bottom out", () => {
    // Three.js makes the sides of a box in the order right (+x), left, top, bottom, front, back.
    const box = new BoxGeometry(2, 1, 4).toNonIndexed();
    const position = box.getAttribute("position");
    const places = plan(box);
    const faces = ["left", "right", "top", undefined, "front", "rear"] as const;
    places.forEach((place, i) => {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const face = faces[Math.floor(i / 6)];
      const expected = {
        left: [30 - z, 80 + y],
        right: [50 + z, 80 + y],
        top: [STRIPE_MIDDLE - x, z],
        front: [STRIPE_MIDDLE + x, 40 + y],
        rear: [STRIPE_MIDDLE - x, 60 + y],
      };
      expect(place, `corner ${i}`).toEqual(face ? expected[face] : [0, 0]);
      if (face) {
        const across = face === "left" || face === "right" ? z : x;
        expect(planOf(face, across, face === "top" ? z : y)).toEqual(place);
      }
    });
  });

  it("puts a roof beside the first top, and ends where it is told to", () => {
    const box = new BoxGeometry(2, 1, 4).toNonIndexed();
    const uv = unfold(box, { roof: 0, count: 15 }).getAttribute("uv");
    expect([uv.getX(12), uv.getY(12)]).toEqual(planOf("roof", -1, -2));
    expect(planOf("roof", -1, -2)).toEqual([STRIPE_MIDDLE + 1, 18]);
    expect([uv.getX(14), uv.getY(14)]).not.toEqual([0, 0]);
    expect([uv.getX(15), uv.getY(15)]).toEqual([0, 0]);
  });

  it("leaves the inner face of a door bare", () => {
    const door = new BoxGeometry(0.1, 1, 1).toNonIndexed();
    const [left, right] = [door.clone().translate(0.6, 0, 0), door.translate(-0.6, 0, 0)];
    const bare = [left, right].map((side) =>
      [0, 6].map((first) =>
        plan(side)
          .slice(first, first + 6)
          .every(([u, v]) => u === 0 && v === 0),
      ),
    );
    // The first six corners look to the left (+x), the next six to the right.
    expect(bare).toEqual([
      [false, true],
      [true, false],
    ]);
  });

  it("takes a top for a roof from the given height on", () => {
    const top = (roof: number) => {
      const uv = unfold(new BoxGeometry(2, 1, 4).toNonIndexed(), { roof }).getAttribute("uv");
      return [uv.getX(12), uv.getY(12)];
    };
    expect(top(0.5)).toEqual(planOf("roof", -1, -2));
    expect(top(0.51)).toEqual(planOf("top", -1, -2));
  });

  it("reads the same after a dent: a decal goes with the metal", () => {
    const model = createVehicleModel("hatchback");
    model.place(flat, () => 0, 0);
    const bonnet = model.root.getObjectByName("bonnet")?.getObjectsByProperty("type", "Mesh")[0];
    const { geometry } = bonnet as Mesh;
    const before = [...geometry.getAttribute("uv").array];
    const shape = [...geometry.getAttribute("position").array];
    model.dent(flat, { point: [0, 2.05], normal: [0, -1], impactSpeed: 20 });
    expect([...geometry.getAttribute("position").array]).not.toEqual(shape);
    expect([...geometry.getAttribute("uv").array]).toEqual(before);
  });

  it("puts a decal on the door or the bonnet alone, so it goes with a lost one", () => {
    const model = createVehicleModel("hatchback");
    const ownersOf = (...place: Parameters<typeof planOf>) => {
      const point = new Vector2(...planOf(...place));
      return paintedOf(model).flatMap((mesh) => {
        if (!planTriangles(mesh).some((one) => covers(one, point))) return [];
        const names: string[] = [];
        mesh.traverseAncestors(({ name }) => names.push(name));
        return [[mesh.name, ...names].filter(Boolean)];
      });
    };
    const owners = [
      ownersOf("left", 0.3, 0.6),
      ownersOf("right", 0.3, 0.6),
      ownersOf("top", 0.22, 1.2),
    ];
    expect(owners.map((found) => found.length)).toEqual([1, 1, 1]);
    expect(owners.map(([names]) => names)).toEqual([
      expect.arrayContaining(["frontLeft"]),
      expect.arrayContaining(["frontRight"]),
      expect.arrayContaining(["bonnet"]),
    ]);
  });
});

describe.each(EARLY_VEHICLES)("the decals of the %s (REQ-083)", (id) => {
  const marksOf = (places: (typeof DECAL_PLACES)[EarlyVehicleId]) => [
    ...places.hearts.map((mark) => ({ mark, round: false })),
    ...places.number.map((mark) => ({ mark, round: true })),
  ];

  it("lie on paint all over: no edge, window or wheel cuts one", () => {
    const triangles = planTriangles(...paintedOf(createVehicleModel(id)));
    const places = DECAL_PLACES[id];
    const bare = marksOf(places).flatMap(({ mark, round }) => {
      const [rear, front] = places.cabin ?? [0, 0];
      const open = net(mark, round).filter(
        (p) => (p.y > rear && p.y < front) || !triangles.some((one) => covers(one, p)),
      );
      return open.length > 0 ? [`${mark.join()}: ${open.length} places`] : [];
    });
    expect(bare).toEqual([]);
    expect(places.hearts.length).toBeGreaterThan(4);
    expect(places.hearts.length).toBeLessThanOrEqual(MOST_MARKS);
    expect(places.number.length).toBeGreaterThan(2);
    // In several sizes.
    expect(new Set(places.hearts.map(([, , , size]) => size)).size).toBeGreaterThan(2);
  });

  it("are in view from outside: no lamp, handle or launcher hides one", () => {
    const model = createVehicleModel(id);
    model.place(flat, () => 0, 0);
    model.root.updateMatrixWorld(true);
    const painted = new Set<unknown>(paintedOf(model));
    // The way in from outside, and the middle of the mark on that side.
    const rays: Record<Mark[0], (across: number, up: number) => [Vector3, Vector3]> = {
      left: (z, y) => [new Vector3(9, y, z), new Vector3(-1, 0, 0)],
      right: (z, y) => [new Vector3(-9, y, z), new Vector3(1, 0, 0)],
      front: (x, y) => [new Vector3(x, y, 9), new Vector3(0, 0, -1)],
      rear: (x, y) => [new Vector3(x, y, -9), new Vector3(0, 0, 1)],
      top: (x, z) => [new Vector3(x, 9, z), new Vector3(0, -1, 0)],
      roof: (x, z) => [new Vector3(x, 9, z), new Vector3(0, -1, 0)],
    };
    const covered = marksOf(DECAL_PLACES[id]).flatMap(({ mark, round }) => {
      const [face, across, up] = mark;
      const middle = new Vector2(...planOf(face, across, up));
      const mirrored = face !== "right" && face !== "front";
      const spots = net(mark, round);
      const hidden = spots.filter((p) => {
        const u = (p.x - middle.x) * (mirrored ? -1 : 1);
        const [from, way] = rays[face](across + u, up + p.y - middle.y);
        const hit = new Raycaster(from, way).intersectObject(model.root, true);
        return !painted.has(hit.find(({ object }) => object.visible)?.object);
      });
      // The seam of a lid may cross one.
      return hidden.length * 2 < spots.length ? [] : [`${mark.join()}: ${hidden.length} places`];
    });
    expect(covered).toEqual([]);
  });

  it("show at once with a uniform: the same material, shader and meshes", () => {
    const model = createVehicleModel(id);
    const { material } = model.wear.looks[0] as (typeof model.wear.looks)[number];
    const { value } = shaderOf(material);
    const count = paintedOf(model).length;
    const { version } = material;
    expect([value("decalKind"), value("decalCount")]).toEqual([0, 0]);
    const seen = DECAL_IDS.map((decal) => {
      model.wear.decals.show(decal);
      expect(model.wear.decals.shown).toBe(decal);
      return [value("decalKind"), value("decalCount")];
    });
    const { hearts, number } = DECAL_PLACES[id];
    expect(seen).toEqual([
      [0, 0],
      [1, 0],
      [2, hearts.length],
      [3, number.length],
    ]);
    model.wear.decals.show("none");
    expect([value("decalKind"), value("decalCount")]).toEqual([0, 0]);
    expect(material.version).toBe(version);
    expect(paintedOf(model)).toHaveLength(count);
  });

  it("go with every paint, burn black with it and are new after the repair", () => {
    const model = createVehicleModel(id);
    const { ink } = shaderOf((model.wear.looks[0] as (typeof model.wear.looks)[number]).material);
    model.wear.decals.show("stripes");
    expect([ink("decalInk"), ink("decalRim")]).toEqual([WHITE, WHITE]);
    // White stripes would not show on light paint.
    const dark = CAR_COLOURS.filter(({ hex }) => {
      model.paint(hex);
      return ink("decalInk") === NAVY;
    });
    expect(dark.map(({ id }) => id)).toEqual(["yellow", "white", "silver"]);
    // Red hearts would not show on red paint.
    model.wear.decals.show("hearts");
    const pale = CAR_COLOURS.filter(({ hex }) => {
      model.paint(hex);
      return ink("decalInk") === WHITE;
    });
    expect(pale.map(({ id }) => id)).toEqual(["red"]);
    model.paint(BLUE);
    expect([ink("decalInk"), ink("decalRim")]).toEqual([HEART, WHITE]);
    model.burn();
    expect([ink("decalInk"), ink("decalRim")]).toEqual([0x0d0b0a, 0x0d0b0a]);
    // A choice on a wreck does not shine.
    model.wear.decals.show("number");
    expect(ink("decalInk")).toBe(0x0d0b0a);
    model.repair();
    expect([ink("decalInk"), ink("decalRim")]).toEqual([WHITE, WHITE]);
  });
});

it("runs two stripes over the bonnet, the roof, the tail and both bumpers, with paint between (CR-11)", () => {
  const triangles = planTriangles(...paintedOf(createVehicleModel("hatchback")));
  const [middle, half] = DECAL_PLACES.hatchback.stripe;
  const places = [
    ["bonnet", "top", 1.2],
    ["roof", "roof", -0.5],
    ["tail", "rear", 0.75],
    ["front bumper", "front", 0.33],
    ["rear bumper", "rear", 0.6],
  ] as const;
  const onPaint = (across: number, face: (typeof places)[number][1], up: number) =>
    triangles.some((one) => covers(one, new Vector2(...planOf(face, across, up))));
  const wide = [-middle - half, -middle, -middle + half, middle - half, middle, middle + half];
  const bare = places.filter(
    ([, face, up]) => !wide.every((across) => onPaint(across * 0.98, face, up)),
  );
  expect(bare).toEqual([]);
  // The gap is wide enough to be seen from the camera behind the car.
  expect(2 * (middle - half)).toBeGreaterThanOrEqual(0.15);
  expect(2 * half).toBeGreaterThan(0.2);
});

it("ends the stripes of the red car at its windows (REQ-083)", () => {
  // The body goes on under the glass; seen through a window it is the inside.
  const model = createVehicleModel("hatchback");
  const box = new Box3();
  for (const name of ["glass", "rear"])
    box.expandByObject(model.root.getObjectByName(name) as Mesh);
  const { cabin } = DECAL_PLACES.hatchback;
  expect(cabin?.[0]).toBeCloseTo(box.min.z, 1);
  expect(cabin?.[1]).toBeCloseTo(box.max.z, 1);
  const { material } = model.wear.looks[0] as (typeof model.wear.looks)[number];
  expect((shaderOf(material).value("decalCabin") as Vector2).toArray()).toEqual(cabin);
  // The roof has a place of its own in the plan, away from the cabin.
  const { geometry } = model.root.getObjectByName("paint") as Mesh;
  const [plan, position] = [geometry.getAttribute("uv"), geometry.getAttribute("position")];
  const roof = Array.from({ length: plan.count }, (_, i) => i).filter(
    (i) => plan.getY(i) > 15 && plan.getY(i) < 25,
  );
  expect(roof.length).toBeGreaterThan(0);
  expect(Math.min(...roof.map((i) => position.getY(i)))).toBeGreaterThan(1.3);
});

it("has no cabin in the plan of the buggy and the tank (REQ-083)", () => {
  for (const id of ["buggy", "tank"] as const) {
    const material = new MeshStandardMaterial();
    addDecals(material, DECAL_PLACES[id]);
    // Each place of the plan is outside: no decal ends there.
    const { x, y } = shaderOf(material).value("decalCabin") as Vector2;
    for (const v of [-4, 0, 4, 20, 41, 61, 81]) expect(Math.min(v - x, y - v)).toBeLessThan(-30);
  }
});

it("keeps the decals off the pipes, the gun and the wheels (REQ-083)", () => {
  const bare = (id: EarlyVehicleId) =>
    paintedOf(createVehicleModel(id))
      .filter(({ geometry }) => !geometry.hasAttribute("uv"))
      .map(({ name }) => name);
  // A mesh without a plan is at the place 0, 0, where nothing is drawn.
  expect(bare("hatchback")).toEqual([]);
  expect(bare("buggy")).toEqual(["mudguard", "mudguard"]);
  expect(bare("tank")).toEqual(["gun", "roadWheels", "sprockets"]);
  const frame = createVehicleModel("buggy").root.getObjectByName("paint") as Mesh;
  const [plan, position] = ["uv", "position"].map((name) => frame.geometry.getAttribute(name));
  const drawn = Array.from({ length: plan?.count ?? 0 }, (_, i) => i).filter(
    (i) => plan?.getX(i) !== 0,
  );
  expect(drawn.length).toBeGreaterThan(100);
  // The bull bar is the foremost pipe and the hoop round the engine the last one.
  const along = drawn.map((i) => position?.getZ(i) ?? 0);
  expect(Math.max(...along)).toBeLessThan(1.54);
  expect(Math.min(...along)).toBeGreaterThan(-0.67);
});

describe("the shader of the paint (REQ-083)", () => {
  it("draws before the dirt of the tank, only outside, and takes the metal away", () => {
    const material = new MeshStandardMaterial();
    addDecals(material, DECAL_PLACES.tank);
    const { shader } = shaderOf(material);
    const { fragmentShader: fragment, vertexShader: vertex } = shader;
    const at = (text: string) => fragment.indexOf(text);
    expect(at("#include <map_fragment>")).toBeGreaterThan(0);
    expect(at("decalShare =")).toBeGreaterThan(at("#include <map_fragment>"));
    expect(at("#include <color_fragment>")).toBeGreaterThan(at("decalShare ="));
    expect(at("metalnessFactor *=")).toBeGreaterThan(at("#include <metalnessmap_fragment>"));
    expect(fragment).toContain("gl_FrontFacing");
    expect(fragment).toContain(`decalMarks[${MOST_MARKS}]`);
    expect(vertex).toContain("vDecal = uv;");
    // The clear coat mirrors more than plain lacquer (REQ-079). The tank has none and skips it.
    expect(
      at("#ifdef USE_CLEARCOAT\nmaterial.clearcoatF0 = vec3( 0.12 );\n#endif"),
    ).toBeGreaterThan(at("#include <lights_physical_fragment>"));
    // The varying must not be one of three.js.
    expect(Object.values(ShaderChunk).join("")).not.toContain("decal");
  });

  it("is one for all vehicles, with uniforms of their own", () => {
    const [first, second] = [new MeshStandardMaterial(), new MeshStandardMaterial()];
    const plain = first.customProgramCacheKey();
    const [one, two] = [
      addDecals(first, DECAL_PLACES.hatchback),
      addDecals(second, DECAL_PLACES.tank),
    ];
    expect(first.customProgramCacheKey()).toBe(second.customProgramCacheKey());
    expect(first.customProgramCacheKey()).not.toBe(plain);
    one.show("stripes");
    expect(two.shown).toBe("none");
    expect(shaderOf(first).value("decalKind")).toBe(1);
    expect(shaderOf(second).value("decalKind")).toBe(0);
    // A lost graphics context compiles again and gets the same values.
    expect(shaderOf(first).value("decalMarks")).toBe(shaderOf(first).value("decalMarks"));
  });

  it("sends the place, the turn and the size of a mark as one vector", () => {
    const [mark, right] = bothSides([1, 2, 0.5, Math.PI / 2]);
    expect(mark).toEqual(["left", 1, 2, 0.5, Math.PI / 2]);
    expect(right).toEqual(["right", 1, 2, 0.5, -Math.PI / 2]);
    const material = new MeshStandardMaterial();
    const decals = addDecals(material, {
      stripe: [0, 1],
      hearts: bothSides([1, 2, 0.5, Math.PI / 2]),
      number: [],
    });
    decals.show("hearts");
    const marks = shaderOf(material).value("decalMarks") as { toArray(): number[] }[];
    expect(marks).toHaveLength(MOST_MARKS);
    const [x, y, cos, sin] = marks[0]?.toArray() ?? [];
    expect([x, y]).toEqual([29, 82]);
    expect(cos).toBeCloseTo(0, 12);
    expect(sin).toBeCloseTo(2, 12);
  });
});
