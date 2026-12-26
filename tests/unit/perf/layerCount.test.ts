// SPDX-License-Identifier: GPL-3.0-or-later
import { BoxGeometry, Camera, Group, Mesh, MeshBasicMaterial, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installLayers, type LayerWindow } from "../../perf/layerCount.ts";
import { layerRows, layerTable, type LayerSums } from "../../perf/layerTable.ts";

const STENCIL_KEEP = 7680;
const STENCIL_ADD = 7682;

/** A page whose renderer draws each mesh once, and once more into the maps of its light. */
function page() {
  const info = { render: { calls: 0, triangles: 0 } };
  const scene = new Scene();
  const camera = new Camera();
  /** The cameras of the sharp and of the coarse map of what stands still. */
  const still = [new Camera(), new Camera()];
  const movers = new Camera();
  const houses = new Group();
  const box = () => new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  const house = box();
  const car = box();
  car.castShadow = true;
  houses.add(house);
  scene.add(houses, car);
  let op = STENCIL_KEEP;
  /** The stencil of a picture of one pixel. */
  let stencil = 0;
  const count = () => {
    info.render.calls += 1;
    info.render.triangles += 12;
  };
  let sunRedraws = 0;
  const renderer = {
    info,
    domElement: { width: 1, height: 1 },
    shadowMap: { autoUpdate: true },
    state: {
      buffers: {
        stencil: {
          setTest: vi.fn(),
          setMask: vi.fn(),
          setFunc: vi.fn(),
          setLocked: vi.fn(),
          setOp: (_fail: number, _hidden: number, pass: number) => (op = pass),
        },
      },
    },
    setRenderTarget: vi.fn(),
    resetState: vi.fn(),
    render() {
      stencil = 0;
      const passes = renderer.shadowMap.autoUpdate ? [movers, ...still.slice(0, sunRedraws)] : [];
      for (const light of passes) {
        const [mesh] = light === movers ? [car] : [house];
        // The arguments that the functions use; three.js gives more.
        const hook = [renderer, mesh, camera, light] as unknown as Parameters<
          Mesh["onBeforeShadow"]
        >;
        mesh.onBeforeShadow(...hook);
        count();
        mesh.onAfterShadow(...hook);
      }
      for (const mesh of [house, car]) {
        const hook = [renderer, scene, camera] as unknown as Parameters<Mesh["onBeforeRender"]>;
        mesh.onBeforeRender(...hook);
        count();
        if (op === STENCIL_ADD) stencil += 1;
        mesh.onAfterRender(...hook);
      }
    },
  };
  let wanted = 0;
  let colour = 0;
  let shown = 0;
  const gl = new Proxy(
    {
      EQUAL: 514,
      stencilFunc: (_equal: number, value: number) => (wanted = value),
      uniform1f: (_place: unknown, value: number) => (colour = Math.round(value * 255)),
      clear: () => (shown = 0),
      drawArrays: () => {
        if (stencil === wanted) shown = colour;
      },
      readPixels: (...args: unknown[]) => (args[6] as Uint8Array).set([shown, 0, 0, 255]),
    },
    { get: (known, name) => (Reflect.get(known, name) as unknown) ?? (() => 1) },
  );
  const view = {
    renderer: { ...renderer, getContext: () => gl },
    scene,
    camera,
    movers,
    layerOf: (part: unknown) => (part === house ? "houses" : "vehicle"),
    target: () => ({}),
  };
  vi.stubGlobal("window", {
    __game: { profile: { view } },
    benchMeter: { drawing: false },
  });
  installLayers();
  const benchLayers = (window as unknown as LayerWindow).benchLayers;
  return {
    layers: benchLayers,
    frame: (redraws = 0) => {
      sunRedraws = redraws;
      renderer.shadowMap = view.renderer.shadowMap;
      benchLayers.watch();
      renderer.render();
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("installLayers", () => {
  it("adds up the triangles and draw calls of each layer in each pass", () => {
    const { layers, frame } = page();
    // The frames of the warm-up do not count.
    frame(1);
    layers.done(false, false);
    frame(1);
    layers.done(true, false);
    frame();
    layers.done(true, false);
    expect(layers.sums).toEqual({
      frames: 2,
      sunRedraws: 1,
      work: {
        houses: {
          main: { calls: 2, triangles: 24 },
          sun: { calls: 1, triangles: 12 },
          movers: { calls: 0, triangles: 0 },
        },
        vehicle: {
          main: { calls: 2, triangles: 24 },
          sun: { calls: 0, triangles: 0 },
          movers: { calls: 2, triangles: 24 },
        },
      },
      pixels: [],
    });
  });

  it("REQ-079 counts the redraws of the sharp and of the coarse map on their own", () => {
    const { layers, frame } = page();
    frame(2);
    layers.done(true, false);
    frame(1);
    layers.done(true, false);
    expect(layers.sums).toMatchObject({ frames: 2, sunRedraws: 3 });
    expect(layers.sums.work.houses?.sun).toEqual({ calls: 3, triangles: 36 });
  });

  it("counts how often each pixel is drawn, in all and by layer", () => {
    const { layers, frame } = page();
    frame();
    layers.done(true, true);
    expect(layers.sums.pixels).toEqual([{ all: 2, twice: 1, layers: { houses: 1, vehicle: 1 } }]);
    // The renders that count pixels are not work of the game.
    expect(layers.sums.work.houses?.main).toEqual({ calls: 1, triangles: 12 });
    // Without a sample the page still leaves out its draw calls.
    expect((window as unknown as { benchMeter: { drawing: boolean } }).benchMeter.drawing).toBe(
      false,
    );
  });
});

const sums: LayerSums = {
  frames: 10,
  sunRedraws: 2,
  work: {
    trees: {
      main: { calls: 40, triangles: 1000 },
      sun: { calls: 10, triangles: 400 },
      movers: { calls: 0, triangles: 0 },
    },
    houses: {
      main: { calls: 30, triangles: 9000 },
      sun: { calls: 0, triangles: 0 },
      movers: { calls: 10, triangles: 50 },
    },
  },
  pixels: [
    { all: 2, twice: 0.5, layers: { houses: 1.5, trees: 0.5 } },
    { all: 3, twice: 0.7, layers: { houses: 3 } },
  ],
};

describe("layerRows", () => {
  it("gives the means per frame, the sun per redraw, and the layer with the most work first", () => {
    expect(layerRows(sums)).toEqual([
      { layer: "all", main: 1000, sun: 200, movers: 5, calls: 9, pixels: 2.5, twice: 60 },
      { layer: "houses", main: 900, sun: 0, movers: 5, calls: 4, pixels: 2.25 },
      { layer: "trees", main: 100, sun: 200, movers: 0, calls: 5, pixels: 0.25 },
    ]);
  });

  it("leaves nothing undefined in a scene without a redraw and without samples", () => {
    const { houses } = sums.work;
    const still = { ...sums, sunRedraws: 0, pixels: [], work: { houses } } as LayerSums;
    expect(layerRows(still)[0]).toEqual({
      ...{ layer: "all", main: 900, sun: 0, movers: 5, calls: 4, pixels: 0, twice: 0 },
    });
  });
});

describe("layerTable", () => {
  it("writes one Markdown table for all scenes", () => {
    expect(layerTable({ start: layerRows(sums) })).toBe(
      [
        "| Scene | Layer | Triangles, picture | Triangles, one redraw of the sun map | Triangles, map of the movers | Draw calls | Times the picture is filled |",
        "|---|---|---:|---:|---:|---:|---:|",
        "| start | all | 1,000 | 200 | 5 | 9 | 2.5 (60 % of the pixels more than once) |",
        "| start | houses | 900 | 0 | 5 | 4 | 2.25 |",
        "| start | trees | 100 | 200 | 0 | 5 | 0.25 |",
      ].join("\n"),
    );
  });
});
