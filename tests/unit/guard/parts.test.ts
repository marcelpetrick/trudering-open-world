// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: an error in one part of the game stays in that part.
import { describe, expect, it, vi } from "vitest";
import { createParts, messageOf, RESTARTS } from "../../../src/guard/parts";

const boom = () => {
  throw new Error("boom");
};

describe("REQ-080 parts", () => {
  it("gives the result of a part that works and logs nothing", () => {
    const log = vi.fn();
    const parts = createParts(log);
    const part = parts.part("crows", { off: boom });
    expect(part.run(() => 7, 0)).toBe(7);
    expect(part.on).toBe(true);
    expect(parts.caught).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });

  it("switches a part without a restart off, logs once and never runs it again", () => {
    const log = vi.fn();
    const parts = createParts(log);
    const off = vi.fn();
    const part = parts.part("maps", { off });
    expect(part.run(boom as () => number, 3)).toBe(3);
    const work = vi.fn(() => 9);
    expect(part.run(work, 4)).toBe(4);
    expect(work).not.toHaveBeenCalled();
    expect(off).toHaveBeenCalledTimes(1);
    expect(part.on).toBe(false);
    expect(parts.caught).toEqual([{ part: "maps", message: "boom", count: 1 }]);
    expect(log.mock.calls).toEqual([
      ['An error in the part "maps"; the game goes on.', new Error("boom")],
    ]);
  });

  it(`starts a part again ${RESTARTS} times, counts each error and logs the first`, () => {
    const log = vi.fn();
    const parts = createParts(log);
    const steps: string[] = [];
    const part = parts.part("police", {
      off: () => steps.push("off"),
      restart: () => steps.push("restart"),
    });
    const seen = Array.from({ length: RESTARTS + 2 }, () => {
      part.run(boom, undefined);
      return part.on;
    });
    expect(seen).toEqual([true, true, false, false]);
    expect(steps).toEqual(["off", "restart", "off", "restart", "off"]);
    expect(parts.caught[0]?.count).toBe(RESTARTS + 1);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("stays off when switching it off or starting it again fails", () => {
    const parts = createParts(() => undefined);
    const restart = vi.fn();
    const stuck = parts.part("stuck", { off: boom });
    stuck.run(boom, undefined);
    expect(stuck.on).toBe(false);
    const broken = parts.part("broken", {
      off: () => undefined,
      restart: restart.mockImplementation(boom),
    });
    broken.run(boom, undefined);
    expect(broken.on).toBe(false);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(parts.caught.map(({ part, count }) => [part, count])).toEqual([
      ["stuck", 2],
      ["broken", 2],
    ]);
  });

  it("wraps an object: values and getters stay, a failed method gives its answer", () => {
    const parts = createParts(() => undefined);
    let cars = 2;
    let made = 0;
    const make = () => ({
      name: "people",
      get cars() {
        return cars;
      },
      boxes: (count: number) => (count > 2 ? boom() : [count]),
      alarm: (loud: boolean) => {
        if (loud) boom();
        cars++;
      },
    });
    let people: ReturnType<typeof make>;
    const part = parts.part("people", {
      off: () => undefined,
      restart: () => {
        made++;
        people = part.wrap(make(), { boxes: () => [] });
      },
    });
    const first = (people = part.wrap(make(), { boxes: () => [] }));
    expect(first.name).toBe("people");
    expect(first.boxes(1)).toEqual([1]);
    first.alarm(false);
    expect(first.cars).toBe(3);
    expect(first.boxes(3)).toEqual([]);
    // The failed object is dead, the new one works.
    expect(first.boxes(1)).toEqual([]);
    first.alarm(false);
    expect(cars).toBe(3);
    expect(people.boxes(1)).toEqual([1]);
    people.alarm(true);
    expect(made).toBe(2);
    expect(parts.caught).toEqual([{ part: "people", message: "boom", count: 2 }]);
  });

  it("does not end the new object by an error that an old one was still busy with", () => {
    const parts = createParts(() => undefined);
    const restart = vi.fn();
    const part = parts.part("people", { off: () => undefined, restart });
    const old = part.wrap(
      {
        outer: (): number => {
          part.fail(new Error("inner"));
          return boom();
        },
      },
      { outer: () => -1 },
    );
    expect(old.outer()).toBe(-1);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(part.on).toBe(true);
    expect(parts.caught).toEqual([{ part: "people", message: "inner", count: 2 }]);
  });

  it("does not end the new life by an error of the old work", () => {
    const parts = createParts(() => undefined);
    const part = parts.part("police", { off: () => undefined, restart: () => undefined });
    const seen = part.run(() => {
      part.fail(new Error("inner"));
      return boom();
    }, "instead");
    expect([seen, part.on]).toEqual(["instead", true]);
    expect(parts.caught).toEqual([{ part: "police", message: "inner", count: 2 }]);
  });

  it("breaks the next work of one part for a test", () => {
    const parts = createParts(() => undefined);
    const [people, crows] = ["people", "crows"].map((name) =>
      parts.part(name, { off: () => undefined, restart: () => undefined }),
    );
    parts.breakNext("crows");
    expect(people?.run(() => 1, 0)).toBe(1);
    expect(crows?.run(() => 1, 0)).toBe(0);
    expect(crows?.run(() => 1, 0)).toBe(1);
    parts.breakNext("people");
    expect(people?.wrap({ count: () => 1 }, { count: () => 0 }).count()).toBe(0);
    expect(parts.caught.map(({ part, message }) => [part, message])).toEqual([
      ["crows", "broken on purpose"],
      ["people", "broken on purpose"],
    ]);
  });

  it("names an error that is no Error", () => {
    expect(messageOf("text")).toBe("text");
    expect(messageOf(new Error("why"))).toBe("why");
  });
});
