// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: a case at the police for each of two players: the real cars of both chases on one street,
// their stars, their arrests, and what neither of them can change for the other one.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { tank } from "../../../src/car/spec";
import type { BodiesNow, BodyKind } from "../../../src/game/bodies";
import { START_MODE } from "../../../src/game/mode";
import { CITY_RACE_RULES } from "../../../src/modes/cityRace/rules";
import { FREE_ROAM } from "../../../src/modes/rules";
import type { CheckNews, ChecksView } from "../../../src/police/checks/checks";
import type { PolicePose } from "../../../src/police/drive";
import { POLICE, steps } from "../../../src/police/rules";
import {
  createPoliceScene,
  type PoliceGame,
  type PoliceParts,
  type TankOfficer,
} from "../../../src/police/scene";
import { bodyOf } from "../../../src/police/slots";
import { createSquad, type Squad } from "../../../src/police/squad";
import { createRng } from "../../../src/rng";
import { asVehicle, fakeVehicle, flatGame, GROUND } from "../game/flatGame";
import { NOTHING } from "../game/nothing";
import { distance, open, street } from "./street";

const DRIVING = { ground: "car", flying: false } as const;
const KMH = 1 / 3.6;

/** Somebody at the keyboard on the southward lane, with police cars of their own. */
function person(id: number, z: number, shared: object) {
  const game = flatGame({}, { mode: DRIVING });
  const { play } = game;
  play.session = { ...play.session, car: { ...play.car, x: -1.5, z } };
  const random = createRng(id + 2);
  const squad = createSquad({
    ...{ graph: street(), grid: () => open, heightAt: () => GROUND, contains: () => true },
    pick: (count) => random.int(count),
  });
  const stage = { group: new Group(), update: vi.fn(), officers: [] };
  const banner = { show: vi.fn() };
  const calls = { watch: vi.fn(), dismount: vi.fn(), knock: vi.fn(), level: () => 1 };
  const who = { id, play, notes: { show: vi.fn() } };
  const host = { ...game, ...shared, ...calls, who } as unknown as PoliceGame;
  return {
    ...{ ...game, ...calls, id, host, who, stage, banner },
    parts: { squad, stage, banner } as unknown as Pick<PoliceParts, "squad" | "stage" | "banner">,
    /** Goes on by one step at so many km/h. */
    drive(kmh: number) {
      const speed = kmh * KMH;
      const { car } = play;
      play.session = { ...play.session, car: { ...car, z: car.z + speed / 60, speed } };
    },
  };
}
type Person = ReturnType<typeof person>;

interface CityOptions {
  readonly turned?: boolean;
  readonly rules?: typeof CITY_RACE_RULES;
  readonly red?: number;
  readonly blue?: number;
  readonly canSee?: (x: number, z: number) => boolean;
}

/** Red in the north and blue in the south of one long street; `turned` has blue first in the list. */
function city({
  turned = false,
  rules = CITY_RACE_RULES,
  red = -300,
  blue = 250,
  canSee = (): boolean => false,
}: CityOptions = {}) {
  const { guard, parts } = flatGame();
  const options = { policeChases: true, arrestScene: true };
  const audio = { siren: vi.fn(), setMode: vi.fn(), crash: vi.fn(), shout: vi.fn() };
  const wrecks: PolicePose[] = [];
  const now = {
    simulation: { alarm: vi.fn(), wreckRoom: () => true },
    overrun: ([pose]: [PolicePose]) => wrecks.push(pose),
  };
  const npcs = { part: guard.part("people", { off: () => undefined }), now };
  const shared = {
    ...{ guard, audio, rules, gameOptions: { current: options } },
    npcs: { ...npcs, cars: () => [], everybody: () => [] },
    ...{ sight: { canSee }, solids: { prepare: vi.fn(), touch: () => 0 } },
  };
  const all = (): PolicePose[] => police.places.filter((pose) => pose !== undefined);
  // The vehicles of both are solid for everybody, as in the race.
  const bodiesNow: BodiesNow = (options = { without: [] }) => {
    const { without } = options;
    const police = without.includes("police") ? [] : all().map(bodyOf);
    if (without.includes("vehicle")) return police;
    const others = Object.keys(NOTHING).filter((kind) => kind !== "vehicle") as BodyKind[];
    return [...police, ...people.flatMap((one) => one.bodiesNow({ without: others }))];
  };
  const both = { ...shared, bodiesNow };
  const people: Person[] = [person(0, red, both), person(1, blue, both)];
  const [one, two] = (turned ? people.toReversed() : people) as [Person, Person];
  const model = { update: vi.fn(), clear: vi.fn(), rehearse: vi.fn() };
  const police = createPoliceScene(one.host, { ...one.parts, model } as unknown as PoliceParts);
  police.join(two.host, two.parts);
  const caseOf = ({ who }: Person) => police.of(who);
  const alert = (whom: Person) => {
    for (const id of [1, 2, 3, 4]) caseOf(whom).hit("traffic", id);
  };
  const [RED, BLUE] = people as [Person, Person];
  return { police, RED, BLUE, caseOf, alert, options, audio, model, wrecks, now, parts, all };
}
type City = ReturnType<typeof city>;
const phaseOf = ({ caseOf }: City, whom: Person) => caseOf(whom).patrol?.phase;
const posesOf = ({ caseOf }: City, whom: Person) => caseOf(whom).patrol?.poses ?? [];

