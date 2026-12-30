// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the list of the views: who is in it, which part of the canvas each has, and its lens.
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createViews, fovIn } from "../../../src/views/list";
import { WHOLE } from "../../../src/views/view";
import { fakePlayer } from "../game/players";

const page = {} as HTMLElement;
const [red, blue] = [fakePlayer(0), fakePlayer(1)];

function setUp() {
  const camera = new PerspectiveCamera(60, 1, 0.2, 1400);
  camera.layers.enable(1);
  const changed = vi.fn();
  const views = createViews(camera, changed);
  views.fit(16 / 9);
  return { camera, changed, views };
}
/** Half of what a camera sees 1 m ahead of it (m): to the side and up. */
const reach = ({ fov, aspect }: PerspectiveCamera) => {
  const up = Math.tan((fov * Math.PI) / 360);
  return [aspect * up, up];
};

describe("REQ-104 one view", () => {
  it("has the whole canvas and the camera of the game, with its numbers to the last bit", () => {
    const { camera, views } = setUp();
    expect([views.all, views.cameras, views.others]).toEqual([[], [camera], []]);
    expect(views.follows(camera)(red)).toBe(false);
    const view = views.join({ player: red, page });
    expect(views.all).toEqual([view]);
    expect([view.player, view.camera, view.page]).toEqual([red, camera, page]);
    expect(view.rectangle).toBe(WHOLE);
    expect([camera.fov, camera.aspect]).toEqual([60, 16 / 9]);
    view.setFov(71.3);
    expect(camera.fov).toBe(71.3);
    expect(camera.projectionMatrix.elements[5]).toBeCloseTo(1 / Math.tan((71.3 * Math.PI) / 360));
  });

  it("can be told its lens before anybody has joined", () => {
    const { camera, views } = setUp();
    views.first.setFov(50);
    views.join({ player: red, page });
    expect(camera.fov).toBe(50);
  });

  it("works out its projection only when the lens changes", () => {
    const { camera, views } = setUp();
    const update = vi.spyOn(camera, "updateProjectionMatrix");
    views.first.setFov(60);
    expect(update).not.toHaveBeenCalled();
    views.first.setFov(61);
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe("REQ-104 two views", () => {
  it("lie one above the other, and each is as wide as before but half as high", () => {
    const { camera, changed, views } = setUp();
    const top = views.join({ player: red, page });
    const [wide = 0, high = 0] = reach(camera);
    const bottom = views.join({ player: blue, page });
    expect(views.all).toEqual([top, bottom]);
    expect(top.rectangle).toEqual({ left: 0, top: 0, width: 1, height: 0.5 });
    expect(bottom.rectangle).toEqual({ left: 0, top: 0.5, width: 1, height: 0.5 });
    expect(changed.mock.calls).toEqual([[1], [2]]);
    for (const view of views.all) {
      expect(view.camera.aspect).toBe(32 / 9);
      expect(reach(view.camera)[0]).toBeCloseTo(wide, 12);
      expect(reach(view.camera)[1]).toBeCloseTo(high / 2, 12);
    }
  });

  it("have a camera each, that sees the same layers as far", () => {
    const { camera, views } = setUp();
    camera.far = 900;
    views.join({ player: red, page });
    const { camera: second } = views.join({ player: blue, page });
    expect(second).not.toBe(camera);
    expect([second.near, second.far, second.layers.mask]).toEqual([0.2, 900, camera.layers.mask]);
    expect(views.cameras).toEqual([camera, second]);
    expect(views.others).toEqual([second]);
    expect([red, blue].filter(views.follows(camera))).toEqual([red]);
    expect([red, blue].filter(views.follows(second))).toEqual([blue]);
  });

  it("have a lens each, which follows the canvas", () => {
    const { views } = setUp();
    const [top, bottom] = [red, blue].map((player) => views.join({ player, page }));
    if (!top || !bottom) throw new Error("no views");
    const before = top.camera.fov;
    bottom.setFov(80);
    expect(top.camera.fov).toBe(before);
    expect(bottom.camera.fov).toBeCloseTo(fovIn(80, bottom.rectangle), 12);
    views.fit(1);
    expect([top.camera.aspect, bottom.camera.aspect]).toEqual([2, 2]);
    expect(top.camera.projectionMatrix.elements[0]).toBeCloseTo(
      top.camera.projectionMatrix.elements[5] / 2,
    );
  });

  it("give the canvas back when the second one leaves; the first one stays", () => {
    const { camera, changed, views } = setUp();
    const top = views.join({ player: red, page });
    const bottom = views.join({ player: blue, page });
    changed.mockClear();
    views.leave(top);
    expect(views.all).toEqual([top, bottom]);
    expect(changed).not.toHaveBeenCalled();
    views.leave(bottom);
    expect(changed.mock.calls).toEqual([[1]]);
    expect([views.all, views.cameras, views.others]).toEqual([[top], [camera], []]);
    expect(top.rectangle).toBe(WHOLE);
    expect([camera.fov, camera.aspect]).toEqual([60, 16 / 9]);
    // Whoever is no longer there leaves nothing behind.
    views.leave(bottom);
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe("REQ-104 the shake of a view", () => {
  it("moves its camera for one picture, and no other camera", () => {
    const { views } = setUp();
    const [top, bottom] = [red, blue].map((player) => views.join({ player, page }));
    if (!top || !bottom) throw new Error("no views");
    for (const { camera } of views.all) camera.position.set(10, 2, 5);
    top.shake({ x: 1, y: 0.5, z: -1 });
    bottom.shake(undefined);
    expect(top.camera.position).toEqual(new Vector3(11, 2.5, 4));
    expect(bottom.camera.position).toEqual(new Vector3(10, 2, 5));
    for (const view of views.all) view.steady();
    for (const { camera } of views.all) expect(camera.position).toEqual(new Vector3(10, 2, 5));
    // Once only.
    top.steady();
    expect(top.camera.position).toEqual(new Vector3(10, 2, 5));
  });
});
