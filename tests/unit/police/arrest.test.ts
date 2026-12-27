// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: the arrest scene as a pure play: who gets out, where they walk, and that it always ends.
import { describe, expect, it } from "vitest";
import {
  createArrest,
  MOST_OFFICERS,
  OFFICER_RADIUS,
  SCENE,
  type ArrestCue,
  type ArrestSetting,
} from "../../../src/police/arrest";
import {
  DIZZY_LINES,
  EXCUSE_LINES,
  FIGURE_LINES,
  OFFICER_LINES,
  PULL_LINE,
} from "../../../src/police/arrestLines";
import { arrestRoom } from "../../../src/police/arrestPlace";
import { HALF_LENGTH, HALF_WIDTH } from "../../../src/police/space";
import { LONGEST_WAY } from "../../../src/police/footpath";
import { RUN_SPEED, STEP } from "../../../src/game/walker";

const steps = (seconds: number) => Math.round(seconds / STEP);
/** The player beside their red car at x = 0, a police car 6 m behind it. */
function setting(changes: Partial<ArrestSetting> = {}): ArrestSetting {
  return {
    figure: { x: 1.4, z: 0.4, heading: 0 },
    from: { x: 0.4, z: 0.4, height: 0 },
    cars: [{ x: 0, z: -6, heading: 0 }],
    free: (x, z, margin) => {
      const near = OFFICER_RADIUS + margin;
      const inCar = Math.abs(x) < 0.9 + near && Math.abs(z) < 2.05 + near;
      const inPolice = Math.abs(x) < 0.9 + near && Math.abs(z + 6) < 2.05 + near;
      return !inCar && !inPolice;
    },
    ...changes,
  };
}
function play(at = setting(), seed = 1) {
  const arrest = createArrest({ heightAt: () => 2, seed });
  const began = arrest.start(at);
  const cues: (ArrestCue & { second: number })[] = [];
  const acts: string[] = [];
  let count = 0;
  let closest = Infinity;
  const walked: { x: number; z: number }[] = [];
  while (arrest.running && count < steps(30)) {
    for (const cue of arrest.step()) cues.push({ ...cue, second: count * STEP });
    if (acts.at(-1) !== arrest.act) acts.push(String(arrest.act));
    for (const { x, z, shown } of arrest.officers) {
      if (!shown) continue;
      walked.push({ x, z });
      closest = Math.min(closest, Math.hypot(x - at.figure.x, z - at.figure.z));
    }
    count += 1;
  }
  return { arrest, began, cues, acts, seconds: count * STEP, closest, walked };
}
const of = (cues: readonly ArrestCue[], kind: ArrestCue["kind"]) =>
  cues.filter((cue) => cue.kind === kind);

