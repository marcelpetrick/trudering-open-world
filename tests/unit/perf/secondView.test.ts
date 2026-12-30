// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the second view of the scene tests.
import { PerspectiveCamera, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { createSecondView } from "../../../src/perf/secondView";
import { createViews } from "../../../src/views/list";
import { fakePlayer } from "../game/players";

it("opens below the first one for the same player, moves with its look, and goes", () => {
  const changed = vi.fn();
  const views = createViews(new PerspectiveCamera(60, 1, 1, 100), changed);
  const page = {} as HTMLElement;
  const first = views.join({ player: fakePlayer(0), page });
  changed.mockClear();
  const second = createSecondView(views);
  second();
  expect(changed).not.toHaveBeenCalled();
  second({ eye: { x: 1, y: 2, z: 3 }, target: { x: 11, y: 2, z: 3 } });
  const [, view] = views.all;
  expect(views.all).toHaveLength(2);
  expect([view?.player, view?.page, view?.rectangle.top]).toEqual([first.player, page, 0.5]);
  expect(view?.camera.position.toArray()).toEqual([1, 2, 3]);
  const ahead = view?.camera.getWorldDirection(new Vector3());
  expect(ahead?.x).toBeCloseTo(1, 9);
  second({ eye: { x: 4, y: 5, z: 6 }, target: { x: 0, y: 0, z: 0 } });
  expect(views.all).toEqual([first, view]);
  expect(view?.camera.position.toArray()).toEqual([4, 5, 6]);
  second();
  expect(views.all).toEqual([first]);
  expect(changed.mock.calls).toEqual([[2], [1]]);
});
