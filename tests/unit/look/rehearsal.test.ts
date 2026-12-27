// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the work of the graphics card before the first picture, in small pieces.
import {
  Camera,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  Texture,
  type WebGLRenderer,
} from "three";
import { expect, it, vi } from "vitest";
import {
  caughtUp,
  createRehearsal,
  shadersReady,
  shaderSteps,
  uploadSteps,
} from "../../../src/look/rehearsal";

/** A graphics card that has done its work after so many questions. */
function card(questions: number) {
  const asked = { count: 0, flushed: 0 };
  const gl = {
    ...{ SYNC_GPU_COMMANDS_COMPLETE: 37143, SYNC_STATUS: 37140, UNSIGNALED: 37144 },
    fenceSync: () => ({}),
    getSyncParameter: () => (++asked.count < questions ? 37144 : 37145),
    deleteSync: vi.fn(),
    isContextLost: () => false,
    flush() {
      asked.flushed++;
    },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, asked };
}

it("builds the shaders of each picture without drawing it", async () => {
  const built: (() => void)[] = [];
  const renderer = {
    autoClear: true,
    render: vi.fn(),
    compileAsync: vi.fn(() => new Promise<void>((done) => built.push(done))),
    setRenderTarget: vi.fn(),
    getContext: () => card(1).gl,
    info: { programs: null },
  };
  const { stage, ready } = createRehearsal(renderer as unknown as WebGLRenderer);
  const [scene, camera] = [new Scene(), new Camera()];
  stage.render(scene, camera);
  stage.render(scene, camera);
  expect(renderer.render).not.toHaveBeenCalled();
  expect(renderer.compileAsync.mock.calls).toEqual([
    [scene, camera],
    [scene, camera],
  ]);
  // Everything else is the renderer itself: the shaders depend on its settings and its target.
  stage.setRenderTarget(null);
  expect(renderer.setRenderTarget).toHaveBeenCalledExactlyOnceWith(null);
  stage.autoClear = false;
  expect([stage.autoClear, renderer.autoClear]).toEqual([false, false]);

  const all = vi.fn();
  const waiting = ready().then(all);
  built[0]?.();
  await new Promise((done) => setTimeout(done, 0));
  expect(all).not.toHaveBeenCalled();
  built[1]?.();
  await waiting;
  expect(all).toHaveBeenCalledOnce();
});

it("asks the graphics card again until it has caught up", async () => {
  const { gl, asked } = card(3);
  await caughtUp(gl);
  expect(asked).toEqual({ count: 3, flushed: 1 });
});

it("uses each shader for the first time in a step of its own", async () => {
  const program = () => ({ getUniforms: vi.fn() });
  const [first, gone, last] = [program(), program(), program()];
  const info = { programs: [first, gone, last] };
  const steps = shaderSteps({ info } as unknown as WebGLRenderer);
  steps.next();
  const uses = () => [first, gone, last].map(({ getUniforms }) => getUniforms.mock.calls.length);
  expect(uses()).toEqual([1, 0, 0]);
  info.programs = [first, last];
  steps.next();
  expect(uses()).toEqual([1, 0, 1]);
  expect(steps.next().done).toBe(true);

  const { gl, asked } = card(2);
  const renderer = { info, getContext: () => gl };
  await shadersReady(renderer as unknown as WebGLRenderer);
  expect(asked.count).toBe(2);
  expect(uses()).toEqual([2, 0, 2]);
});

/** A texture whose picture is here, or still loads. */
function texture(name: string, complete = true) {
  const made = new Texture({ complete } as unknown as HTMLImageElement);
  made.name = name;
  made.needsUpdate = true;
  return made;
}

it("uploads the textures that are drawn, one in each step and each once", () => {
  const shared = texture("shared");
  const mesh = (...maps: Texture[]) =>
    new Mesh(
      undefined,
      maps.map((map) => new MeshBasicMaterial({ map })),
    );
  const hidden = new Group();
  hidden.visible = false;
  hidden.add(mesh(texture("hidden")));
  const drawnByCard = texture("drawn by the graphics card");
  Object.assign(drawnByCard, { isRenderTargetTexture: true });
  const empty = new DataTexture(null, 1, 1);
  Object.assign(empty, { image: null, needsUpdate: true });
  const scene = new Scene();
  scene.add(
    new Object3D(),
    mesh(shared, texture("second")),
    new Mesh(undefined, new MeshBasicMaterial({ map: shared })),
    mesh(drawnByCard, texture("still loads", false), new Texture(), empty),
    hidden,
  );
  const sent: string[] = [];
  const steps = uploadSteps(scene, [texture("ground"), shared], ({ name }) => sent.push(name));
  const after: number[] = [];
  while (!steps.next().done) after.push(sent.length);
  expect(sent).toEqual(["shared", "second", "ground"]);
  expect(after).toEqual([1, 2, 3]);
});
