// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-001, REQ-073, REQ-075, REQ-022, REQ-104: the scene with its camera, the size of the canvas, the
// night that loads when it is chosen, and the red flash.
import { Group, HemisphereLight, Object3D, type Vector2, type WebGLRenderer } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHASE_BASE_FOV } from "../../../src/car/camera";
import { createParts } from "../../../src/guard/parts";
import { installLook } from "../../../src/look/install";
import { MOVER_LAYER } from "../../../src/shadows";
import { openNight } from "../../../src/night/open";
import { DAY } from "../../../src/look/light";
import { openFlash, openTimeOfDay, openView, type NightHost } from "../../../src/views/open";

const fx = vi.hoisted(() => ({ setViewport: vi.fn(), group: {} }));
vi.mock("../../../src/fx/index", () => ({ createCarEffects: () => fx }));
vi.mock("../../../src/look/install", () => ({ installLook: vi.fn(() => ({ quality: "high" })) }));
vi.mock("../../../src/night/open", () => ({ openNight: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  fx.group = new Group();
});

/** A canvas of 300 × 150, as each new one is, and a window of 1000 × 500. */
function setup(lost = false) {
  const canvas = { width: 300, height: 150, ratio: 1 };
  const renderer = {
    getSize: (out: Vector2) => out.set(canvas.width, canvas.height),
    getPixelRatio: () => canvas.ratio,
    getDrawingBufferSize: (out: Vector2) =>
      out.set(canvas.width * canvas.ratio, canvas.height * canvas.ratio),
    setPixelRatio: vi.fn((ratio: number) => (canvas.ratio = ratio)),
    setSize: vi.fn((width: number, height: number) => Object.assign(canvas, { width, height })),
    compileAsync: vi.fn(() => Promise.resolve()),
  };
  const page = {
    ...{ innerWidth: 1000, innerHeight: 500, devicePixelRatio: 1, addEventListener: vi.fn() },
  };
  const guard = { ...createParts(() => undefined), missing: vi.fn() };
  const gl = { isContextLost: () => lost };
  const view = openView({
    ...{ page, gl, guard },
    renderer: renderer as unknown as WebGLRenderer,
  });
  return { ...view, page, renderer, canvas, guard };
}

describe("the scene and its camera", () => {
  it("has the light of the sky, the sun and the effects, in this order, before the look", () => {
    const { scene, sunShadows, effects, camera, renderer, guard } = setup();
    expect(scene.children[0]).toBeInstanceOf(HemisphereLight);
    expect(scene.children.slice(1)).toEqual([...sunShadows.objects, effects.group]);
    expect(camera.layers.isEnabled(MOVER_LAYER)).toBe(true);
    expect([camera.fov, camera.near, camera.far]).toEqual([CHASE_BASE_FOV, 0.2, 1400]);
    expect(installLook).toHaveBeenCalledExactlyOnceWith(
      ...[renderer, scene, camera, sunShadows, guard.missing],
    );
  });

  it("stands where it is told and looks at the target", () => {
    const { camera, lookAt, placeCamera } = setup();
    placeCamera({ eye: { x: 1, y: 2, z: 3 }, target: { x: 1, y: 2, z: 13 } });
    expect(camera.position.toArray()).toEqual([1, 2, 3]);
    expect(lookAt.toArray()).toEqual([1, 2, 13]);
    const [x, y, z] = camera.getWorldDirection(camera.position.clone()).toArray();
    expect([x, y, z]).toEqual([0, 0, 1].map((to) => expect.closeTo(to, 9) as number));
  });

  it("tells the particles about another field of view, once", () => {
    const { camera, setFov } = setup();
    fx.setViewport.mockClear();
    setFov(CHASE_BASE_FOV);
    expect(fx.setViewport).not.toHaveBeenCalled();
    const before = camera.projectionMatrix.clone();
    setFov(80);
    expect(camera.fov).toBe(80);
    expect(camera.projectionMatrix.equals(before)).toBe(false);
    expect(fx.setViewport.mock.calls).toEqual([[500, 80]]);
  });
});

describe("the size of the canvas", () => {
  it("is that of the window from the start, and follows it", () => {
    const { canvas, camera, page, renderer, resize } = setup();
    expect(canvas).toEqual({ width: 1000, height: 500, ratio: 1 });
    expect(camera.aspect).toBe(2);
    expect(page.addEventListener.mock.calls).toEqual([["resize", resize]]);
    expect(fx.setViewport.mock.calls).toEqual([[500, CHASE_BASE_FOV]]);
    page.innerWidth = 600;
    resize();
    expect([canvas.width, camera.aspect]).toEqual([600, 1.2]);
    expect(renderer.setSize).toHaveBeenCalledTimes(2);
  });

  it("makes no new buffers when nothing changed, and only once for other pixels", () => {
    const { resize, renderer, page } = setup();
    renderer.setSize.mockClear();
    renderer.setPixelRatio.mockClear();
    resize();
    expect(renderer.setPixelRatio).not.toHaveBeenCalled();
    page.devicePixelRatio = 1.25;
    resize();
    expect(renderer.setPixelRatio.mock.calls).toEqual([[1.25]]);
    expect(renderer.setSize).not.toHaveBeenCalled();
    expect(fx.setViewport).toHaveBeenLastCalledWith(625, CHASE_BASE_FOV);
  });

  it("REQ-073 has a share of its pixels while the graphics card is slow", () => {
    const { fit, canvas } = setup();
    fit(0.5);
    expect(canvas).toEqual({ width: 1000, height: 500, ratio: 0.5 });
    fit(1);
    expect(canvas.ratio).toBe(1);
  });
});

it("builds the shaders of a group for the scene, but not for a lost graphics card", async () => {
  const { compile, renderer, camera, scene } = setup();
  const group = new Object3D();
  await compile(group);
  expect(renderer.compileAsync.mock.calls).toEqual([[group, camera, scene]]);
  const lost = setup(true);
  await lost.compile(group);
  expect(lost.renderer.compileAsync).not.toHaveBeenCalled();
});

describe("REQ-075 the night", () => {
  const dome = new Group();
  function night() {
    const lamps = { off: vi.fn(), light: vi.fn(), rest: vi.fn() };
    vi.mocked(openNight).mockResolvedValue({ sky: dome, light: DAY, lamps } as never);
    const guard = { ...createParts(() => undefined), missing: vi.fn() };
    const host = {
      ...{ guard, renderer: "renderer", keep: vi.fn(), cover: vi.fn() },
      ...{ load: vi.fn(() => Promise.resolve(new ArrayBuffer(0))), lampSources: () => undefined },
      compile: vi.fn(() => Promise.resolve()),
    };
    return { host, lamps, guard, time: openTimeOfDay(host as unknown as NightHost) };
  }

  it("loads when it is chosen, with the stars, and covers the day", async () => {
    const { host, time, guard } = night();
    expect(openNight).not.toHaveBeenCalled();
    await time.set("night");
    const given = vi.mocked(openNight).mock.calls[0]?.[0];
    expect(given).toMatchObject({ renderer: "renderer", missing: guard.missing });
    expect(given?.lampSources).toBe(host.lampSources);
    void given?.load("stars/stars.bin");
    expect(host.load).toHaveBeenCalledExactlyOnceWith("stars/stars.bin", expect.any(AbortSignal));
    expect(host.cover).toHaveBeenCalledWith(dome, expect.anything());
  });

  it("goes on without its lamps after an error in them", async () => {
    const { host, time, guard, lamps } = night();
    await time.set("night");
    const shown = host.cover.mock.calls[0]?.[1] as typeof lamps;
    guard.breakNext("lamps of the night");
    shown.light();
    expect(lamps.off).toHaveBeenCalledOnce();
    shown.light();
    expect(lamps.light).not.toHaveBeenCalled();
  });
});

describe("REQ-022 the red flash of a speed camera", () => {
  function page() {
    const element = { id: "", style: { opacity: "" } };
    const append = vi.fn();
    return { element, append, page: { createElement: () => element, body: { append } } };
  }

  it("is as strong as the stronger of the camera in the street and the police", () => {
    const { element, append, page: document } = page();
    const flash = openFlash(document as unknown as Document, { flashOpacity: (now) => now / 10 });
    expect(append.mock.calls).toEqual([[element]]);
    flash(5, 0.2);
    expect(element.style.opacity).toBe("0.5");
    flash(1, 0.2);
    expect(element.style.opacity).toBe("0.2");
  });

  it("is not in the page without the street life", () => {
    const { append, page: document } = page();
    openFlash(document as unknown as Document, undefined)(5, 1);
    expect(append).not.toHaveBeenCalled();
  });
});