describe("the arrest scene (REQ-061)", () => {
  it("runs in three acts and ends after 8 to 12 s", () => {
    const { began, acts, seconds, arrest } = play();
    expect(began).toBe(true);
    expect(acts).toEqual(["approach", "beat", "back", "undefined"]);
    expect(seconds).toBeGreaterThanOrEqual(8);
    expect(seconds).toBeLessThanOrEqual(12);
    expect(arrest.officers).toEqual([]);
  });

  it("sends two officers of the nearest car, who walk round the vehicles and come close", () => {
    const at = setting();
    const { walked, closest } = play(at);
    // On the way through the door they are in their own car, never in the player's.
    const inDoor = ({ x, z }: { x: number; z: number }) =>
      Math.abs(x) < 1.31 && Math.abs(z + 5.65) < 0.2;
    expect(walked.filter((spot) => !inDoor(spot)).every(({ x, z }) => at.free(x, z, 0))).toBe(true);
    expect(walked.filter(inDoor).length).toBeLessThan(walked.length / 2);
    expect(closest).toBeGreaterThan(0.6);
    expect(closest).toBeLessThan(1.1);
    const arrest = createArrest({ heightAt: () => 0, seed: 1 });
    arrest.start(at);
    expect(arrest.officers).toHaveLength(2);
  });

  it("lets a second car that is near add two officers, one farther away one, and a far one none", () => {
    const count = (z: number) => {
      const arrest = createArrest({ heightAt: () => 0, seed: 1 });
      arrest.start(
        setting({
          cars: [
            { x: 0, z: -6, heading: 0 },
            { x: 0, z, heading: 0 },
          ],
        }),
      );
      return arrest.officers.length;
    };
    expect([count(8), count(14), count(40)]).toEqual([4, 3, 2]);
  });

  it("makes a thump and dust with each hit, shouts in both directions and one whistle at the end", () => {
    const { cues } = play();
    expect(of(cues, "thump").length).toBeGreaterThanOrEqual(6);
    expect(of(cues, "dust").length).toBeGreaterThan(6);
    expect(of(cues, "whistle")).toHaveLength(1);
    const lines = of(cues, "shout").map((cue) => (cue as { line: string }).line);
    expect(lines.some((line) => (OFFICER_LINES as readonly string[]).includes(line))).toBe(true);
    expect(lines.some((line) => (FIGURE_LINES as readonly string[]).includes(line))).toBe(true);
  });

  it("lets the figure stagger, sit down, shake its head and stand up again at its place", () => {
    const at = setting();
    const arrest = createArrest({ heightAt: () => 2, seed: 1 });
    arrest.start(at);
    let lowest = Infinity;
    let shake = 0;
    let last = arrest.figure(0);
    while (arrest.running) {
      last = arrest.figure(0);
      if (last?.shown) lowest = Math.min(lowest, last.pose.pelvis.y);
      if (last && last.pose.pelvis.y < 0.3) shake = Math.max(shake, Math.abs(last.pose.head.yaw));
      arrest.step();
    }
    expect(lowest).toBeLessThan(0.2);
    expect(shake).toBeGreaterThan(0.3);
    expect(last?.pose.pelvis.y).toBeGreaterThan(0.85);
    expect(Math.hypot((last?.x ?? 0) - at.figure.x, (last?.z ?? 0) - at.figure.z)).toBeLessThan(
      0.05,
    );
    expect(arrest.figure(0)).toBeUndefined();
  });

  it("jumps down from a high vehicle", () => {
    const arrest = createArrest({ heightAt: () => 2, seed: 1 });
    arrest.start(setting({ from: { x: 0, z: 0, height: 2.2 } }));
    const heights: number[] = [];
    for (let i = 0; i < steps(1.5); i++) {
      arrest.step();
      const figure = arrest.figure(0);
      if (figure?.shown) heights.push(figure.y - 2);
    }
    expect(Math.max(...heights)).toBeGreaterThan(2);
    expect(heights.at(-1)).toBe(0);
  });

  it("runs shorter with the one officer who gets through, and not at all without one", () => {
    // Things right of the police car and at its rear left door: only one door opens.
    const base = setting();
    const one = setting({
      free: (x, z, margin) =>
        base.free(x, z, margin) && !(x < -0.9 && z < -3) && !(x > 0.9 && z < -6),
    });
    const arrest = createArrest({ heightAt: () => 0, seed: 1 });
    expect(arrest.start(one)).toBe(true);
    expect(arrest.officers).toHaveLength(1);
    const none = createArrest({ heightAt: () => 0, seed: 1 });
    expect(none.start(setting({ free: () => false }))).toBe(false);
    expect(none.running).toBe(false);
    expect(none.step()).toEqual([]);
  });

  it("ends in time also when an officer has a long way, at every seed", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { seconds } = play(setting({ cars: [{ x: 0, z: -15, heading: 0 }] }), seed);
      expect(seconds).toBeLessThanOrEqual(12);
    }
    // A car rolls in front of the officers after the start: they stand, and the scene ends in time.
    let shut = false;
    const at = setting();
    const arrest = createArrest({ heightAt: () => 0, seed: 1 });
    arrest.start({ ...at, free: (x, z, margin) => !shut && at.free(x, z, margin) });
    shut = true;
    let count = 0;
    while (arrest.running) {
      expect(arrest.step().filter(({ kind }) => kind === "thump")).toEqual([]);
      count += 1;
    }
    expect(count * STEP).toBeLessThanOrEqual(SCENE.longest + STEP);
    expect(count * STEP).toBeGreaterThan(SCENE.longest - 3);
  });

  it("keeps the side towards the viewer free, unless there is no other place", () => {
    const viewer = { x: 7, z: 0.4 };
    const turns = (at: ArrestSetting) => {
      const arrest = createArrest({ heightAt: () => 0, seed: 1 });
      arrest.start(at);
      while (arrest.act !== "beat") arrest.step();
      return arrest.officers.map(({ x, z }) => Math.atan2(x - at.figure.x, z - at.figure.z));
    };
    const open = turns(setting({ viewer }));
    expect(open).toHaveLength(2);
    for (const turn of open) expect(Math.cos(turn - Math.PI / 2)).toBeLessThan(0.75);
    // A wall leaves only the side of the viewer.
    const base = setting();
    const shut = turns(
      setting({ viewer, free: (x, z, m) => base.free(x, z, m) && !(z > -0.1 && x < 1.9) }),
    );
    expect(shut.some((turn) => Math.cos(turn - Math.PI / 2) > 0.75)).toBe(true);
  });

  it("leaves every officer the time to run up, and to walk back and get in", () => {
    expect(SCENE.approachMost + SCENE.beat + SCENE.backMost).toBeLessThanOrEqual(
      SCENE.longest + STEP,
    );
    const run = LONGEST_WAY / RUN_SPEED;
    expect(SCENE.doorTime + 3 * SCENE.apart + run).toBeLessThan(SCENE.approachMost);
    expect(3 * SCENE.apart + 0.3 + run + SCENE.doorTime).toBeLessThanOrEqual(SCENE.backMost);
  });

  it("sends two officers in the open, whatever the heading of the police car is", () => {
    for (let i = 0; i < 40; i++) {
      const heading = (i * 2 * Math.PI) / 40;
      const car = { x: 3.1, z: -5.3, heading };
      const room = arrestRoom(
        () => true,
        () => [{ ...car, halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH }],
      );
      room.refresh();
      const arrest = createArrest({ heightAt: () => 0, seed: 1 });
      arrest.start({ figure: { x: 0, z: 0, heading: 0 }, cars: [car], free: room.free });
      expect({ i, officers: arrest.officers.length }).toEqual({ i, officers: 2 });
    }
  });

  it("sends nobody through the camera", () => {
    // It stands on the straight way of the officers on this side.
    const viewer = { x: 1.6, z: -2.6 };
    const { walked, arrest } = play(setting({ viewer }));
    expect(arrest.officers).toEqual([]);
    const near = Math.min(...walked.map(({ x, z }) => Math.hypot(x - viewer.x, z - viewer.z)));
    expect(near).toBeGreaterThan(0.75);
    expect(walked.length).toBeGreaterThan(100);
  });

  it("sends more than two officers only to places that do not hide the figure", () => {
    const viewer = { x: 7, z: 0.4 };
    const second = { x: 5, z: -7, heading: 0 };
    const arrest = createArrest({ heightAt: () => 0, seed: 1 });
    const { cars, figure } = setting();
    arrest.start(setting({ cars: [...cars, second] }));
    expect(arrest.officers).toHaveLength(4);
    arrest.start(setting({ cars: [...cars, second], viewer }));
    while (arrest.act !== "beat") arrest.step();
    expect(arrest.officers.length).toBeGreaterThanOrEqual(2);
    for (const { x, z } of arrest.officers) {
      const turn = Math.atan2(x - figure.x, z - figure.z);
      expect(Math.cos(turn - Math.PI / 2)).toBeLessThan(0.76);
    }
  });

  it("draws the officers between their last two steps, and counts the seconds", () => {
    const arrest = createArrest({ heightAt: () => 0, seed: 1 });
    arrest.start(setting());
    for (let i = 0; i < steps(1.5); i++) arrest.step();
    expect(arrest.seconds).toBeCloseTo(1.5, 9);
    const [before] = arrest.drawOfficers(0);
    const [half] = arrest.drawOfficers(0.5);
    const [now] = arrest.officers;
    if (!before || !half || !now) throw new Error("no officer");
    expect(Math.hypot(now.x - before.x, now.z - before.z)).toBeGreaterThan(0.02);
    expect(half.x).toBeCloseTo((before.x + now.x) / 2, 9);
    expect(half.z).toBeCloseTo((before.z + now.z) / 2, 9);
  });

  it("says no line twice in a scene", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const lines = of(play(setting(), seed).cues, "shout").map(
        (cue) => (cue as { line: string }).line,
      );
      expect(lines.length).toBeGreaterThanOrEqual(6);
      expect(new Set(lines).size).toBe(lines.length);
    }
  });

  it("lets the figure make an excuse, three remarks and a last one, and none again too soon", () => {
    const arrest = createArrest({ heightAt: () => 0, seed: 3 });
    const said: string[] = [];
    const scene = () => {
      arrest.start(setting());
      const lines: string[] = [];
      while (arrest.running)
        for (const cue of arrest.step()) if (cue.kind === "shout") lines.push(cue.line);
      const from = (list: readonly string[]) => lines.filter((line) => list.includes(line));
      expect(from(EXCUSE_LINES)).toHaveLength(1);
      expect(from(FIGURE_LINES)).toHaveLength(3);
      expect(from(DIZZY_LINES)).toHaveLength(1);
      said.push(...from(FIGURE_LINES));
    };
    // Six scenes use all 18 remarks once; then the list starts again.
    for (let i = 0; i < FIGURE_LINES.length / 3; i++) scene();
    expect(new Set(said).size).toBe(FIGURE_LINES.length);
    for (let i = 0; i < 20; i++) scene();
  });

  it.each([
    ["officers", OFFICER_LINES],
    ["excuses", EXCUSE_LINES],
    ["remarks", FIGURE_LINES],
    ["last lines", DIZZY_LINES],
  ])("says all %s before one comes again, and none in two scenes in a row", (_, list) => {
    for (let seed = 1; seed <= 3; seed++) {
      const arrest = createArrest({ heightAt: () => 0, seed });
      const said: string[] = [];
      while (said.length < 2 * list.length) {
        arrest.start(setting());
        while (arrest.running)
          for (const cue of arrest.step())
            if (cue.kind === "shout" && (list as readonly string[]).includes(cue.line))
              said.push(cue.line);
      }
      expect(new Set(said.slice(0, list.length)).size).toBe(list.length);
      expect(new Set(said.slice(list.length, 2 * list.length)).size).toBe(list.length);
      said.forEach((line, i) => expect(said.slice(Math.max(0, i - 3), i)).not.toContain(line));
    }
  });

  describe("with an officer who is outside already (REQ-095)", () => {
    /** Beside a tank at the origin; the player lands 0.85 m from them. */
    const at = { x: 2.3, z: 0.6, heading: -Math.PI / 2 };
    const figure = { x: 2.9, z: 1.2, heading: Math.PI / 2 };
    const pulled = (changes: Partial<ArrestSetting> = {}): ArrestSetting => ({
      ...{ figure, from: { x: 0.35, z: 0, height: 2.3 }, cars: [{ x: 9, z: 0, heading: 0 }] },
      free: (x, z, margin) =>
        !(Math.abs(x) < 1.85 + 0.3 + margin && Math.abs(z) < 3.85 + 0.3 + margin) &&
        !(Math.abs(x - 9) < 0.9 + 0.3 + margin && Math.abs(z) < 2.05 + 0.3 + margin),
      outside: { at, car: 0, pulls: true },
      ...changes,
    });
    const started = (changes: Partial<ArrestSetting> = {}) => {
      const arrest = createArrest({ heightAt: () => 2, seed: 1 });
      expect(arrest.start(pulled(changes))).toBe(true);
      return arrest;
    };
    const run = (arrest: ReturnType<typeof started>, seconds: number) => {
      for (let i = 0; i < steps(seconds); i++) arrest.step();
    };

    it("they are the first officer from the first step on, and their car sends one more", () => {
      const arrest = started();
      const [first, second, ...more] = arrest.officers;
      expect(first).toMatchObject({ x: at.x, z: at.z, shown: true });
      expect([second?.shown, more]).toEqual([false, []]);
      const single = createArrest({ heightAt: () => 2, seed: 1 });
      single.start(pulled({ outside: undefined }));
      expect(single.officers).toHaveLength(2);
    });

    it("the figure waits for the pull, then jumps from the top and lands beside them", () => {
      const arrest = started();
      run(arrest, SCENE.pull - STEP);
      expect([arrest.out, arrest.figure(1)?.shown]).toEqual([false, false]);
      const [officer] = arrest.officers;
      // Both arms are up, they lean back, and they look at the tank.
      expect(Math.min(...(officer?.pose.arms ?? []).map(({ pitch }) => pitch))).toBeGreaterThan(2);
      expect(officer?.pose.spine.pitch).toBeCloseTo(-0.25, 2);
      expect(Math.sin(officer?.heading ?? 0)).toBeLessThan(-0.7);
      run(arrest, 0.1);
      expect([arrest.out, arrest.figure(1)?.shown]).toEqual([true, true]);
      expect(arrest.figure(1)?.y).toBeGreaterThan(4);
      run(arrest, 0.35);
      // On the way down the arms point ahead, to the officer who holds them.
      for (const { pitch } of arrest.figure(1)?.pose.arms ?? []) expect(pitch).toBeGreaterThan(1);
      run(arrest, 0.5);
      expect(arrest.figure(1)).toMatchObject({ x: figure.x, y: 2, z: figure.z });
      expect(
        Math.max(...(arrest.officers[0]?.pose.arms ?? []).map(({ pitch }) => pitch)),
      ).toBeLessThan(1.7);
    });

    it("without a scene of a pull the figure leaves at once, as from a car", () => {
      const arrest = started({ outside: { at, car: 0, pulls: false } });
      run(arrest, SCENE.figureOut + 0.1);
      expect([arrest.out, arrest.figure(1)?.shown]).toEqual([true, true]);
      expect(arrest.officers[0]?.pose.arms[0].pitch).toBeLessThan(1);
    });

    it("they beat, go back to their car and get in, and the scene ends in time", () => {
      const at0 = pulled();
      const { acts, seconds, walked, cues } = play(at0);
      expect(acts).toEqual(["approach", "beat", "back", "undefined"]);
      expect(seconds).toBeLessThanOrEqual(12);
      expect(of(cues, "thump").length).toBeGreaterThan(5);
      expect(of(cues, "shout")[0]).toMatchObject({ line: PULL_LINE });
      // The last place that anybody sees is a seat of their car.
      const last = walked.at(-1);
      expect(Math.abs((last?.x ?? 0) - 9)).toBeLessThan(1.3);
      const inDoor = ({ x, z }: { x: number; z: number }) =>
        Math.abs(x - 9) < 1.4 && Math.abs(z) < 1;
      expect(walked.filter((spot) => !inDoor(spot)).every(({ x, z }) => at0.free(x, z, 0))).toBe(
        true,
      );
    });

    it("they walk up to a figure that lands elsewhere", () => {
      const far = { x: 3, z: -4.5, heading: 0 };
      const arrest = started({ figure: far, outside: { at, car: 0, pulls: false } });
      while (arrest.act !== "beat") arrest.step();
      const [first] = arrest.officers;
      expect(Math.hypot((first?.x ?? 0) - far.x, (first?.z ?? 0) - far.z)).toBeCloseTo(0.85, 1);
    });

    it("they get into another car when theirs has gone, and stay where nobody gets to a car", () => {
      const other = started({ outside: { at, car: -1, pulls: true } });
      while (other.running) {
        other.step();
        if (other.officers[0]?.shown) expect(other.officers[0].z).toBeGreaterThan(-2);
      }
      const none = pulled({ cars: [], outside: { at, car: -1, pulls: true } });
      const { acts, seconds, walked } = play(none);
      expect(acts.at(-2)).toBe("back");
      expect(seconds).toBeLessThanOrEqual(12);
      for (const spot of walked)
        expect(Math.hypot(spot.x - at.x, spot.z - at.z)).toBeLessThan(0.01);
    });

    it("never sends more than four, whatever car they came from", () => {
      const cars = [
        { x: 9, z: 0, heading: 0 },
        { x: 9, z: 6, heading: 0 },
        { x: 9, z: -6, heading: 0 },
      ];
      const free = (x: number, z: number, margin: number) =>
        !(Math.abs(x) < 1.85 + 0.3 + margin && Math.abs(z) < 3.85 + 0.3 + margin) &&
        cars.every((car) => Math.abs(x - 9) > 1.2 + margin || Math.abs(z - car.z) > 2.35 + margin);
      for (const car of [0, 1, 2]) {
        const { officers } = started({ cars, free, outside: { at, car, pulls: true } });
        expect(officers.length).toBeLessThanOrEqual(MOST_OFFICERS);
        expect(officers.length).toBeGreaterThanOrEqual(3);
      }
    });
  });

  it("stops at once when it is broken off, and can start again", () => {
    const arrest = createArrest({ heightAt: () => 0, seed: 1 });
    arrest.start(setting());
    for (let i = 0; i < 100; i++) arrest.step();
    arrest.stop();
    expect([arrest.running, arrest.act, arrest.officers]).toEqual([false, undefined, []]);
    expect(arrest.start(setting())).toBe(true);
    expect(arrest.act).toBe("approach");
  });
});
