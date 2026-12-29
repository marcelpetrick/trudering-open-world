// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  ShaderLib,
  type BufferGeometry,
  type Material,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { light } from "../../../src/look/light";
import { createStreetLife, loadStreetLife, parseStreetLife } from "../../../src/street";
import { LENS_HEIGHT } from "../../../src/street/furniture";
import type { CanvasLike } from "../../../src/street";
import { collectThings } from "../../../src/street/things";
import { fakeCanvas } from "./fakeCanvas";

// A real browser canvas fits the parameter type.
type CanvasFits = HTMLCanvasElement extends CanvasLike ? true : never;
const canvasFits: CanvasFits = true;

const data = parseStreetLife({
  markings: [
    {
      w: 0.12,
      p: [
        [0, 0],
        [10, 0],
      ],
    },
  ],
  manholes: [[5, 1]],
  signalNodes: [12],
  // Travel along +x is group 0, travel along +z is group 1 (radians from +x toward +z).
  signalApproaches: [
    [12, 0, 0],
    [12, Math.PI / 2, 1],
  ],
  signals: [{ x: 0, z: 5, heading: 0, kind: "car", group: 0 }],
  lamps: [[2, 5, -1.5708]],
  signs: [[4, 5, 0, "205"]],
  busStops: [],
  hedges: [],
  speedTraps: [{ x: 0, z: 0, heading: 0, limit: 50, reach: 3.75, camera: [0, 4.05] }],
});
const flat = { terrain: () => 0 };

afterEach(() => vi.unstubAllGlobals());

