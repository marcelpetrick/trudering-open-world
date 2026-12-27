// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: what the HUD line and a screen reader say about an errand.
import { describe, expect, it } from "vitest";
import type { MissionNews, MissionResult, MissionView } from "../../../src/missions/director";
import {
  announcement,
  clock,
  distance,
  errandButton,
  hintText,
  missionText,
} from "../../../src/ui/missionText";
import { breadErrand, place } from "../missions/fixtures";

const errand = breadErrand();
const [shop, home] = errand.checkpoints as [
  (typeof errand.checkpoints)[number],
  (typeof errand.checkpoints)[number],
];
const IDLE: MissionView = {
  phase: "idle",
  errand: undefined,
  from: undefined,
  target: undefined,
  goal: undefined,
  reached: 0,
  seconds: 0,
  metres: undefined,
  route: undefined,
  confirming: false,
  result: undefined,
  ended: undefined,
  workshop: undefined,
  news: undefined,
};
const running: MissionView = { ...IDLE, phase: "running", errand, target: shop, seconds: 83.98 };
const offered: MissionView = { ...IDLE, phase: "offered", errand, from: "home" };
const workshop = place("car_repair", 5, 5, { name: "B&G <Fahrzeugtechnik>" });

describe("numbers", () => {
  it("shows whole seconds as minutes and seconds, rounded down", () => {
    expect([0, 9.99, 60, 83.98, 3725].map(clock)).toEqual([
      "0:00",
      "0:09",
      "1:00",
      "1:23",
      "62:05",
    ]);
  });

  it("shows metres below 1 km, else kilometres with one digit", () => {
    expect([0, 41.6, 999.4, 999.5, 1249, 2451].map(distance)).toEqual([
      "0 m",
      "42 m",
      "999 m",
      "1.0 km",
      "1.2 km",
      "2.5 km",
    ]);
  });
});

describe("E at a house door (REQ-065, A-64)", () => {
  it("is not offered for the errand there, and the button of a touch screen still is", () => {
    expect(hintText(offered, false, true)).toBe("");
    expect(hintText({ ...running, confirming: true }, false, true)).toBe("");
    expect(hintText(offered, true, true)).toBe("Tap Errand to accept");
    expect(hintText({ ...IDLE, workshop }, false, true)).toBe("Press C to paint the car");
  });

  it("tells a screen reader to step away first", () => {
    const offer = { kind: "offer", errand } as const;
    expect(announcement(offer, false, true)).toBe(
      "New errand: Buy bread at bakery 300 and bring it home. Step away from the door and press E to accept.",
    );
    expect(announcement({ kind: "confirm" }, false, true)).toBe(
      "Step away from the door and press E again within 3 seconds to stop the errand.",
    );
    expect(announcement(offer, true, true)).toBe(
      "New errand: Buy bread at bakery 300 and bring it home. Tap Errand to accept.",
    );
  });
});

describe("the HUD line", () => {
  it("is empty without an errand and while the result box says it all", () => {
    expect(missionText(IDLE)).toBe("");
    expect(missionText({ ...IDLE, phase: "finished", errand })).toBe("");
  });

  it("says what to do while an errand is offered", () => {
    expect(missionText(offered)).toBe("Buy bread at bakery 300 and bring it home.");
  });

  it("shows the task, the next checkpoint, the clock and the distance", () => {
    expect(missionText(running)).toBe("Bread → Shop · 1:23");
    expect(missionText({ ...running, metres: 741.7 })).toBe("Bread → Shop · 1:23 · 742 m");
    expect(missionText({ ...running, target: home, metres: 1200 })).toBe(
      "Bread → Home · 1:23 · 1.2 km",
    );
  });

  it("names every errand", () => {
    const names = (["groceries", "medicine", "school"] as const).map((id) =>
      missionText({ ...running, errand: { ...errand, id } }),
    );
    expect(names).toEqual([
      "Groceries → Shop · 1:23",
      "Medicine → Shop · 1:23",
      "Lunch box → Shop · 1:23",
    ]);
  });
});

describe("the hint below it", () => {
  it("names the key, or the button on a touch screen", () => {
    expect(hintText(IDLE, false)).toBe("");
    expect(hintText(running, false)).toBe("");
    expect(hintText(offered, false)).toBe("Press E to accept");
    expect(hintText(offered, true)).toBe("Tap Errand to accept");
    expect(hintText({ ...running, confirming: true }, false)).toBe(
      "Press E again to stop the errand",
    );
    expect(hintText({ ...running, confirming: true }, true)).toBe(
      "Tap Stop again to stop the errand",
    );
  });

  it("offers the paint shop at a workshop; an errand to accept or to stop comes first", () => {
    expect(hintText({ ...IDLE, workshop }, false)).toBe("Press C to paint the car");
    expect(hintText({ ...running, workshop }, true)).toBe("Tap Paint to paint the car");
    expect(hintText({ ...offered, workshop }, false)).toBe("Press E to accept");
    expect(hintText({ ...running, confirming: true, workshop }, false)).toBe(
      "Press E again to stop the errand",
    );
  });
});

describe("the touch button", () => {
  it("accepts an offer, stops a running errand, and hides in between", () => {
    expect(errandButton(offered)).toBe("accept");
    expect(errandButton(running)).toBe("stop");
    expect(errandButton(IDLE)).toBeUndefined();
    expect(errandButton({ ...IDLE, phase: "finished", errand })).toBeUndefined();
  });
});

describe("the announcement for a screen reader", () => {
  const result: MissionResult = {
    errand,
    points: 921,
    seconds: 148.5,
    targetSeconds: 198,
    rank: 1,
  };
  const cases: [MissionNews, string, string][] = [
    [
      { kind: "offer", errand },
      "New errand: Buy bread at bakery 300 and bring it home. Press E to accept.",
      "New errand: Buy bread at bakery 300 and bring it home. Tap Errand to accept.",
    ],
    [
      { kind: "start", target: shop },
      "The errand has started. Next: Shop.",
      "The errand has started. Next: Shop.",
    ],
    [
      { kind: "checkpoint", name: "Shop", next: home },
      "Shop reached. Next: Home.",
      "Shop reached. Next: Home.",
    ],
    [
      { kind: "confirm" },
      "Press E again within 3 seconds to stop the errand.",
      "Tap Stop again within 3 seconds to stop the errand.",
    ],
    [{ kind: "aborted" }, "The errand has stopped.", "The errand has stopped."],
    [
      { kind: "finished", result },
      "Errand done in 2:28: 921 points.",
      "Errand done in 2:28: 921 points.",
    ],
    [
      { kind: "workshop", place: workshop },
      "B&G <Fahrzeugtechnik> can paint your car. Press C to choose a colour.",
      "B&G <Fahrzeugtechnik> can paint your car. Tap Paint to choose a colour.",
    ],
  ];

  it.each(cases)("%o", (news, keys, touch) => {
    expect(announcement(news, false)).toBe(keys);
    expect(announcement(news, true)).toBe(touch);
  });

  it("counts a single point as one", () => {
    const news = { kind: "finished", result: { ...result, points: 1 } } as const;
    expect(announcement(news, false)).toBe("Errand done in 2:28: 1 point.");
  });

  it("is empty before the first event", () => {
    expect(announcement(undefined, false)).toBe("");
  });
});
