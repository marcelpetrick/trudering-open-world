// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087, REQ-088: the life of the streets with real people and traffic: who says which line after a
// near miss, a crash and a broken thing, who hears it, the cigarette and the dogs.
import type { InstancedMesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { DRIVER_LINES } from "../../../../src/npc/drivers";
import { STREET_LINES } from "../../../../src/npc/street/lines";
import { SMOKE_LINE } from "../../../../src/npc/street/smokeBreak";
import { isPolish } from "../../../../src/npc/street/startRules";
import type { Line } from "../../../../src/npc/street/voices";
import { pedestrianPose, pedestrianState } from "../../../../src/npc/pedestrians";
import { carPose, halfLength } from "../../../../src/npc/traffic";
import { ONE, type ViewOfOne } from "../alone";
import { hitAt } from "../fixtures";
import { DT, GROUND, eyeAt, graph, street } from "./street";

const words = (lines: readonly Line[]) => lines.flatMap(({ de, pl }) => [de, pl]);
type Street = ReturnType<typeof street>;
/** Somebody ahead of the player who walks alone, German or Polish, with or without a dog. */
function somebody({ simulation }: Street, want: { polish?: boolean; dog?: boolean } = {}) {
  const { polish = false, dog = false } = want;
  const one = simulation.pedestrians.find(
    (person) => isPolish(person.id) === polish && !person.mate && person.dog > 0 === dog,
  );
  if (!one) throw new Error("nobody like this");
  return one;
}
/** Only this person is in the street. */
function alone(scene: Street, id: number) {
  const { pedestrians } = scene.simulation;
  for (const one of pedestrians)
    if (one.id !== id)
      Object.assign(one, { t: one.forward ? 850 - one.id : 50 + one.id, speed: 0 });
}
/** The place so many metres before the eyes of somebody. */
function before({ person }: Street, id: number, far = 4) {
  const { x, z, heading } = person(id) ?? { x: 0, z: 0, heading: 0 };
  return { x: x + far * Math.sin(heading), z: z + far * Math.cos(heading) };
}
const until = (scene: Street, done: () => boolean, most = 20) => {
  for (let t = 0; t < most && !done(); t += DT) scene.step();
  expect(done()).toBe(true);
};

describe("REQ-088 a near miss", () => {
  it("makes the person mutter once, 2.2 s after the jump, for the bubble, the ear and the page", () => {
    const scene = street();
    const { id } = somebody(scene);
    alone(scene, id);
    scene.pass(id);
    const [jump] = scene.simulation.events.filter(({ kind }) => kind === "flee");
    expect(jump).toMatchObject({ id, by: "player" });
    expect(scene.heard()).toEqual([]);
    until(scene, () => scene.heard().length > 0, 3);
    const [said, ...more] = scene.heard();
    expect(more).toEqual([]);
    expect(said).toMatchObject({ speaker: id, manner: "thought" });
    expect(said?.time).toBeCloseTo((jump?.time ?? 0) + 2.2, 1);
    const line = STREET_LINES.M.find(({ de }) => de === said?.line);
    expect(line).toBeDefined();
    const { say } = scene.world.speech;
    expect(say).toHaveBeenCalledOnce();
    const [key, at, long] = say.mock.calls[0] as [string, { x: number; z: number }, unknown];
    const place = scene.person(id);
    expect([key, long]).toEqual([line?.de, { seconds: line?.seconds.de, spoken: line?.de }]);
    expect(Math.hypot(at.x - (place?.x ?? 0), at.z - (place?.z ?? 0))).toBeLessThan(0.1);
    expect(scene.world.talk.mock.calls).toEqual([[at, "mutter"]]);
    expect(scene.life.states.bubbles).toEqual([line?.de]);
    // The small, grey bubble of a thought goes with them, on the ground.
    const [bubble] = scene.life.meshes;
    if (!bubble) throw new Error("no bubble");
    const matrix = bubble.instanceMatrix.array;
    expect(matrix[0]).toBeCloseTo(0.8, 6);
    expect(matrix[12]).toBeCloseTo(scene.person(id)?.x ?? 0, 4);
    expect(matrix[13]).toBeGreaterThan(GROUND + 1.5);
    scene.run(6);
    expect([scene.heard().length, scene.life.states.bubbles]).toEqual([1, []]);
  });

  it(
    "has lines of its own the second time and with a dog, and Polish ones from a Polish speaker",
    { timeout: 30_000 },
    () => {
      const scene = street();
      const person = somebody(scene);
      alone(scene, person.id);
      for (const pool of [STREET_LINES.M, STREET_LINES.A]) {
        scene.pass(person.id);
        scene.run(9);
        expect(words(pool)).toContain(scene.heard().at(-1)?.line);
      }
      expect(scene.life.states.incidents.map(({ again }) => again)).toEqual([false, true]);

      const withDog = street();
      const walker = somebody(withDog);
      walker.dog = 2;
      alone(withDog, walker.id);
      withDog.pass(walker.id);
      withDog.run(3);
      expect(words(STREET_LINES.D)).toContain(withDog.heard()[0]?.line);

      const polish = street({ pedestrianRing: { min: 5, max: 90, despawn: 900, target: 60 } });
      const { id } = somebody(polish, { polish: true });
      alone(polish, id);
      polish.pass(id);
      polish.run(3);
      const [said] = polish.heard();
      const line = STREET_LINES.M.find(({ pl }) => pl === said?.line);
      // The subtitle goes by the German words, and knows that Polish ones sound.
      expect(polish.world.speech.say.mock.calls[0]?.[0]).toBe(line?.de);
      expect(polish.world.speech.say.mock.calls[0]?.[2]).toMatchObject({ spoken: line?.pl });
    },
  );

  it("is that of the player who drove, and of no other one (REQ-104)", () => {
    const TWO = { id: 1 };
    /** One of the two drives past somebody, and the other one stands far away. */
    const heardOf = (drives: (id: number) => boolean, turned: boolean) => {
      const place = { x: 0, z: 0 };
      const far = { x: 3000, z: 3000 };
      const quiet = () => false;
      const both = [
        { who: ONE, place: () => far, drives: () => drives(0), quiet },
        { who: TWO, place: () => place, drives: () => drives(1), quiet },
      ];
      const scene = street({}, { players: () => (turned ? both.toReversed() : both) });
      const { id } = somebody(scene);
      alone(scene, id);
      const start = scene.person(id) ?? place;
      const step = (car?: ViewOfOne["car"]) => {
        const view = [
          { who: ONE, ...far, car: car && { ...car, ...far } },
          { who: TWO, ...place, car },
        ];
        scene.layer.step(DT, { players: turned ? view.reverse() : view }, [eyeAt(place)]);
      };
      for (let z = start.z + 15; z > start.z - 12; z -= 10 * DT) {
        Object.assign(place, { x: start.x - 1, z });
        step({ ...place, heading: Math.PI, speed: 10 });
      }
      for (let t = 0; t < 3; t += DT) step();
      return scene.life.states.incidents.map(({ kind, who }) => [kind, who === id]);
    };
    for (const turned of [false, true]) {
      expect(heardOf((id) => id === 1, turned)).toEqual([["nearMiss", true]]);
      expect(heardOf((id) => id === 0, turned)).toEqual([]);
    }
  });

  it("is none without the player at the wheel, or with a slow car", () => {
    const scene = street();
    const { id } = somebody(scene);
    alone(scene, id);
    const { x, z } = scene.person(id) ?? { x: 0, z: 0 };
    // The car comes at them, but nobody says that the player drives it.
    for (let far = 12; far > -12; far -= 10 * DT)
      scene.step({ car: { x: x - 1, z: z + far, heading: Math.PI, speed: 10 } });
    scene.run(4);
    scene.pass(id, 1, 3);
    scene.run(4);
    expect(scene.simulation.events.some(({ kind }) => kind === "flee")).toBe(true);
    expect([scene.heard(), scene.life.states.incidents]).toEqual([[], []]);
  });

  it("is spoken from where they were last when they have left the street", () => {
    const scene = street();
    const person = somebody(scene);
    alone(scene, person.id);
    // Fast enough that the line comes only after the car has passed.
    scene.pass(person.id, 1, 15);
    const last = scene.person(person.id);
    expect(scene.heard()).toEqual([]);
    const gone = scene.simulation.pedestrians.indexOf(person);
    (scene.simulation.pedestrians as unknown[]).splice(gone, 1);
    scene.run(1.5);
    expect(scene.heard()).toHaveLength(1);
    const [, at] = scene.world.speech.say.mock.calls[0] as unknown as [string, { z: number }];
    expect(Math.abs(at.z - (last?.z ?? 0))).toBeLessThan(3);
  });
});

describe("REQ-088 a crash", () => {
  const short = ({ simulation }: Street) =>
    simulation.events.filter(({ kind }) => kind === "complain").map(({ line }) => line);

  it("from behind is answered with a yell, and a word at the dent; there is no short line", () => {
    const scene = street();
    scene.hit();
    until(scene, () => scene.heard().length === 1);
    const [yell] = scene.heard();
    expect(yell).toMatchObject({ speaker: scene.car.id, manner: "yell" });
    expect(words(STREET_LINES.R)).toContain(yell?.line);
    expect(scene.world.talk.mock.calls[0]?.[1]).toBe("talk");
    until(scene, () => scene.heard().length === 2);
    expect(scene.heard()[1]).toMatchObject({ speaker: scene.car.id, manner: "dent" });
    expect(words(STREET_LINES.T)).toContain(scene.heard()[1]?.line);
    expect(short(scene)).toEqual([undefined, undefined]);
    expect(scene.life.states.incidents).toMatchObject([
      { kind: "crash", who: scene.car.id, spoken: true },
    ]);
  });

  it("without a player in it is one of which the driver tells whoever is nearest (REQ-104)", () => {
    const scene = street();
    const pose = carPose(graph, scene.car);
    Object.assign(scene.car, { speed: 0 });
    const blow = hitAt([pose.x, pose.z + halfLength(scene.car)], [0, 1], 20);
    scene.go({ x: pose.x + 4, z: pose.z + 8 });
    // A push of the vehicle, which is no crash of its player.
    scene.simulation.throwCar(scene.car, 0, blow, false, ONE);
    until(scene, () => scene.heard().length === 1);
    expect(scene.heard()[0]).toMatchObject({ speaker: scene.car.id, manner: "grumble" });
  });

  it("into the side has other lines, and the second one with the same driver, too", () => {
    const scene = street();
    scene.hit(20, true);
    until(scene, () => scene.heard().length === 1);
    expect(words(STREET_LINES.C)).toContain(scene.heard()[0]?.line);
    // The driver is out for some time and in again; then the player comes back.
    until(scene, () => scene.simulation.aftermath.drivers.length === 0, 120);
    scene.run(10);
    const [wreck] = scene.simulation.wrecks;
    if (wreck) {
      const { x, z } = wreck.body;
      scene.go({ x: x + 4, z });
      scene.simulation.pushWreck(
        wreck,
        {
          ...{ point: [x, z], normal: [-1, 0], mass: 1500, vx: 6, vz: 0 },
        },
        true,
        ONE,
      );
    } else scene.hit();
    const before = scene.heard().length;
    until(scene, () => scene.heard().length > before);
    expect(scene.heard().at(-1)?.manner).toBe("yell");
    expect(words(STREET_LINES.A)).toContain(scene.heard().at(-1)?.line);
  });

  it("far away, or while the police hold the player, keeps the short lines", () => {
    const held = street();
    held.state.quiet = true;
    held.hit();
    until(held, () => short(held).length === 2);
    const far = street();
    far.hit();
    const { x, z } = far.simulation.states().wrecks[0] ?? { x: 0, z: 0 };
    far.go({ x: x + 3, z: z + 45 });
    until(far, () => short(far).length === 1, 40);
    for (const line of [...short(held), ...short(far)])
      expect(DRIVER_LINES.some((one) => one === line)).toBe(true);
    expect([...held.heard(), ...far.heard()]).toEqual([]);
  });

  /** The driver has yelled and looks at the damage, and nobody speaks. */
  function atTheDent() {
    const scene = street();
    scene.hit();
    until(scene, () => scene.heard().length === 2);
    scene.run(6);
    const [driver] = scene.simulation.aftermath.drivers;
    if (!driver) throw new Error("no driver");
    /** A car comes at them. */
    const threat = () => {
      const { x, z } = driver;
      scene.run(0.4, { car: { x, z: z + 6, heading: Math.PI, speed: 9 } });
    };
    return { scene, driver, threat };
  }

  it("makes a driver who steps aside grumble", () => {
    const { scene, driver, threat } = atTheDent();
    threat();
    until(scene, () => scene.heard().length === 3);
    expect(scene.heard()[2]).toMatchObject({ manner: "grumble", speaker: driver.id });
    expect(words(STREET_LINES.C)).toContain(scene.heard()[2]?.line);
    expect(short(scene)).toEqual([undefined, undefined, undefined]);
  });

  it("keeps the short line of a driver who steps aside while somebody else speaks", () => {
    const { scene, threat } = atTheDent();
    const { id } = somebody(scene);
    scene.life.harm({ who: ONE, kind: "hedge", ...before(scene, id), by: "vehicle" });
    scene.step();
    expect(scene.heard().at(-1)?.manner).toBe("witness");
    threat();
    expect(scene.heard()).toHaveLength(3);
    expect(DRIVER_LINES.some((one) => one === short(scene)[2])).toBe(true);
  });

  it("keeps an error in this part, and the driver says the short line", () => {
    const broken = () => {
      throw new Error("no place");
    };
    const scene = street(
      {},
      {
        players: () => [{ who: ONE, place: broken, drives: () => false, quiet: () => false }],
      },
    );
    scene.hit();
    until(scene, () => scene.caught.length > 0);
    expect(DRIVER_LINES.some((one) => one === short(scene)[0])).toBe(true);
  });
});

describe("REQ-088 the driver who smokes", () => {
  it("says the one line whose subtitle always shows, and lights the cigarette", () => {
    const scene = street({}, { smoke: true });
    const pose = scene.hit();
    until(scene, () => scene.heard().some(({ manner }) => manner === "smoke"), 30);
    expect(scene.heard().at(-1)).toMatchObject({ speaker: scene.car.id, line: SMOKE_LINE.de });
    const { calls } = scene.world.speech.say.mock;
    expect([calls.at(-1)?.[0], calls.at(-1)?.[2]]).toEqual([
      SMOKE_LINE.de,
      { seconds: expect.any(Number) as number, spoken: undefined },
    ]);
    // Their words are a recording of their own (CR-08); the yell before it is not.
    expect(scene.world.talk.mock.calls.map(([, manner]) => manner as string)).toEqual([
      ...["talk", "smoke"],
    ]);
    expect(scene.world.hush).not.toHaveBeenCalled();
    expect(scene.life.states.smoke).toBe(false);
    scene.run(6);
    expect(scene.life.states.smoke).toBe(true);
    expect(scene.world.click.mock.calls.map(([, flame]) => flame as boolean)).toEqual([
      false,
      true,
    ]);
    const [at] = scene.world.click.mock.calls[0] as unknown as [{ x: number; z: number }];
    expect(Math.hypot(at.x - pose.x, at.z - pose.z)).toBeLessThan(25);
    // Right before the camera of a scene the smoker is not drawn, nor the cigarette (REQ-061).
    scene.step({}, DT, 200);
    expect(scene.life.states.smoke).toBe(false);
    scene.step();
    expect(scene.life.states.smoke).toBe(true);
    // The dent has no line of its own then, and it is one crash.
    expect(scene.heard().map(({ manner }) => manner)).toEqual(["yell", "smoke"]);
    expect(scene.life.states.incidents).toHaveLength(1);
  });
});

describe("REQ-088 a line that is cut off", () => {
  it("ends for the ear too: when the police take the player, and with the street", () => {
    const scene = street({}, { smoke: true });
    scene.hit();
    until(scene, () => scene.heard().some(({ manner }) => manner === "smoke"), 30);
    scene.state.quiet = true;
    scene.step();
    expect(scene.world.hush).toHaveBeenCalledOnce();
    expect(scene.world.speech.hush).toHaveBeenCalledOnce();
    scene.life.dispose();
    expect(scene.world.hush).toHaveBeenCalledTimes(2);
  });
});

describe("REQ-088 a witness of damage", () => {
  it("stops, turns to the player, waves and speaks of what broke", () => {
    const scene = street();
    const person = somebody(scene);
    alone(scene, person.id);
    const place = scene.person(person.id) ?? { x: 0, z: 0 };
    scene.go({ x: 0, z: place.z - 6 });
    const ahead = person.forward ? -5 : 5;
    scene.life.harm({ who: ONE, kind: "hedge", x: place.x + 3, z: place.z + ahead, by: "vehicle" });
    scene.step();
    expect(pedestrianState(graph.walk, person)).toBe("scold");
    const now = pedestrianPose(graph.walk, person);
    expect(now.heading).toBeCloseTo(Math.atan2(0 - now.x, place.z - 6 - now.z), 6);
    expect(scene.heard()).toMatchObject([{ speaker: person.id, manner: "witness" }]);
    expect(words(STREET_LINES.W.hedge)).toContain(scene.heard()[0]?.line);
    expect(scene.life.states.incidents).toMatchObject([
      { kind: "property", what: "hedge", by: "vehicle", who: person.id },
    ]);
    scene.run(4);
    expect(pedestrianState(graph.walk, person)).toBe("walk");
  });

  it("goes on scolding until the floor is free and their line has begun", () => {
    const scene = street();
    scene.hit();
    until(scene, () => scene.heard().length === 1);
    const person = somebody(scene);
    alone(scene, person.id);
    scene.life.harm({ who: ONE, kind: "sign", ...before(scene, person.id), by: "vehicle" });
    until(scene, () => scene.heard().some(({ manner }) => manner === "witness"));
    expect(person.scolding).toBeGreaterThan(3);
  });

  it("is nobody behind a house, far away or while nobody may speak", () => {
    const behind = street({}, { insideFootprint: () => true });
    const far = street();
    const quiet = street();
    quiet.state.quiet = true;
    for (const scene of [behind, far, quiet]) {
      const person = somebody(scene);
      alone(scene, person.id);
      const place = before(scene, person.id, scene === far ? 60 : 5);
      scene.life.harm({ who: ONE, kind: "hedge", ...place, by: "foot" });
      scene.step();
      expect(scene.heard()).toEqual([]);
      expect(person.scolding).toBe(0);
    }
    expect([behind, far, quiet].map(({ life }) => life.states.incidents.length)).toEqual([1, 1, 0]);
  });
});

describe("REQ-088 the voices", () => {
  it("stop at once when an arrest begins", () => {
    const scene = street();
    scene.hit();
    until(scene, () => scene.heard().length === 1);
    expect(scene.life.states.bubbles).toHaveLength(1);
    scene.state.quiet = true;
    scene.step();
    expect(scene.life.states.bubbles).toEqual([]);
    expect(scene.world.speech.hush).toHaveBeenCalledOnce();
  });

  it("keep who speaks in the street, and remember the last 16 lines for the tests", () => {
    const scene = street();
    const person = somebody(scene);
    alone(scene, person.id);
    person.speed = 0;
    const { protection } = scene.layer;
    expect(protection.isProtected(person.id)).toBe(false);
    for (let i = 0; i < 18; i++) {
      scene.life.harm({ who: ONE, kind: "hedge", ...before(scene, person.id), by: "vehicle" });
      scene.step();
      expect(protection.isProtected(person.id)).toBe(true);
      for (let t = 0; t < 8; t += 0.2) scene.step({}, 0.2);
    }
    expect(scene.heard()).toHaveLength(16);
  });
});

describe("REQ-087 the dogs", () => {
  const box = { x: 1, z: 2, heading: 0, halfLength: 1, halfWidth: 1 };

  it("walk beside their people, and keep out of what stands there", () => {
    let asked = 0;
    const scene = street({}, { bodies: () => (asked++, [box]) });
    const walker = somebody(scene);
    walker.dog = 1;
    scene.go(scene.person(walker.id) ?? { x: 0, z: 0 });
    scene.run(1, { lying: [box] });
    const [dog] = scene.life.states.dogs.filter(({ id }) => id === walker.id);
    const at = scene.person(walker.id) ?? { x: 0, z: 0 };
    expect(dog?.breed).toBe("shepherd");
    expect(Math.hypot((dog?.x ?? 0) - at.x, (dog?.z ?? 0) - at.z)).toBeLessThan(1.5);
    expect(asked).toBeGreaterThan(20);
  });

  /** How many dogs the mesh shows when somebody with one is this far ahead of the camera. */
  function drawnAt(far: number, target: number, clear = 0) {
    const scene = street({ pedestrianRing: { min: 5, max: 90, despawn: 900, target } });
    for (const one of scene.simulation.pedestrians) one.dog = 0;
    const walker = somebody(scene);
    walker.dog = 1;
    const { z } = scene.person(walker.id) ?? { z: 0 };
    // The dog appears out of view, behind the player.
    scene.go({ x: 6, z: z - 30 });
    scene.step();
    scene.go({ x: 6, z: z - 12 + far });
    scene.step({}, undefined, clear);
    const mesh = scene.life.meshes.at(-1) as InstancedMesh;
    return [mesh.name, mesh.count];
  }
  it("are drawn to 80 m in a small crowd, as on low quality, and to 120 m in a large one", () => {
    expect(drawnAt(70, 100)).toEqual(["Dogs", 1]);
    expect(drawnAt(100, 100)).toEqual(["Dogs", 0]);
    expect(drawnAt(100, 200)).toEqual(["Dogs", 1]);
  });

  it("go out of the picture with their people right before the camera of a scene (REQ-061)", () => {
    expect(drawnAt(70, 100, 60)).toEqual(["Dogs", 1]);
    expect(drawnAt(70, 100, 90)).toEqual(["Dogs", 0]);
  });

  it("are not there without the fences", () => {
    const scene = street({ fenceBetween: undefined });
    scene.run(0.1);
    expect(scene.life.states.dogs).toEqual([]);
    expect(scene.life.meshes).toHaveLength(2);
    scene.life.dispose();
  });
});

describe("REQ-080 the end of a layer", () => {
  it("frees every mesh, gives the drivers their short lines back and lets everybody go", () => {
    const scene = street();
    const freed = vi.fn();
    expect(scene.life.meshes).toHaveLength(3);
    for (const mesh of scene.life.meshes) mesh.geometry.addEventListener("dispose", freed);
    const person = somebody(scene);
    alone(scene, person.id);
    scene.life.harm({ who: ONE, kind: "hedge", ...before(scene, person.id), by: "vehicle" });
    scene.step();
    scene.layer.attach(undefined);
    scene.life.dispose();
    expect(freed).toHaveBeenCalledTimes(3);
    expect(scene.world.speech.hush).toHaveBeenCalled();
    expect(scene.layer.protection.isProtected(person.id)).toBe(false);
    scene.hit();
    until(scene, () => scene.simulation.events.some(({ kind }) => kind === "complain"));
    const complaint = scene.simulation.events.find(({ kind }) => kind === "complain");
    expect(complaint?.line).toBeDefined();
  });
});