/** Runs until something is true, both at their speeds; the number of steps. */
function until(
  all: City,
  done: () => boolean,
  kmh: { red: number; blue: number },
  most = 3000,
  draws = true,
) {
  for (let step = 1; step <= most; step++) {
    // Whoever is held stands.
    if (!all.caseOf(all.RED).holds) all.RED.drive(kmh.red);
    if (!all.caseOf(all.BLUE).holds) all.BLUE.drive(kmh.blue);
    all.police.step();
    // A place that got empty is free for another case after the next picture.
    if (draws) all.police.draw({ ticks: step });
    if (done()) return step;
  }
  throw new Error("it never came");
}

describe("REQ-104 a case at the police for each of two players", () => {
  it("starts the chase of the one who has hit four things, and of nobody else", () => {
    const all = city();
    all.alert(all.BLUE);
    expect([phaseOf(all, all.RED), phaseOf(all, all.BLUE)]).toEqual(["idle", "chasing"]);
    expect(all.police.phase).toBe("chasing");
    until(all, () => posesOf(all, all.BLUE).length === 2, { red: 0, blue: 40 });
    expect(posesOf(all, all.RED)).toEqual([]);
    expect(all.caseOf(all.RED).holds).toBe(false);
  });

  it("gives each of two with equal records at most five of the ten cars, and no place to both", () => {
    const all = city({ red: -600, blue: -100 });
    all.alert(all.RED);
    all.alert(all.BLUE);
    const most = { red: 0, blue: 0, city: 0 };
    let step = 0;
    until(
      all,
      () => {
        // Each of them rams a police car now and then, which calls two more.
        if (step % 150 === 149)
          for (const whom of [all.RED, all.BLUE]) {
            const boxes = all.caseOf(whom).patrol?.boxes ?? [];
            const [mine] = posesOf(all, whom);
            const id = boxes.findIndex(({ x, z }) => x === mine?.x && z === mine.z);
            all.caseOf(whom).land(id, 5);
          }
        const [red, blue] = [posesOf(all, all.RED).length, posesOf(all, all.BLUE).length];
        expect(all.police.places.length).toBeLessThanOrEqual(POLICE.most);
        // A place with two cars would show one of them only.
        expect(all.all()).toHaveLength(red + blue);
        most.red = Math.max(most.red, red);
        most.blue = Math.max(most.blue, blue);
        most.city = Math.max(most.city, red + blue);
        step += 1;
        return step === steps(20);
      },
      { red: 30, blue: 30 },
    );
    expect(most).toEqual({ red: 5, blue: 5, city: 10 });
  });

  it("shows a place empty before the other case gets it, as the model keeps the dents until then", () => {
    for (const every of [1, 2, 3]) {
      const all = city({ red: -600, blue: -100 });
      const { RED, BLUE, caseOf } = all;
      all.alert(RED);
      let step = 0;
      let calm = false;
      const has = (whom: Person, slot: number) => caseOf(whom).patrol?.own[slot] !== undefined;
      const slots = Array.from({ length: POLICE.most }, (_, slot) => slot);
      /** The places whose last picture, or a step since, had a car of red. */
      const dents = new Set<number>();
      const handed: number[] = [];
      until(
        all,
        () => {
          step += 1;
          // Red rams until all ten are there. Then blue is wanted too, and red has to give some away.
          if (!calm && posesOf(all, RED).length === POLICE.most) {
            all.alert(BLUE);
            calm = true;
          } else if (!calm && step % 150 === 149) {
            const boxes = caseOf(RED).patrol?.boxes ?? [];
            const [mine] = posesOf(all, RED);
            const id = boxes.findIndex(({ x, z }) => x === mine?.x && z === mine.z);
            caseOf(RED).land(id, 5);
          }
          handed.push(...slots.filter((slot) => dents.has(slot) && has(BLUE, slot)));
          for (const slot of slots) if (has(RED, slot)) dents.add(slot);
          if (step % every === 0) {
            all.police.draw({ ticks: step });
            for (const slot of slots) if (!has(RED, slot)) dents.delete(slot);
          }
          return calm && posesOf(all, BLUE).length > 2;
        },
        { red: 30, blue: 30 },
        8000,
        false,
      );
      expect(handed).toEqual([]);
      expect(posesOf(all, RED).length).toBeLessThan(POLICE.most);
    }
  });

  it("does so too when a car ends before the police move, and the other case waits for a place", () => {
    let sees: (z: number) => boolean = () => false;
    const all = city({ red: -600, blue: -100, canSee: (_x, z) => sees(z) });
    const { RED, BLUE, police, caseOf } = all;
    all.alert(RED);
    const land = (speed: number) => {
      const boxes = caseOf(RED).patrol?.boxes ?? [];
      const mine = posesOf(all, RED).at(-1);
      caseOf(RED).land(
        boxes.findIndex(({ x, z }) => x === mine?.x && z === mine.z),
        speed,
      );
    };
    const owners = () =>
      Array.from({ length: POLICE.most }, (_, slot) =>
        [RED, BLUE].findIndex((whom) => caseOf(whom).patrol?.own[slot]),
      );
    const handed: string[] = [];
    let shown: number[] = [];
    let since = 0;
    for (let step = 1; since < 1500; step++) {
      RED.drive(30);
      BLUE.drive(30);
      if (since > 0) since += 1;
      if (since === 0 && posesOf(all, RED).length === POLICE.most) {
        // Red sees all their cars, so none of them goes for the share of blue.
        all.alert(BLUE);
        since = 1;
        sees = (z) => Math.abs(z - RED.play.car.z) < 250;
      } else if (since === 0 && step % 150 === 149) land(5);
      else if (since % 137 === 136) land(20);
      const before = shown;
      police.step();
      shown = owners();
      police.draw({ ticks: step });
      shown.forEach((owner, slot) => {
        const last = before[slot] ?? -1;
        if (owner >= 0 && last >= 0 && owner !== last) handed.push(`${slot}: ${last} to ${owner}`);
      });
    }
    expect(handed).toEqual([]);
    expect(posesOf(all, BLUE).length).toBeGreaterThan(0);
  });

  it("goes the same way when the list is turned round, to the last bit", () => {
    const play = (turned: boolean) => {
      const all = city({ turned });
      all.alert(all.RED);
      all.alert(all.BLUE);
      const seen: unknown[] = [];
      let step = 0;
      until(
        all,
        () => {
          for (const whom of [all.RED, all.BLUE]) {
            const own = all.caseOf(whom);
            const { x, z } = whom.play.walker;
            const officers = own.arrest?.officers.map((one) => [one.x, one.z]);
            seen.push([own.patrol?.phase, own.patrol?.poses, own.busy, officers, x, z]);
          }
          step += 1;
          return step === steps(25);
        },
        // Red stands and is caught; blue drives by later.
        { red: 0, blue: -30 },
      );
      return seen;
    };
    const straight = play(false);
    expect(straight.some((one) => (one as unknown[])[0] === "caught")).toBe(true);
    expect(play(true)).toEqual(straight);
  });

  it("arrests one while the other one flees: film, figure and freedom belong to the one", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    all.alert(RED);
    all.alert(BLUE);
    until(all, () => caseOf(RED).arrest?.running === true, { red: 0, blue: 40 });
    expect([caseOf(RED).busy, caseOf(BLUE).busy, caseOf(BLUE).holds]).toEqual([true, false, false]);
    expect(phaseOf(all, BLUE)).toBe("chasing");
    const place = caseOf(RED).custody?.place;
    const from = BLUE.play.car.z;
    until(all, () => caseOf(RED).out, { red: 0, blue: 40 });
    police.step();
    // The film plays in the view of red only.
    police.watch(undefined, { player: RED.who });
    police.watch(undefined, { player: BLUE.who });
    expect([RED.watch.mock.calls.length, BLUE.watch.mock.calls.length]).toEqual([1, 0]);
    expect([caseOf(RED).films, caseOf(BLUE).films]).toEqual([true, false]);
    // Both views see the same figures: they are in the scene once.
    const cast = police.show({ rest: 0, ticks: 1 });
    expect(cast.length).toBeGreaterThan(1);
    expect([caseOf(RED).arrested?.shown, caseOf(BLUE).arrested]).toEqual([true, undefined]);
    expect(RED.stage.update).toHaveBeenCalled();
    expect(BLUE.stage.update).not.toHaveBeenCalled();
    until(all, () => !caseOf(RED).busy, { red: 0, blue: 40 });
    police.step();
    // Red is free on foot at the place, and blue has never stopped.
    expect(RED.placeWalker).toHaveBeenCalledExactlyOnceWith(
      { x: place?.x, z: place?.z },
      place?.heading,
    );
    expect(RED.setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
    expect([BLUE.placeWalker, BLUE.setMode].map(({ mock }) => mock.calls)).toEqual([[], []]);
    expect(BLUE.play.car.z - from).toBeGreaterThan(50);
    expect([phaseOf(all, RED), phaseOf(all, BLUE)]).toEqual(["leaving", "chasing"]);
  });

  it.each([
    ["the race: no question", CITY_RACE_RULES, 0],
    ["the open city: the question", FREE_ROAM, 1],
  ])("after a catch comes in %s", (_, rules, asked) => {
    const all = city({ rules });
    const ask = vi.fn();
    const quiz = { ask, open: false, still: false, away: false, impounded: false, reset: vi.fn() };
    all.police.attachQuiz(quiz, all.RED.who);
    all.alert(all.RED);
    until(all, () => phaseOf(all, all.RED) === "caught", { red: 0, blue: 40 });
    until(all, () => phaseOf(all, all.RED) === "leaving", { red: 0, blue: 40 });
    expect(ask).toHaveBeenCalledTimes(asked);
    expect([all.police.asks, all.caseOf(all.RED).tookVehicle]).toEqual([false, false]);
  });

  it("a player who leaves has no case any more, and their cars drive off", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    all.alert(RED);
    all.alert(BLUE);
    until(all, () => posesOf(all, BLUE).length === 2, { red: 40, blue: 40 });
    const red = posesOf(all, RED).length;
    police.leave(BLUE.who);
    expect([caseOf(BLUE).patrol, caseOf(BLUE).busy]).toEqual([undefined, false]);
    expect(BLUE.banner.show).toHaveBeenLastCalledWith("idle");
    caseOf(BLUE).hit("traffic", 9);
    // Nobody vanishes at once.
    expect(all.all()).toHaveLength(red + 2);
    until(
      all,
      () => all.all().length === posesOf(all, RED).length,
      { red: 40, blue: 0 },
      steps(70),
    );
    expect(phaseOf(all, RED)).toBe("chasing");
    // Nobody is there to leave twice.
    police.leave(BLUE.who);
    expect(caseOf(RED).patrol).toBeDefined();
  });

  it("a player who leaves in the middle of an arrest frees the figure and the stage", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    all.alert(BLUE);
    until(all, () => caseOf(BLUE).out, { red: 0, blue: 0 });
    police.show({ rest: 0, ticks: 1 });
    BLUE.stage.group.visible = true;
    police.leave(BLUE.who);
    expect([BLUE.stage.group.visible, BLUE.figure.visible]).toEqual([false, false]);
    expect(police.show({ rest: 0, ticks: 1 })).toEqual([]);
    expect(phaseOf(all, RED)).toBe("idle");
  });

  it("an error of the police frees both, and both cases begin anew", () => {
    const all = city();
    const { RED, BLUE, caseOf, police } = all;
    all.alert(RED);
    all.alert(BLUE);
    until(all, () => caseOf(RED).busy, { red: 0, blue: 40 });
    all.parts.breakNext("police");
    police.step();
    for (const whom of [RED, BLUE]) {
      expect([phaseOf(all, whom), caseOf(whom).holds]).toEqual(["idle", false]);
      expect(whom.banner.show).toHaveBeenLastCalledWith("idle");
    }
    expect(all.all()).toEqual([]);
    all.alert(BLUE);
    expect(phaseOf(all, BLUE)).toBe("chasing");
  });
});

