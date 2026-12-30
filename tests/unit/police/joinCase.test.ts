// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: one more player joins the police of the city, and leaves them.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import { joinPolice } from "../../../src/police/joinCase";
import type { PoliceGame } from "../../../src/police/scene";
import { flatGame, GROUND } from "../game/flatGame";
import { fakeCanvas } from "../street/fakeCanvas";
import { TestElement } from "../ui/testDom";
import { open, street } from "./street";

function setup({ lanes = true } = {}) {
  const flat = flatGame();
  const own = { patrol: "patrol" };
  const police = { join: vi.fn(() => own), leave: vi.fn() };
  const scene = new Group();
  const notices = new TestElement("div");
  const page = {
    createElement: (tag: string) => (tag === "canvas" ? fakeCanvas() : new TestElement(tag)),
    getElementById: (id: string) => notices.querySelector(`#${id}`),
  };
  Object.defineProperty(notices, "ownerDocument", { value: page });
  const heightAt = vi.fn(() => GROUND);
  const grid = vi.fn(() => open);
  const game = {
    ...{ police, lanes: lanes ? street() : undefined, grid, groundAt: heightAt },
    world: { area: { contains: () => true } },
    join: (group: Group) => {
      scene.add(group);
      return () => scene.remove(group);
    },
  };
  const host = { ...flat, who: { id: 1 } } as unknown as PoliceGame;
  const joined = joinPolice(game as unknown as Game, host, notices as unknown as HTMLElement);
  return { host, joined, police, own, scene, notices, grid, heightAt };
}

describe("REQ-104 the police of one more player", () => {
  it("have cars, officers and a banner of their own, which go with the player", () => {
    const { host, joined, police, own, scene, notices, grid, heightAt } = setup();
    const [[given, parts]] = police.join.mock.calls as unknown as [
      Parameters<Game["police"]["join"]>,
    ];
    expect([joined.own, given]).toEqual([own, host]);
    // The trial chase of the squad has looked at the streets.
    expect([grid.mock.calls.length > 0, heightAt.mock.calls.length > 0]).toEqual([true, true]);
    expect(scene.children).toEqual([parts.stage?.group]);
    // A chase brings a police car to one of the streets.
    const at = { x: -1.5, z: 0, heading: 0, speed: 10 };
    const view = { player: at, boxes: [], people: [], canSee: () => false };
    const came = () => parts.squad?.step("chasing", view).some(Boolean);
    expect(Array.from({ length: 60 }, came)).toContain(true);
    const [banner] = notices.children;
    // The page has no name twice.
    expect(banner?.attributes.get("id")).toBe("police-banner-2");
    parts.banner?.show("caught");
    expect(banner?.textContent).not.toBe("");
    joined.leave();
    expect(police.leave).toHaveBeenCalledExactlyOnceWith(host);
    expect([scene.children, notices.children]).toEqual([[], []]);
    expect(() => {
      joined.leave();
    }).not.toThrow();
  });

  it("without the lanes of the streets there is a case, and nobody who chases (REQ-080)", () => {
    const { host, joined, police, scene, own } = setup({ lanes: false });
    expect(police.join.mock.calls).toEqual([
      [host, { squad: undefined, stage: undefined, banner: undefined }],
    ]);
    expect([joined.own, scene.children]).toEqual([own, []]);
    joined.leave();
    expect(police.leave).toHaveBeenCalledExactlyOnceWith(host);
  });
});
