// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-024, REQ-040 (owner wish 2026-12-15): the leaf atlases load, the trees show and cast shadows, and
// the fly view over the trees stays within the frame budget of the plan.
import { expect, test, type Page } from "./helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { BufferAttribute, Color, Matrix4, OrthographicCamera, Scene, ShaderLib } from "three";
import { Vector3, Vector4, WebGLRenderTarget } from "three";
import { treeTexture } from "../../src/trees/farTrees";
import { createImpostorMesh } from "../../src/trees/impostor";

interface Frame {
  calls: number;
  triangles: number;
  mode: string;
  staticShadowUpdates: number;
}

/**
 * Records the statistics of every drawn frame. The game calls fenceSync once right after each
 * render, so each record belongs to one real frame (software WebGL draws only a few per second).
 * The start calls it too, to wait for its shaders and textures (REQ-073): only a call after a draw
 * to the screen counts.
 */
async function recordDrawnFrames(page: Page) {
  await page.addInitScript(() => {
    const frames: Frame[] = [];
    Object.defineProperty(window, "__drawnFrames", { value: frames });
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called below via apply(this, args)
    const { fenceSync, drawElements, drawElementsInstanced } = WebGL2RenderingContext.prototype;
    let onScreen = false;
    const look = (gl: WebGL2RenderingContext) => {
      onScreen ||= gl.getParameter(gl.FRAMEBUFFER_BINDING) === null;
    };
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      look(this);
      drawElements.apply(this, args);
    };
    WebGL2RenderingContext.prototype.drawElementsInstanced = function (...args) {
      look(this);
      drawElementsInstanced.apply(this, args);
    };
    WebGL2RenderingContext.prototype.fenceSync = function (...args) {
      const game = window.__game;
      if (game && onScreen) {
        onScreen = false;
        frames.push({
          ...game.render,
          mode: game.mode,
          staticShadowUpdates: game.staticShadowUpdates,
        });
      }
      return fenceSync.apply(this, args);
    };
  });
  return () =>
    page.evaluate(() => [...(window as unknown as { __drawnFrames: Frame[] }).__drawnFrames]);
}

function peak(frames: Frame[]) {
  return {
    calls: Math.max(...frames.map(({ calls }) => calls)),
    triangles: Math.max(...frames.map(({ triangles }) => triangles)),
  };
}

test("an impostor 300 m away reads the matching atlas tile and spans its baked height", async ({
  page,
}) => {
  const tree = { variant: 5, matrix: new Matrix4(), colour: new Color(), centre: new Vector3() };
  const trees = treeTexture([tree]);
  const mesh = createImpostorMesh(new BufferAttribute(new Uint32Array(6), 1), trees, {
    scene: new Scene(),
    camera: new OrthographicCamera(),
    target: new WebGLRenderTarget(),
    shapes: Array.from({ length: 8 }, () => new Vector4(0, 6, 0, 6)),
  });
  const shader = {
    vertexShader: `
      #version 300 es
      precision highp float;
      #define attribute in
      #define USE_BATCHING
      #include <common>
      uniform vec3 cameraPosition;
      uniform mat4 modelMatrix;
      out vec4 vColor;
      out vec2 vMapUv;
      out vec3 bakedPosition;
      #include <batching_pars_vertex>
      void main() {
        #include <batching_vertex>
        #include <beginnormal_vertex>
        #include <begin_vertex>
        bakedPosition = transformed;
        gl_Position = vec4(transformed, 1.0);
      }`.trim(),
    fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: {},
  };
  mesh.material.onBeforeCompile(shader as never, {} as never);
  const corners = await page.evaluate(
    ({ vertexSource, rows, width }) => {
      const context = document.createElement("canvas").getContext("webgl2");
      if (!context) throw new Error("WebGL2 is required");
      const gl = context;
      function compile(type: number, source: string) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error("No shader");
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(shader) ?? "Shader compilation failed");
        }
        return shader;
      }
      const program = gl.createProgram();
      gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, "#version 300 es\nvoid main() {}"));
      gl.transformFeedbackVaryings(program, ["vMapUv", "bakedPosition"], gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? "Shader linking failed");
      }
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      const [size, data] = [[width, 1, 0] as const, new Float32Array(rows)];
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, ...size, gl.RGBA, gl.FLOAT, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform4f(gl.getUniformLocation(program, "impostorShape[5]"), 0, 6, 0, 6);
      const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      gl.uniformMatrix4fv(gl.getUniformLocation(program, "modelMatrix"), false, identity);
      const axis = 300 / Math.sqrt(50);
      gl.uniform3f(gl.getUniformLocation(program, "cameraPosition"), 0, 6 + axis, 7 * axis);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, buffer);
      gl.bufferData(
        gl.TRANSFORM_FEEDBACK_BUFFER,
        5 * Float32Array.BYTES_PER_ELEMENT,
        gl.STREAM_READ,
      );
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, buffer);
      gl.enable(gl.RASTERIZER_DISCARD);
      // The lower left and the upper right corner of the first tree.
      return [0, 3].map((corner) => {
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, corner, 1);
        gl.endTransformFeedback();
        const result = new Float32Array(5);
        gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, result);
        return [...result];
      });
    },
    {
      vertexSource: shader.vertexShader.replace("#include <common>", ""),
      rows: [...(trees.image.data as Float32Array)],
      width: trees.image.width,
    },
  );
  expect(corners.map((corner) => corner.slice(0, 2))).toEqual([
    [15 / 32, 8 / 32],
    [16 / 32, 9 / 32],
  ]);
  for (const [index, side] of [-1, 1].entries()) {
    expect(corners[index]?.[2]).toBeCloseTo(side * 6, 5);
    expect(corners[index]?.[3]).toBeCloseTo(6 + (side * 42) / Math.sqrt(50), 5);
    expect(corners[index]?.[4]).toBeCloseTo((-side * 6) / Math.sqrt(50), 5);
  }
});