describe("REQ-104 the police hunt the worse of two harder", () => {
  const cars = (all: City) => [all.RED, all.BLUE].map((whom) => posesOf(all, whom).length);
  /** So many different things hit. */
  const hits = ({ caseOf }: City, whom: Person, count: number, from = 1) => {
    for (let id = from; id < from + count; id++) caseOf(whom).hit("traffic", id);
  };
  /** They ram the nearest car that is after them, without an end to it. */
  const ram = ({ police, caseOf }: City, whom: Person) => {
    const [mine] = caseOf(whom).patrol?.nearestTo(whom.play.car) ?? [];
    caseOf(whom).land(
      police.boxes.findIndex(({ x, z }) => x === mine?.x && z === mine.z),
      5,
    );
  };
  const pointsOf = ({ caseOf }: City, whom: Person) => caseOf(whom).patrol?.points;
  const FLEE = { red: 30, blue: 30 };

  it.each([
    ["much worse", 20, 7, 3],
    ["a little worse", 11, 6, 4],
  ])(
    "who is %s has more cars, also when the other one rams police cars",
    (_, count, most, least) => {
      for (const turned of [false, true]) {
        const all = city({ red: -600, blue: -100, turned });
        const { RED, BLUE } = all;
        hits(all, RED, count);
        hits(all, BLUE, 4);
        let step = 0;
        const seen = { red: 0, blue: 0 };
        until(
          all,
          () => {
            step += 1;
            // Two rams of blue would call four more cars for them.
            if (step === steps(5) || step === steps(8)) ram(all, BLUE);
            const [red = 0, blue = 0] = cars(all);
            seen.red = Math.max(seen.red, red);
            seen.blue = Math.max(seen.blue, blue);
            expect(red + blue).toBeLessThanOrEqual(POLICE.most);
            // The first ones come one after the other; then nobody helps the worse one.
            if (step > steps(20)) expect(red).toBeGreaterThan(blue);
            return step === steps(30);
          },
          FLEE,
        );
        expect(pointsOf(all, RED)).toBe(count);
        expect(pointsOf(all, BLUE)).toBe(4 + 2 * POLICE.deeds.ram);
        expect([seen.red <= most, seen.blue]).toEqual([true, least]);
      }
    },
  );

  it("who has done more in all, but too slowly for a chase, is not hunted; the other one is", () => {
    const all = city();
    const { RED, BLUE } = all;
    const wait = (seconds: number) => {
      let step = 0;
      until(all, () => (step += 1) === steps(seconds), { red: 5, blue: 5 });
    };
    hits(all, RED, 3);
    wait(POLICE.hitWindow + 1);
    hits(all, RED, 3, 11);
    hits(all, BLUE, 4);
    expect([pointsOf(all, RED), pointsOf(all, BLUE)]).toEqual([6, 4]);
    expect([phaseOf(all, RED), phaseOf(all, BLUE)]).toEqual(["idle", "chasing"]);
    until(all, () => cars(all)[1] === 2, FLEE);
    expect(cars(all)).toEqual([0, 2]);
    // The fourth thing within 30 s brings them after red too, and the chase of blue goes on.
    hits(all, RED, 1, 21);
    expect([phaseOf(all, RED), phaseOf(all, BLUE)]).toEqual(["chasing", "chasing"]);
    until(all, () => (cars(all)[0] ?? 0) > (cars(all)[1] ?? 0), FLEE);
  });

  it("an arrest clears the record, so the cars go to the one who is still wanted", () => {
    const all = city();
    const { RED, BLUE, caseOf } = all;
    hits(all, RED, 20);
    hits(all, BLUE, 4);
    until(all, () => cars(all)[1] === 2, { red: 0, blue: 40 });
    for (let i = 0; i < 3; i++) {
      ram(all, BLUE);
      until(all, () => true, { red: 0, blue: 40 });
      let step = 0;
      until(all, () => (step += 1) === steps(3), { red: 0, blue: 40 });
    }
    expect(caseOf(BLUE).patrol?.wanted).toBe(3);
    until(all, () => caseOf(RED).busy, { red: 0, blue: 40 });
    until(all, () => phaseOf(all, RED) === "leaving", { red: 0, blue: 40 });
    expect(pointsOf(all, RED)).toBe(0);
    all.police.step();
    expect([phaseOf(all, BLUE), caseOf(BLUE).patrol?.wanted]).toEqual(["chasing", 7]);
  });

  it("who wrecks a car that is after the other one has done it", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    all.alert(RED);
    until(all, () => posesOf(all, RED).length === 1, { red: 40, blue: 40 });
    const [{ x, z }] = posesOf(all, RED) as [PolicePose];
    const id = police.boxes.findIndex((box) => box.x === x && box.z === z);
    caseOf(BLUE).land(id, POLICE.wreckSpeed);
    const { ram: rammed, wreck } = POLICE.deeds;
    expect([pointsOf(all, RED), pointsOf(all, BLUE)]).toEqual([4, rammed + wreck]);
  });

  it("the record outlives an error of the police", () => {
    const all = city();
    all.alert(all.RED);
    all.parts.breakNext("police");
    all.police.step();
    expect([phaseOf(all, all.RED), pointsOf(all, all.RED)]).toEqual(["idle", 4]);
  });

  it("stops, beats and frees both at the same time, without a question, beside their vehicles", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    const both = [RED, BLUE];
    const ask = vi.fn();
    const quiz = { ask, open: false, still: false, away: false, impounded: false, reset: vi.fn() };
    for (const { who } of both) police.attachQuiz(quiz, who);
    all.alert(RED);
    all.alert(BLUE);
    const vehicles = both.map(({ play }) => play.vehicle);
    const stand = { red: 0, blue: 0 };
    const acts = both.map(() => new Set<string | undefined>());
    let together = 0;
    const watch = (done: () => boolean) =>
      until(
        all,
        () => {
          both.forEach((whom, at) => acts[at]?.add(caseOf(whom).arrest?.act));
          if (both.every((whom) => caseOf(whom).out)) together += 1;
          return done();
        },
        stand,
      );
    watch(() => both.every((whom) => caseOf(whom).busy));
    const held = both.map(({ play }) => play.car);
    watch(() => both.every((whom) => phaseOf(all, whom) === "leaving"));
    expect(together).toBeGreaterThan(steps(1));
    for (const act of acts) expect(act).toContain("beat");
    expect(ask).not.toHaveBeenCalled();
    expect(police.asks).toBe(false);
    both.forEach((whom, at) => {
      expect(whom.placeWalker).toHaveBeenCalledOnce();
      expect(whom.setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
      expect([whom.play.vehicle, whom.play.car]).toEqual([vehicles[at], held[at]]);
      expect([caseOf(whom).holds, caseOf(whom).tookVehicle]).toEqual([false, false]);
    });
  });
});

