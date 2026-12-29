// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: what the game tells the rule of the picture size, and when a change has to wait.
import { describe, expect, it } from "vitest";
import { openPictureSize, type SizeGame } from "../../../src/look/fitPicture";
import { gameOfOne } from "../game/players";

describe("REQ-073 the size in the game", () => {
  /** A player who drives at 10 m/s on a card that is too slow. */
  function game() {
    const player = { x: 0, z: 0, speed: 10, height: 0, state: "car" };
    const eye = { x: 0, y: 3, z: -6 };
    const quaternion = { x: 0, y: 0, z: 0, w: 1 };
    const car: { flight?: object } = {};
    const session: { wreck: number | undefined } = { wreck: undefined };
    // The edge of the map puts this object in place for the whole game (src/border/toss.ts).
    const toss: { vehicle?: object | undefined; figure?: object | undefined } = {};
    const play = { car, session, toss };
    const choice = { smooth: true };
    const parts = gameOfOne({
      camera: { position: eye, quaternion },
      ...{ play, place: () => player },
    });
    const computer = { quality: "high", smooth: () => choice.smooth };
    const size = openPictureSize({ ...parts, computer } as unknown as SizeGame);
    const clock = { seconds: 100 };
    const picture = (gap = 1 / 60) => {
      clock.seconds += gap;
      player.x += player.speed * gap;
      return size.picture(clock.seconds);
    };
    /** Drives on for so many seconds, with a window of slow pictures every 2 s. */
    function drive(time: number) {
      for (let i = 1; i <= Math.round(time * 60); i++) {
        if (i % 120 === 0) size.window({ busy: 5, card: 30, late: 0, median: 30, pace: 30 }, 0);
        picture();
      }
      return size.state.share;
    }
    return { size, player, quaternion, car, session, play, choice, clock, picture, drive };
  }

  it("gets smaller on the way, and is sharp for a player who stands still", () => {
    const g = game();
    expect(g.size.state).toEqual({ share: 1, changes: [] });
    expect(g.size.small).toBe(false);
    expect(g.drive(13)).toBe(0.85);
    expect(g.size.small).toBe(true);
    expect(g.size.state.changes).toHaveLength(1);
    g.player.speed = 0;
    g.drive(1.1);
    expect(g.size.state.share).toBe(1);
  });

  it("a player who only looks around moves, too", () => {
    const g = game();
    g.drive(13);
    g.player.speed = 0;
    for (let i = 0; i < 180; i++) {
      // Half a degree in each picture.
      g.quaternion.y += 0.0045;
      g.picture();
    }
    expect(g.size.state.share).toBe(0.85);
  });

  it("is sharp in a house", () => {
    const g = game();
    g.drive(13);
    g.player.state = "inside";
    expect(g.picture()).toBe(1);
  });

  it("the option turns it off at once, and on again as if it were new", () => {
    const g = game();
    g.drive(13);
    g.choice.smooth = false;
    expect(g.picture()).toBe(1);
    expect(g.size.state).toEqual({ share: 1, changes: [] });
    expect(g.size.small).toBe(false);
    expect(g.drive(60)).toBe(1);
    g.choice.smooth = true;
    expect(g.drive(13)).toBe(0.85);
  });

  it("begins again when a test puts its own clock in place", () => {
    const g = game();
    g.drive(13);
    g.clock.seconds = 0;
    expect(g.picture()).toBe(1);
    expect(g.drive(13)).toBe(0.85);
  });

  /** A change is due at the next calm picture. */
  function due(before: (g: ReturnType<typeof game>) => void = () => undefined) {
    const g = game();
    g.drive(13);
    before(g);
    g.player.state = "inside";
    return g;
  }

  it.each<[string, (g: ReturnType<typeof game>) => void, (g: ReturnType<typeof game>) => void]>([
    ["the pogo stick", (g) => (g.player.height = 0.11), (g) => (g.player.height = 0.1)],
    ["a jump of the car", (g) => (g.car.flight = {}), (g) => delete g.car.flight],
    [
      "a throw of the vehicle",
      (g) => (g.play.toss.vehicle = {}),
      (g) => (g.play.toss.vehicle = undefined),
    ],
    [
      "a throw of the figure",
      (g) => (g.play.toss.figure = {}),
      (g) => (g.play.toss.figure = undefined),
    ],
  ])("%s holds a change up until its end", (_, jump, land) => {
    const g = due();
    jump(g);
    for (let i = 0; i < 120; i++) expect(g.picture()).toBe(0.85);
    land(g);
    expect(g.picture()).toBe(1);
  });

  it.each<[string, (g: ReturnType<typeof game>) => void]>([
    ["a crash", (g) => (g.player.speed -= 2.7)],
    ["a hit from behind", (g) => (g.player.speed += 2.7)],
    ["an explosion", (g) => (g.session.wreck = 0)],
  ])("%s holds a change up for a second", (_, happen) => {
    const g = due();
    happen(g);
    for (let i = 0; i < 59; i++) expect(g.picture()).toBe(0.85);
    // The second begins with the picture of the crash.
    for (let i = 0; i < 3; i++) g.picture();
    expect(g.size.state.share).toBe(1);
  });

  it("hard braking is no crash, and an old wreck is no new one", () => {
    const g = due((g) => {
      g.session.wreck = 0;
      g.drive(1.5);
    });
    g.player.speed -= 2.6;
    expect(g.picture()).toBe(1);
  });

  it("holds a change up beside a late picture, but not when all are slow", () => {
    const g = due();
    expect(g.picture(2.2 / 60)).toBe(0.85);
    expect(g.picture()).toBe(1);
    const slow = due((g) => {
      for (let i = 0; i < 40; i++) g.picture(0.1);
    });
    expect(slow.picture(0.1)).toBe(1);
  });
});