describe("street life", () => {
  it("REQ-075 tells where each lamp shines, and leaves out one that is bent or broken", () => {
    const life = createStreetLife(
      parseStreetLife({
        lamps: [
          [2, 5, 0],
          [40, 5, 0],
        ],
        signals: data.signals,
      }),
      flat,
      fakeCanvas(),
    );
    const lit = () => {
      const places: number[][] = [];
      life.eachLamp((x, y, z) => places.push([x, y, z].map((value) => +value.toFixed(3))));
      return places;
    };
    // The lens hangs at the end of the arm.
    expect(lit()).toEqual([
      [3.35, LENS_HEIGHT, 5],
      [41.35, LENS_HEIGHT, 5],
    ]);
    life.setPostPose("lamp", 0, new Matrix4().makeTranslation(0, -1, 0), true);
    expect(lit()).toEqual([[41.35, LENS_HEIGHT, 5]]);
    life.setPostPose("lamp", 0, new Matrix4(), false);
    expect(lit()).toHaveLength(2);
  });

  it("fills missing lists and rejects what is not an object", () => {
    expect(parseStreetLife({}).lamps).toEqual([]);
    expect(() => parseStreetLife(null)).toThrow("streetlife.json must hold an object");
    expect(canvasFits).toBe(true);
  });

  it("leaves out the mesh, the post and the gate of the fixed cameras together (REQ-094)", async () => {
    const json = { speedTraps: data.speedTraps, lamps: data.lamps };
    expect(parseStreetLife(json).speedTraps).toEqual(data.speedTraps);
    const bare = parseStreetLife(json, false);
    expect([bare.speedTraps, bare.lamps]).toEqual([[], data.lamps]);
    const cameras = (one: typeof bare) =>
      collectThings(one).filter(({ kind }) => kind === "camera").length;
    expect([cameras(parseStreetLife(json)), cameras(bare)]).toEqual([1, 0]);
    const fetchFile = () => Promise.resolve(new Response(JSON.stringify(json)));
    const url = new URL("https://example.org/world/streetlife.json");
    const pass = async (fixed: boolean) => {
      const life = await loadStreetLife(url, fetchFile, flat, fakeCanvas(), fixed);
      return life.observeCar({ x: -0.1, z: 0 }, { x: 0.1, z: 0 }, 15, 1000)?.kmh;
    };
    expect([await pass(true), await pass(false)]).toEqual([54, undefined]);
  });

  it("clears the furniture of five bus stops that stands in a house or on a lane (A-60)", () => {
    const stop = { heading: 0, shelter: true, bench: true, bin: true };
    const [inHouse, onLane, north, south, west, other] = [
      [-40.19, 400.75],
      [294.34, -709.52],
      [-1887.28, -562.27],
      [-1892.95, -553.48],
      [-1893.15, -580.9],
      [-40.19, 402],
    ].map(([x = 0, z = 0]) => ({ ...stop, x, z }));
    const { busStops } = parseStreetLife({
      busStops: [inHouse, onLane, north, south, west, other],
    });
    // The list keeps its length and order: names such as stopBin:27 count on it.
    expect(busStops).toEqual([
      { ...inHouse, shelter: false, bench: false, bin: false },
      { ...onLane, bin: false },
      // Three of the stops in front of the Feldbergschule.
      { ...north, shelter: false, bench: false },
      { ...south, shelter: false, bench: false },
      { ...west, shelter: false, bench: false },
      other,
    ]);
  });

  it("REQ-075 dims the traffic signs at night, as no light falls on them", () => {
    const { group } = createStreetLife(data, flat, fakeCanvas());
    const signs = group.getObjectByName("Traffic signs") as Mesh;
    const { color } = signs.material as MeshBasicMaterial;
    const { unlit } = light.now;
    light.set({ unlit: 0.25 });
    (signs.onBeforeRender as unknown as () => void)();
    light.set({ unlit });
    expect(color.toArray()).toEqual([0.25, 0.25, 0.25]);
  });

  it("draws one mesh for each used batch", () => {
    const canvas = fakeCanvas();
    const life = createStreetLife(data, flat, canvas);
    expect(life.group.name).toBe("Street life");
    expect(life.group.children.map((child) => child.name)).toEqual([
      "Road markings",
      "Street furniture",
      "Traffic signs",
      "Lights",
      "Street lamps",
      "Signals (car)",
      "Speed cameras",
    ]);
    expect(life.drawCalls).toBe(7);
    // Each lens is a hexagon: 6 triangles.
    const lights = life.group.children[3] as InstancedMesh;
    expect(lights.geometry.getIndex()?.count).toBe(18);
    const meshes = life.group.children.slice(0, 3) as (Object3D & Pick<Mesh, "geometry">)[];
    const solids = [...meshes, ...(life.group.children.slice(4) as typeof meshes)].reduce(
      (sum, part) =>
        sum +
        ((part.geometry.getIndex()?.count ?? 0) / 3) *
          (part instanceof InstancedMesh ? part.count : 1),
      0,
    );
    expect(life.triangles).toBe(solids + lights.count * 6);
    expect([canvas.width, canvas.height]).toEqual([1280, 128]);
  });

  it("fades the marking material with the road paint", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    const markings = life.group.getObjectByName("Road markings") as Mesh<
      BufferGeometry,
      MeshStandardMaterial
    >;
    // Blended like the streets, over them and under the marks of the tyres.
    expect(markings.material).toMatchObject({ transparent: true, alphaHash: false });
    expect(markings.renderOrder).toBe(-2);
    const shader = {
      uniforms: {},
      vertexShader:
        "#include <common>\n#include <batching_pars_vertex>\n#include <batching_vertex>\n#include <begin_vertex>",
      fragmentShader:
        "#include <common>\n#include <roughnessmap_fragment>\n#include <alphahash_fragment>",
    };
    markings.material.onBeforeCompile(shader as never, {} as never);
    expect(shader.fragmentShader).toContain("smoothstep(85.0, 115.0,");
  });

  it("keeps the marking draw call and submits only the tiles near the road view", () => {
    const life = createStreetLife(
      parseStreetLife({
        manholes: [
          [20, 5],
          [120, 5],
          [240, 5],
          [620, 5],
        ],
      }),
      flat,
      fakeCanvas(),
    );
    const markings = life.group.getObjectByName("Road markings") as Mesh;
    const index = markings.geometry.getIndex();
    expect(index?.count).toBe(72);
    /** The first corner of each part that the graphics card gets, nearest first. */
    const drawn = (x: number, turn = 0) => {
      const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
      camera.position.set(x, 5, 0);
      camera.lookAt(x + Math.cos(turn) * 100, 0, Math.sin(turn) * 100);
      camera.updateMatrixWorld();
      life.updateView(camera);
      markings.onBeforeRender(
        ...([undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>),
      );
      const batch = markings as unknown as {
        _multiDrawStarts: Int32Array;
        _multiDrawCount: number;
      };
      const starts = batch._multiDrawStarts.slice(0, batch._multiDrawCount);
      return Array.from(starts, (start) => index?.getX(start / 2));
    };
    // Covers of 7 corners at 20, 120, 240 and 620 m: only those within 115 m and in view.
    expect(drawn(0)).toEqual([0]);
    expect(drawn(0.5)).toEqual([0]);
    expect(drawn(10)).toEqual([0, 7]);
    expect(drawn(130)).toEqual([14]);
    expect(drawn(130, Math.PI)).toEqual([7, 0]);
    expect(drawn(400)).toEqual([]);
    // The list goes to the graphics card once, not with every 16 m of the way (REQ-073).
    expect(index?.version).toBe(0);
    expect(life.drawCalls).toBe(1);
  });

  it("instances repeated props and culls their lenses at the same distance", () => {
    const life = createStreetLife(
      parseStreetLife({
        lamps: [
          [0, 0, 0],
          [25, 0, 0],
          [600, 0, 0],
        ],
      }),
      flat,
      fakeCanvas(),
    );
    const lamps = life.group.getObjectByName("Street lamps");
    const lights = life.group.getObjectByName("Lights") as InstancedMesh;
    expect(lamps).toBeInstanceOf(InstancedMesh);
    expect((lamps as InstancedMesh).count).toBe(3);
    life.updateView({ x: 0, z: 0 });
    expect([(lamps as InstancedMesh).count, lights.count]).toEqual([2, 2]);
    life.updateView({ x: 600, z: 0 });
    expect([(lamps as InstancedMesh).count, lights.count]).toEqual([1, 1]);
  });

  it("reuses each furniture shape and keeps the packed matrices within a camera cell", () => {
    const stop = { x: 0, z: 0, heading: 1, shelter: true, bench: true, bin: true };
    const life = createStreetLife(
      parseStreetLife({
        signals: [{ x: 1, z: 2, heading: 1, kind: "ped", group: 0 }],
        benches: [
          [3, 5],
          [6, 8],
        ],
        bins: [[0, 0]],
        bollards: [[1, 0]],
        busStops: [stop, { ...stop, x: 20, bin: false }],
      }),
      flat,
      fakeCanvas(),
    );
    const meshes = life.group.children.filter((part) => part instanceof InstancedMesh);
    expect(meshes.map(({ name, count }) => [name, count])).toEqual([
      ["Lights", 2],
      ["Signals (ped)", 1],
      ["Benches", 2],
      ["Bins", 1],
      ["Bollards", 1],
      ["Bus stop shelter", 2],
      ["Bus stop bench", 2],
      ["Bus stop bin", 1],
    ]);
    life.updateView({ x: 3, z: 5 });
    const versions = meshes.map(({ instanceMatrix }) => instanceMatrix.version);
    life.updateView({ x: 4, z: 4 });
    expect(meshes.map(({ instanceMatrix }) => instanceMatrix.version)).toEqual(versions);
    life.updateView({ x: -600, z: 0 });
    expect(meshes.map(({ count }) => count)).toEqual(Array(8).fill(0));
  });

  it("lays the markings on the road surface and the rest on the terrain", () => {
    const ground = { terrain: () => 0, road: (x: number) => (x < 5 ? 0.3 : undefined) };
    const life = createStreetLife(data, ground, fakeCanvas());
    const position = (life.group.children[0] as Mesh).geometry.getAttribute("position");
    expect([position.getY(0), position.getY(position.count - 1)]).toEqual([
      Math.fround(0.32),
      Math.fround(0.01),
    ]);
  });

  it("leaves out empty meshes", () => {
    expect(createStreetLife(parseStreetLife({}), flat, fakeCanvas()).drawCalls).toBe(0);
  });

  it("recolours the lenses only when the light state changes", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    const lights = life.group.children[3] as InstancedMesh;
    const colors = lights.instanceColor;
    life.update(0, 0);
    const version = colors?.version ?? 0;
    // Lens 0 is the lamp; lenses 1 to 3 are red, amber and green of the group 0 head.
    expect([colors?.getX(1), colors?.getY(3)]).toEqual([Math.fround(0.15), 1]);
    expect(life.aspect).toEqual(["green", "red"]);
    life.update(0.5, 500);
    expect(colors?.version).toBe(version);
    life.update(20, 20000);
    expect(colors?.version).toBe(version + 1);
    expect(colors?.getX(2)).toBe(1); // amber
    life.update(41.5, 41500);
    expect([colors?.getX(1), colors?.getX(2)]).toEqual([1, 1]); // red and amber
  });

  it("REQ-021 gives each junction its own time, and lens, lane and walk light the same one", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    const colors = (life.group.getObjectByName("Lights") as InstancedMesh).instanceColor;
    const show = () => [
      life.trafficLightState(12, Math.PI / 2),
      ...[1, 2, 3].map((slot) => Math.max(colors?.getX(slot) ?? 0, colors?.getY(slot) ?? 0) === 1),
    ];
    life.update(10, 10000);
    expect(show()).toEqual(["green", false, false, true]);
    expect(life.walkLight(0)).toBe("red");
    // The road of the light is the crossing road now, and its junction is 5 s behind the clock.
    life.followTimes({
      approaches: [[12, 0, 1]],
      offsets: new Map([[12, 5]]),
      signals: [{ group: 1, offset: 5 }],
    });
    expect(show()).toEqual(["red", true, false, false]);
    expect([life.walkLight(0), life.aspect]).toEqual(["green", ["green", "red"]]);
    life.update(29.5, 29500);
    expect([show(), life.aspect]).toEqual([
      ["red", true, true, false],
      ["red", "green"],
    ]);
    life.update(30, 30000);
    expect([show(), life.walkLight(0)]).toEqual([["green", false, false, true], "red"]);
  });

  it("REQ-021 lets a lit lens of a light grow with the distance, on the way to the graphics card", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    const material = (life.group.getObjectByName("Lights") as InstancedMesh).material as Material;
    const shader = { vertexShader: ShaderLib.basic.vertexShader };
    material.onBeforeCompile(shader as WebGLProgramParametersWithUniforms, undefined as never);
    expect(shader.vertexShader).toContain("transformed.xy *= clamp( away / 35.0, 1.0, 2.5 );");
  });

  it("gives each traffic lane the group of the approach it drives", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    // Lane headings: 0 drives along +z, pi/2 along +x.
    const alongX = Math.PI / 2;
    const alongZ = 0;
    life.update(0, 0);
    expect([life.trafficLightState(12, alongX), life.trafficLightState(12, alongZ)]).toEqual([
      "green",
      "red",
    ]);
    // A lane a little off the approach heading still finds it.
    expect(life.trafficLightState(12, alongX + 0.3)).toBe("green");
    // A side arm 34° off the approach has no light of its own.
    expect(life.trafficLightState(12, alongX + 0.6)).toBe("off");
    expect(life.trafficLightState(12, -alongX)).toBe("off");
    expect(life.trafficLightState(99, alongX)).toBe("off");
    life.update(20.5, 20500);
    expect(life.trafficLightState(12, alongX)).toBe("amber");
    // Red and amber counts as red: no group may drive from 23 s to 25 s.
    life.update(24.5, 24500);
    expect([life.trafficLightState(12, alongX), life.trafficLightState(12, alongZ)]).toEqual([
      "red",
      "red",
    ]);
    life.update(30, 30000);
    expect([life.trafficLightState(12, alongX), life.trafficLightState(12, alongZ)]).toEqual([
      "red",
      "green",
    ]);
  });

  it("colours each signal head by its own group", () => {
    const life = createStreetLife(
      parseStreetLife({
        signals: [
          { x: 0, z: 0, heading: 0, kind: "car", group: 1 },
          { x: 5, z: 0, heading: 0, kind: "car", group: 0 },
        ],
      }),
      flat,
      fakeCanvas(),
    );
    life.update(0, 0);
    const colors = (life.group.getObjectByName("Lights") as InstancedMesh).instanceColor;
    // Head one (group 1): red lit, green dim. Head two (group 0): red dim, green lit.
    expect([colors?.getX(0), colors?.getY(2), colors?.getX(3), colors?.getY(5)]).toEqual([
      1,
      Math.fround(0.15),
      Math.fround(0.15),
      1,
    ]);
  });

  it("flashes the camera that caught the car and reports the speed", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    life.update(0, 0);
    expect(life.observeCar({ x: -0.1, z: 0 }, { x: 0.1, z: 0 }, 10, 500)).toBeNull();
    const hit = life.observeCar({ x: -0.1, z: 0 }, { x: 0.1, z: 0 }, 15, 1000);
    expect(hit?.kmh).toBe(54);
    expect(life.flashOpacity(1000)).toBe(0.6);
    life.update(1, 1000);
    const lights = life.group.children[3] as InstancedMesh;
    expect(lights.instanceColor?.getX(4)).toBe(1);
    expect(life.flashOpacity(1400)).toBe(0);
  });

  it("throws without a 2D canvas", () => {
    expect(() => createStreetLife(data, flat, fakeCanvas(null))).toThrow(
      "Street life needs a 2D canvas.",
    );
  });

  it("loads streetlife.json", async () => {
    const fetchFile = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ lamps: [[0, 0, 0]] }))),
    );
    const url = new URL("https://example.org/world/streetlife.json");
    const life = await loadStreetLife(url, fetchFile, flat, fakeCanvas());
    expect(fetchFile).toHaveBeenCalledWith(url);
    expect(life.drawCalls).toBe(2);
    const gone = () => Promise.reject(new Error("HTTP 404"));
    await expect(loadStreetLife(url, gone, flat, fakeCanvas())).rejects.toThrow("HTTP 404");
  });
});