describe("REQ-104 what both chases share", () => {
  /** Both have two cars after them. */
  function both() {
    const all = city();
    all.alert(all.RED);
    all.alert(all.BLUE);
    const two = () => [all.RED, all.BLUE].every((whom) => posesOf(all, whom).length === 2);
    until(all, two, { red: 40, blue: 40 });
    return all;
  }

  it("a player can wreck a car that chases the other one: their own case counts it", () => {
    const all = city();
    const { RED, BLUE, caseOf, police } = all;
    all.alert(RED);
    until(all, () => posesOf(all, RED).length === 2, { red: 40, blue: 40 });
    const [target] = posesOf(all, RED) as [PolicePose];
    const id = police.boxes.findIndex(({ x, z }) => x === target.x && z === target.z);
    caseOf(BLUE).land(id, POLICE.wreckSpeed);
    expect(all.wrecks).toEqual([target]);
    expect(posesOf(all, RED)).toHaveLength(1);
    // It is an incident of blue, and the chase of red goes on as it was.
    expect([caseOf(RED).patrol?.incidents, caseOf(BLUE).patrol?.incidents]).toEqual([0, 1]);
    expect([phaseOf(all, RED), phaseOf(all, BLUE)]).toEqual(["chasing", "chasing"]);
  });

  it("they are solid for both, and a tank rolls over those of the other one too", () => {
    const all = city();
    const { RED, BLUE, caseOf } = all;
    all.alert(RED);
    until(all, () => posesOf(all, RED).length === 1, { red: 40, blue: 40 });
    const [{ x, z, heading }] = posesOf(all, RED) as [PolicePose];
    const at = { ...BLUE.play.car, x, z, heading, speed: 2 };
    expect(caseOf(BLUE).patrol?.stopCar(at)).toBeDefined();
    BLUE.play.vehicle = asVehicle(fakeVehicle(tank));
    caseOf(BLUE).patrol?.rollOver(at, tank);
    expect([all.wrecks.length, posesOf(all, RED).length]).toEqual([1, 0]);
  });

  it("each has a banner, and the city one model, one siren and the lights of who chases", () => {
    const all = both();
    const { RED, BLUE, police, model, audio, options, caseOf } = all;
    police.draw({ ticks: 3 });
    expect(police.drawn).toHaveLength(4);
    expect(caseOf(RED).drawn).toHaveLength(2);
    const [places, eyes, flashes] = model.update.mock.lastCall as [
      readonly (PolicePose | undefined)[],
      readonly unknown[],
      (slot: number) => boolean,
    ];
    expect(places.filter(Boolean)).toHaveLength(4);
    expect(eyes).toEqual([RED.camera.position, BLUE.camera.position]);
    expect(places.map((pose, slot) => pose && flashes(slot)).filter(Boolean)).toHaveLength(4);
    for (const { banner } of [RED, BLUE])
      expect(banner.show).toHaveBeenLastCalledWith("chasing", undefined);
    // The two nearest cars, each as far as for the nearer ear.
    const gaps = police.drawn.map((pose) =>
      Math.min(...[RED, BLUE].map(({ play }) => distance(pose, play.car))),
    );
    const [first, second] = gaps.toSorted((a, b) => a - b);
    expect(audio.siren).toHaveBeenLastCalledWith(first, second);
    options.policeChases = false;
    police.step();
    police.draw({ ticks: 4 });
    expect(audio.siren.mock.lastCall).toEqual([]);
  });

  it("the lights of the cars that drive off are dark while the others flash", () => {
    const all = both();
    const { BLUE, police, model } = all;
    const mine = new Set(posesOf(all, BLUE).map(({ z }) => z));
    police.leave(BLUE.who);
    police.draw({ ticks: 3 });
    const [places, , flashes] = model.update.mock.lastCall as [
      readonly (PolicePose | undefined)[],
      unknown,
      (slot: number) => boolean,
    ];
    places.forEach((pose, slot) => {
      if (pose) expect(flashes(slot)).toBe(!mine.has(pose.z));
    });
  });
});

