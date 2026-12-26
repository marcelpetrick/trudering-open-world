// SPDX-License-Identifier: GPL-3.0-or-later
// Counts in the page what each layer of the scene draws (REQ-073). Playwright sends the function as
// text, so it uses only its own names.
import type { Camera, Object3D } from "three";
import type { LayerSums, Pass } from "./layerTable.ts";

export interface LayerWindow {
  benchLayers: {
    readonly sums: LayerSums;
    /** Call it before each frame: it finds what is new in the scene. */
    readonly watch: () => void;
    /** Call it after each frame. `sample` also counts the pixels, which takes seconds. */
    readonly done: (measured: boolean, sample: boolean) => void;
  };
}

export function installLayers() {
  const view = window.__game?.profile?.view;
  if (!view) throw new Error("The page has no profiling hooks.");
  const { renderer, scene, camera, movers, layerOf, target: makeTarget } = view;
  const { render } = renderer.info;
  const { benchMeter: meter } = window as unknown as { benchMeter: { drawing: boolean } };
  const KEEP = 7680;
  const ADD = 7682;
  /** More layers of paint on one pixel than this do not occur. */
  const MOST = 60;

  const sums: LayerSums = { frames: 0, sunRedraws: 0, work: {}, pixels: [] };
  const watched = new WeakSet<Object3D>();
  let frame: { layer: string; pass: Pass; calls: number; triangles: number }[] = [];
  /** The cached shadow maps that this frame draws again. */
  const redrawn = new Set<Camera>();
  let before = { calls: 0, triangles: 0 };
  /** The layers whose pixels are counted now; undefined while a frame of the game is drawn. */
  let counted: ReadonlySet<string> | undefined;

  function watch() {
    scene.traverse((part) => {
      if (!("material" in part) || watched.has(part)) return;
      watched.add(part);
      const layer = layerOf(part);
      const beforeRender = part.onBeforeRender.bind(part);
      const afterRender = part.onAfterRender.bind(part);
      const beforeShadow = part.onBeforeShadow.bind(part);
      const afterShadow = part.onAfterShadow.bind(part);
      const start = () => (before = { calls: render.calls, triangles: render.triangles });
      const end = (pass: Pass) => {
        if (counted) return;
        const calls = render.calls - before.calls;
        frame.push({ layer, pass, calls, triangles: render.triangles - before.triangles });
      };
      part.onBeforeRender = (...args) => {
        beforeRender(...args);
        if (counted)
          renderer.state.buffers.stencil.setOp(KEEP, KEEP, counted.has(layer) ? ADD : KEEP);
        start();
      };
      part.onAfterRender = (...args) => {
        end("main");
        afterRender(...args);
      };
      part.onBeforeShadow = (...args) => {
        beforeShadow(...args);
        start();
      };
      part.onAfterShadow = (...args) => {
        const [, , , seenFrom] = args;
        if (seenFrom !== movers) redrawn.add(seenFrom);
        end(seenFrom === movers ? "movers" : "sun");
        afterShadow(...args);
      };
    });
  }

  const gl = renderer.getContext() as WebGL2RenderingContext;
  // Half the size gives the same shares in a quarter of the time.
  const [width, height] = [renderer.domElement.width, renderer.domElement.height].map((pixels) =>
    Math.ceil(pixels / 2),
  ) as [number, number];
  let target: ReturnType<typeof makeTarget> | undefined;
  let program: WebGLProgram | undefined;
  function paint() {
    if (program) return program;
    program = gl.createProgram();
    for (const [type, source] of [
      [
        gl.VERTEX_SHADER,
        "void main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }",
      ],
      [
        gl.FRAGMENT_SHADER,
        "precision highp float; uniform float times; out vec4 colour; void main() { colour = vec4(times, 0, 0, 1); }",
      ],
    ] as const) {
      const shader = gl.createShader(type) as WebGLShader;
      gl.shaderSource(shader, `#version 300 es\n${source}`);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  }

  /**
   * Draws the frame again with the materials of the game. The stencil adds 1 wherever a layer of
   * `layers` passes the depth test, so it holds how often each pixel is drawn.
   */
  function fill(layers: ReadonlySet<string>) {
    counted = layers;
    target ??= makeTarget(width, height);
    const { stencil } = renderer.state.buffers;
    renderer.setRenderTarget(target);
    stencil.setTest(true);
    stencil.setMask(255);
    stencil.setFunc(519, 0, 255);
    stencil.setLocked(true);
    renderer.render(scene, camera);
    stencil.setLocked(false);
    counted = undefined;

    // A stencil cannot be read, so each value paints its number.
    const painter = paint();
    gl.useProgram(painter);
    gl.bindVertexArray(null);
    for (const state of [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND]) gl.disable(state);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.stencilOp(KEEP, KEEP, KEEP);
    const times = gl.getUniformLocation(painter, "times");
    for (let value = 1; value <= MOST; value++) {
      gl.stencilFunc(gl.EQUAL, value, 255);
      gl.uniform1f(times, value / 255);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const pixels = new Uint8Array(4 * width * height);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    renderer.resetState();
    renderer.setRenderTarget(null);
    let all = 0;
    let twice = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const value = pixels[i] as number;
      all += value;
      if (value > 1) twice += 1;
    }
    return { all: all / (width * height), twice: twice / (width * height) };
  }

  function countPixels() {
    const names = new Set(frame.filter(({ pass }) => pass === "main").map(({ layer }) => layer));
    const { drawing } = meter;
    const { autoUpdate } = renderer.shadowMap;
    meter.drawing = true;
    renderer.shadowMap.autoUpdate = false;
    sums.pixels.push({
      ...fill(names),
      layers: Object.fromEntries([...names].map((name) => [name, fill(new Set([name])).all])),
    });
    renderer.shadowMap.autoUpdate = autoUpdate;
    meter.drawing = drawing;
  }

  function done(measured: boolean, sample: boolean) {
    if (measured) {
      sums.frames += 1;
      sums.sunRedraws += redrawn.size;
      for (const { layer, pass, calls, triangles } of frame) {
        const none = () => ({ calls: 0, triangles: 0 });
        const work = (sums.work[layer] ??= { main: none(), sun: none(), movers: none() })[pass];
        work.calls += calls;
        work.triangles += triangles;
      }
      if (sample) countPixels();
    }
    frame = [];
    redrawn.clear();
  }

  Object.assign(window, { benchLayers: { sums, watch, done } });
}