it("instances bicycle stands and yellow post boxes at their packed sites", () => {
  const street = createStreetLife(
    parseStreetLife({
      bikeStands: [
        [1, 2, Math.PI / 2],
        [600, 0, 0],
      ],
      postBoxes: [[3, 4, 0]],
    }),
    { terrain: (x, z) => x + z },
    fakeCanvas(),
  );
  const stands = street.group.getObjectByName("Bicycle stands") as InstancedMesh;
  const boxes = street.group.getObjectByName("Post boxes") as InstancedMesh;
  expect(stands).toBeInstanceOf(InstancedMesh);
  expect(boxes).toBeInstanceOf(InstancedMesh);
  expect([stands.count, boxes.count]).toEqual([2, 1]);
  expect(Array.from(stands.instanceMatrix.array.slice(12, 15))).toEqual([1, 3, 2]);
  expect(Array.from(boxes.instanceMatrix.array.slice(12, 15))).toEqual([3, 7, 4]);
  const yellow = boxes.geometry.getAttribute("color");
  expect([yellow.getX(0), yellow.getY(0), yellow.getZ(0)]).toEqual([
    Math.fround(0.98),
    Math.fround(0.67),
    Math.fround(0.02),
  ]);
  street.updateView({ x: 600, z: 0 });
  expect([stands.count, boxes.count]).toEqual([1, 0]);
});