test("loads both leaf atlases and draws tree shadows in the first shadow map", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const frames = await recordDrawnFrames(page);
  const atlases = ["broadleaf", "conifer"].map((name) =>
    page.waitForResponse((response) => response.url().endsWith(`/textures/trees/${name}.webp`)),
  );
  await page.goto("./");
  const responses = await Promise.all(atlases);
  expect(responses.map((response) => response.status())).toEqual([200, 200]);
  expect(responses.map((response) => response.headers()["content-type"])).toEqual([
    "image/webp",
    "image/webp",
  ]);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const drawn = (await frames()).length;
  // A busy CI runner needs over 10 s for a picture.
  await expect
    .poll(async () => (await frames()).length, { timeout: 90_000 })
    .toBeGreaterThanOrEqual(drawn + 3);
  const all = await frames();
  expect(all.map(({ staticShadowUpdates }) => staticShadowUpdates)).toEqual(all.map(() => 1));
  console.log(`Start view: ${all.length} frames, peak ${JSON.stringify(peak(all))}`);
  expect(peak(all).calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(peak(all).triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  const screenshot = await page.screenshot({ path: testInfo.outputPath("trees.png") });
  await testInfo.attach("trees", { body: screenshot, contentType: "image/png" });
  expect(errors).toEqual([]);
});

test("REQ-080 a broken atlas is logged and keeps the trees hidden without stopping the game", async ({
  page,
  missing,
}) => {
  test.setTimeout(120_000);
  missing.push("Tree atlas broadleaf");
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning") errors.push(message.text());
  });
  await page.route("**/textures/trees/broadleaf.webp", (route) => route.abort());
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await expect
    .poll(() => errors.filter((text) => text.startsWith("Tree atlas broadleaf did not load")))
    .toHaveLength(1);
});

test("the fly view zoomed out over the trees stays within the frame budget", async ({ page }) => {
  test.setTimeout(120_000);
  const frames = await recordDrawnFrames(page);
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.keyboard.press("KeyV");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("fly");
  await page.mouse.move(640, 360);
  for (let step = 0; step < 12; step++) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(100);
  }
  // Wait for 3 frames drawn after the zoom, so the zoomed-out view is measured.
  const zoomed = (await frames()).length;
  await expect
    .poll(async () => (await frames()).length, { timeout: 45_000 })
    .toBeGreaterThanOrEqual(zoomed + 3);
  const all = await frames();
  const flying = all.filter(({ mode }) => mode === "fly");
  console.log(
    `Fly view: ${flying.length} frames, peak ${JSON.stringify(peak(flying))}; all frames ${JSON.stringify(peak(all))}`,
  );
  expect(flying.length).toBeGreaterThanOrEqual(3);
  expect(peak(all).calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(peak(all).triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
});