describe("REQ-104 who has left, and errors with two players", () => {
  it("a case that somebody has kept does nothing more after its player has left", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    all.alert(BLUE);
    until(all, () => posesOf(all, BLUE).length === 1, { red: 40, blue: 40 });
    const kept = caseOf(BLUE);
    police.leave(BLUE.who);
    expect(kept.patrol?.phase).toBe("leaving");
    for (const id of [5, 6, 7, 8]) kept.hit("traffic", id);
    kept.alarm();
    kept.land(0, POLICE.wreckSpeed);
    kept.takeAway(0);
    expect([kept.patrol?.phase, kept.empty(), all.wrecks]).toEqual(["leaving", [], []]);
    expect(all.all()).toHaveLength(1);
    expect(phaseOf(all, RED)).toBe("idle");
  });

  it("each player has an officer for their tank, and nobody comes for one who has left", () => {
    const all = city();
    const { RED, BLUE, police } = all;
    all.alert(BLUE);
    until(all, () => posesOf(all, BLUE).length === 1, { red: 40, blue: 40 });
    const officer = { state: "watch", reset: vi.fn(), release: vi.fn() };
    const make = vi.fn(() => officer as unknown as TankOfficer);
    police.attachOfficer(make)();
    expect(make).toHaveBeenCalledTimes(2);
    police.leave(BLUE.who);
    police.attachOfficer(make);
    expect(make).toHaveBeenCalledTimes(3);
    // The next one to join has theirs at once.
    const third = person(2, 0, {});
    police.join({ ...RED.host, play: third.play, who: third.who }, third.parts);
    expect(make).toHaveBeenCalledTimes(4);
  });

  it("the officer at a tank gets out of a car that is after this player", () => {
    const all = city();
    const { RED, BLUE, police } = all;
    RED.play.vehicle = asVehicle(fakeVehicle(tank));
    BLUE.play.vehicle = asVehicle(fakeVehicle(tank));
    all.alert(RED);
    all.alert(BLUE);
    until(all, () => posesOf(all, RED).length > 0 && posesOf(all, BLUE).length > 0, {
      red: 30,
      blue: 30,
    });
    const officers = [RED, BLUE].map(() => ({
      state: "watch",
      reset: vi.fn(),
      release: vi.fn(),
      step: vi.fn<(view: { readonly cars: readonly unknown[] }) => undefined>(),
    }));
    let next = 0;
    police.attachOfficer(() => officers[next++] as unknown as TankOfficer);
    const own = [posesOf(all, RED), posesOf(all, BLUE)];
    police.step();
    const cars = officers.map(({ step }) => step.mock.lastCall?.[0].cars.filter(Boolean));
    expect(cars).toEqual(own);
  });

  it("the test view reads the case of the first player", () => {
    const all = city();
    all.alert(all.BLUE);
    all.police.step();
    const { patrol, arrested, policeDrawn } = all.police.values;
    expect([patrol?.phase, arrested, policeDrawn]).toEqual(["idle", undefined, []]);
  });

  it("nobody hears the sirens where a player was", () => {
    const all = city();
    const { RED, BLUE, police, audio } = all;
    all.alert(RED);
    until(all, () => posesOf(all, RED).length === 1, { red: 40, blue: 40 });
    const [car] = posesOf(all, RED) as [PolicePose];
    // Blue stands right beside the police car of red.
    BLUE.play.session = { ...BLUE.play.session, car: { ...BLUE.play.car, x: car.x, z: car.z } };
    police.draw({ ticks: 3 });
    expect(audio.siren).toHaveBeenLastCalledWith(0);
    police.leave(BLUE.who);
    police.draw({ ticks: 4 });
    expect(audio.siren).toHaveBeenLastCalledWith(distance(car, RED.play.car));
  });

  it("the case of a player whom nobody chases closes at once", () => {
    const all = city();
    const { RED, BLUE, police, caseOf } = all;
    expect(police.arrests).toHaveLength(2);
    police.leave(BLUE.who);
    police.step();
    expect(police.arrests).toHaveLength(1);
    expect([caseOf(BLUE).patrol, phaseOf(all, RED), police.phase]).toEqual([
      ...[undefined, "idle", "idle"],
    ]);
    // Also the last one can go.
    police.leave(RED.who);
    police.step();
    police.step();
    expect([police.arrests, police.places, police.boxes]).toEqual([[], [], []]);
  });

  it("an error in the case of the other one ends both, and the hit does no harm", () => {
    const all = city();
    const { RED, BLUE, caseOf, police } = all;
    all.alert(RED);
    until(all, () => posesOf(all, RED).length === 1, { red: 40, blue: 40 });
    const [{ x, z }] = posesOf(all, RED) as [PolicePose];
    const id = police.boxes.findIndex((box) => box.x === x && box.z === z);
    vi.spyOn(RED.parts.squad as Squad, "leave").mockImplementationOnce(() => {
      throw new Error("no such car");
    });
    caseOf(BLUE).land(id, POLICE.wreckSpeed);
    expect([phaseOf(all, RED), phaseOf(all, BLUE), all.all()]).toEqual(["idle", "idle", []]);
  });

  it("a player who joins after an error of the police waits for them", () => {
    const all = city();
    all.parts.breakNext("police");
    const seen: unknown[] = [];
    const third = person(2, 0, {});
    all.audio.siren.mockImplementationOnce(() => {
      seen.push(all.police.join(third.host, third.parts).patrol);
    });
    all.police.step();
    expect(seen).toEqual([undefined]);
    expect(all.police.of(third.who).patrol?.phase).toBe("idle");
  });
});