it("packs props and lenses in front of the camera when it turns in the same cell", () => {
  const life = createStreetLife(
    parseStreetLife({
      lamps: [[0, -20, 0]],
      bins: [
        [0, 20],
        [6, -5],
      ],
      parkedCars: [[0, -24, 0]],
    }),
    flat,
    fakeCanvas(),
  );
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.y = 2;
  const counts = () =>
    ["Street lamps", "Lights", "Bins", "Parked cars 1"].map(
      (name) => (life.group.getObjectByName(name) as InstancedMesh).count,
    );
  camera.lookAt(0, 2, -10);
  life.updateView(camera);
  expect(counts()).toEqual([1, 1, 0, 1]);
  // REQ-098: the player has taken the parked car.
  life.hideParked(0);
  camera.lookAt(0.01, 2, -10);
  life.updateView(camera);
  expect(counts()).toEqual([1, 1, 0, 0]);
  camera.lookAt(0, 2, 10);
  life.updateView(camera);
  expect(counts()).toEqual([0, 0, 1, 0]);
});

it("packs a moved lamp and its lens when they enter a stationary view", () => {
  const life = createStreetLife(parseStreetLife({ lamps: [[0, 20, 0]] }), flat, fakeCanvas());
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.lookAt(0, 0, -20);
  life.updateView(camera);
  const lamp = life.group.getObjectByName("Street lamps") as InstancedMesh;
  const lights = life.group.getObjectByName("Lights") as InstancedMesh;
  expect([lamp.count, lights.count]).toEqual([0, 0]);
  life.setPostPose("lamp", 0, new Matrix4().makeTranslation(0, 0, -40), true);
  expect([lamp.count, lights.count]).toEqual([1, 1]);
  expect(lamp.instanceMatrix.array[14]).toBe(-20);
  expect(lights.instanceMatrix.array[14]).toBe(-20);
});