describe("REQ-104 a speed check for two players", () => {
  const TICKET = { kmh: 61, limit: 50, site: 0 };
  /** A patrol car that waits beside red. */
  function withCheck() {
    const all = city();
    const { RED, BLUE, police } = all;
    const car: PolicePose = { x: 3, z: RED.play.car.z, heading: 0, speed: 0, y: GROUND };
    RED.camera.position.set(0, 2, RED.play.car.z);
    BLUE.camera.position.set(0, 2, BLUE.play.car.z);
    const told: { news: readonly CheckNews[] } = { news: [] };
    const checks = {
      car: car as PolicePose | undefined,
      step: vi.fn<(view: ChecksView) => readonly CheckNews[]>(() => told.news),
      takeCar: vi.fn(() => {
        checks.car = undefined;
        return { pose: car, at: { x: 3, z: car.z, ref: 0, at: 0 }, shift: -2.8 };
      }),
      flash: (who: unknown) => (who === BLUE.who ? 0.5 : 0),
      clear: vi.fn(),
    };
    police.attach(checks);
    return { ...all, car, checks, told };
  }

  it("measures both, and the ticket, the flash and the chase belong to one", () => {
    const all = withCheck();
    const { RED, BLUE, police, checks, told, caseOf } = all;
    BLUE.drive(61);
    told.news = [{ who: BLUE.who, ticket: TICKET, felled: false }];
    police.step();
    told.news = [];
    const [view] = checks.step.mock.lastCall as [ChecksView];
    expect(view.players.map(({ who, driven }) => [who, driven?.z])).toEqual([
      [RED.who, RED.play.car.z],
      [BLUE.who, BLUE.play.car.z],
    ]);
    expect([phaseOf(all, RED), phaseOf(all, BLUE)]).toEqual(["idle", "chasing"]);
    expect([caseOf(RED).flash, caseOf(BLUE).flash]).toEqual([0, 0.5]);
    // The patrol car waits beside red and does not go to a chase at the other end of the street.
    expect(checks.takeCar).not.toHaveBeenCalled();
  });

  it("the vehicle that a player has left is in the way of the other one", () => {
    const { RED, BLUE, police, checks } = withCheck();
    RED.play.mode = START_MODE;
    police.step();
    const [view] = checks.step.mock.lastCall as [ChecksView];
    expect(view.players.map(({ driven }) => driven !== undefined)).toEqual([false, true]);
    const { x, z } = RED.play.car;
    expect(view.vehicles().map((box) => [box.x, box.z])).toEqual([[x, z]]);
    BLUE.play.mode = START_MODE;
    police.step();
    const [later] = checks.step.mock.lastCall as [ChecksView];
    expect(later.vehicles()).toHaveLength(2);
  });

  it("its patrol car is there once, goes to the nearer player, and is solid for both", () => {
    const all = withCheck();
    const { RED, BLUE, police, car, checks, caseOf } = all;
    police.step();
    expect(all.all()).toEqual([car]);
    for (const whom of [RED, BLUE]) expect(caseOf(whom).patrol?.boxes).toEqual([bodyOf(car)]);
    // Nobody but red has it to take.
    expect([caseOf(RED).empty().length, caseOf(BLUE).empty().length]).toEqual([1, 0]);
    all.alert(RED);
    police.step();
    expect(checks.takeCar).toHaveBeenCalledOnce();
    expect([posesOf(all, RED).length, posesOf(all, BLUE).length]).toEqual([1, 0]);
  });

  it("a tank ends it also for the player who is farther away", () => {
    const all = withCheck();
    const { BLUE, police, checks, car, caseOf } = all;
    // They drive.
    police.step();
    const id = caseOf(BLUE).patrol?.boxes.findIndex(({ x }) => x === car.x) ?? -1;
    caseOf(BLUE).land(id, POLICE.wreckSpeed);
    expect([all.wrecks, checks.takeCar.mock.calls.length]).toEqual([[car], 1]);
  });

  it("goes on for the one who stays, and rests without anybody", () => {
    const { RED, BLUE, police, checks, all: poses, car } = withCheck();
    police.leave(RED.who);
    police.step();
    const [view] = checks.step.mock.lastCall as [ChecksView];
    expect(view.players.map(({ who }) => who)).toEqual([BLUE.who]);
    expect(poses()).toEqual([car]);
    police.leave(BLUE.who);
    police.step();
    expect(checks.step).toHaveBeenCalledOnce();
  });

  it("an error of the police closes the check for both", () => {
    const { parts, police, checks, RED, BLUE } = withCheck();
    parts.breakNext("police");
    police.step();
    expect(checks.clear).toHaveBeenCalledOnce();
    expect([RED, BLUE].map(({ who }) => police.of(who).patrol?.phase)).toEqual(["idle", "idle"]);
  });
});
