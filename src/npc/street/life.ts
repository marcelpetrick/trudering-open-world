// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-087, REQ-088: the life of the streets on one layer of people: who speaks of a near miss, a crash
 * or a broken thing, the driver who smokes, and the dogs. The rules are in the files beside this one;
 * here they get what happens in the traffic, and what they say goes to the bubbles, the subtitles and
 * the sound. open.ts makes a new one for each layer.
 */
import type { InstancedMesh } from "three";
import { redHatchback } from "../../car/spec";
import type { Box } from "../../cars/collision";
import type { Part } from "../../guard/parts";
import type { SpokenLine } from "../../text/spoken/en";
import type { Speech } from "../../ui/speech";
import { DOG_NAMES, dogPlaces } from "../dogWalkers";
import { YELL_RANGE, type DriverCue } from "../drivers";
import type { WalkGraph } from "../graph";
import type { LayerLife, LayerStep } from "../index";
import { pedestrianPose, pedestrianState } from "../pedestrians";
import type { People } from "../scene";
import type { NpcEvent } from "../simulation";
import { DOG_DISTANCE, createDogMesh } from "./dogModel";
import { createDogs } from "./dogs";
import { createIncidents, damageOf, type Incident } from "./incidents";
import { STREET_LINES } from "./lines";
import { createLongBubbles, type LongCanvas } from "./longBubbles";
import { createNearMisses, type Passer, type XZ } from "./nearMiss";
import { createSmokeBreak } from "./smokeBreak";
import { ROUNDING } from "./startRules";
import { createVoices, type Pool, type Wish } from "./voices";
import { createWitnesses, type Bystander } from "./witness";

/** What the life of the streets needs of the game. */
export interface LifeWorld {
  readonly walk: WalkGraph;
  readonly heightAt: (x: number, z: number) => number;
  readonly insideFootprint: (x: number, z: number) => boolean;
  readonly player: () => XZ;
  /** The player sits at the wheel of a vehicle. */
  readonly drives: () => boolean;
  /** Nobody speaks to the player now: an arrest, a house, or high above the street. */
  readonly quiet: () => boolean;
  /** What stands near the player, beside the cars of the traffic: parked cars, the own one, the police. */
  readonly bodies: () => readonly Box[];
  readonly speech: Speech;
  readonly talk: (at: XZ, manner: "talk" | "mutter" | "smoke") => void;
  /** What sounds of a line ends now. */
  readonly hush: () => void;
  readonly click: (at: XZ, flame: boolean) => void;
}

export interface LifeOptions {
  /** The guard of this part: the drivers ask in the middle of a step of the people. */
  readonly guard: Pick<Part, "run">;
  readonly seed: number;
  /** `?smoke=1`: each driver smokes, to look at the scene. */
  readonly smoke: boolean;
  readonly canvas: LongCanvas;
}

/** A small crowd is that of low quality: its dogs are drawn up to this distance (m). */
const SMALL_CROWD = 100;
const NEAR_DOGS = 80;
/** The tests can read so many of the last lines. */
const HEARD = 16;

/** What somebody has said, for the tests. */
interface Heard {
  readonly speaker: number;
  /** The words as they sound, German or Polish. */
  readonly line: string;
  readonly manner: Wish["manner"];
  /** Simulated seconds. */
  readonly time: number;
}

/** Everything that is made for one layer. `dispose` takes it away and frees it. */
export function createLife(layer: People, world: LifeWorld, options: LifeOptions) {
  const { simulation, fenceBetween } = layer;
  const { seed } = options;
  const incidents = createIncidents();
  const nearMisses = createNearMisses();
  const witnesses = createWitnesses();
  const bubbles = createLongBubbles(options.canvas);
  const heard: Heard[] = [];
  /** The near misses of which somebody speaks. */
  const asked = new WeakSet<Incident>();
  /** The last event of the layer that was there. */
  let last: NpcEvent | undefined = simulation.events.at(-1);

  const personOf = (id: number) => simulation.pedestrians.find((one) => one.id === id);
  function placeOf(id: number): XZ | undefined {
    const person = personOf(id);
    return person && pedestrianPose(world.walk, person);
  }
  /** The place of somebody; who is gone was last there. */
  function follow(place: () => XZ | undefined, first: XZ): () => XZ {
    let at = first;
    return () => (at = place() ?? at);
  }

  const voices = createVoices(seed, STREET_LINES, {
    say(line, polish, seconds, wish) {
      const { at, manner, pool, speaker } = wish;
      const words = polish ? line.pl : line.de;
      const quiet = manner === "thought";
      const feet = () => {
        const { x, z } = at();
        return { x, y: world.heightAt(x, z), z };
      };
      bubbles.say(words, { seconds, at: feet, quiet });
      // The line of the cigarette always has its subtitle (CR-08). Each German line of the street has
      // one in every language (tests/unit/text/spoken.test.ts).
      const spoken = pool === "S" ? undefined : words;
      world.speech.say(line.de as SpokenLine, at(), { seconds, spoken });
      world.talk(at(), pool === "S" ? "smoke" : quiet ? "mutter" : "talk");
      // A witness who had to wait for the floor still stands there while they speak.
      if (manner === "witness") simulation.scold(speaker);
      heard.push({ speaker, line: words, manner, time: simulation.time });
      if (heard.length > HEARD) heard.shift();
    },
    hush() {
      bubbles.hush();
      world.speech.hush();
      world.hush();
    },
  });

  const smoke = createSmokeBreak({
    seed,
    always: options.smoke,
    drivers: simulation.aftermath,
    heightAt: world.heightAt,
    say(driver, about) {
      const { id: speaker } = driver;
      voices.ask({ manner: "smoke", pool: "S", speaker, at: () => driver, about });
    },
    click: world.click,
  });

  const dogs = fenceBetween && {
    pack: createDogs(world.walk),
    picture: createDogMesh(dogPlaces(layer.most)),
    fenceBetween,
  };

  /** A driver begins to say something. True when they say a long line in place of their short one. */
  function hear(cue: DriverCue): boolean {
    const { kind, driver, again, rear } = cue;
    if (world.quiet()) return false;
    const player = world.player();
    if (smoke.look(cue, player)) {
      incidents.crash(cue, simulation.time);
      return true;
    }
    const far = Math.hypot(driver.x - player.x, driver.z - player.z) > YELL_RANGE;
    // A grumble does not wait for the floor: then they keep their short line.
    if (far || (kind === "aside" && !voices.free)) return false;
    const about = incidents.crash(cue, simulation.time);
    const crash: Pool = again ? "A" : rear ? "R" : "C";
    const [manner, pool] = (
      {
        yell: ["yell", crash],
        look: ["dent", "T"],
        aside: ["grumble", "C"],
      } as const
    )[kind];
    voices.ask({ manner, pool, speaker: driver.id, at: () => driver, about });
    return true;
  }

  /** The people whom the player's vehicle has narrowly missed, and what they mutter about it. */
  function watchMisses({ view }: LayerStep) {
    const { length, width } = view.vehicle ?? redHatchback;
    const { time, events } = simulation;
    const vehicle: Passer | undefined =
      view.car && world.drives()
        ? { ...view.car, halfLength: length / 2, halfWidth: width / 2 }
        : undefined;
    const from = last ? events.lastIndexOf(last) + 1 : 0;
    last = events.at(-1);
    for (const { kind, id, by, time: at } of events.slice(from))
      if (vehicle && kind === "flee") nearMisses.jumped(id, by, vehicle, at);
    for (const miss of nearMisses.step(time, vehicle, placeOf)) incidents.nearMiss(miss, time);
    for (const incident of incidents.all) {
      const { kind, who, due, again } = incident;
      if (kind !== "nearMiss" || asked.has(incident) || time < due - ROUNDING) continue;
      asked.add(incident);
      const speaker = who as number;
      const walksDog = (personOf(speaker)?.dog ?? 0) > 0;
      const pool = again ? "A" : walksDog ? "D" : "M";
      const at = follow(() => placeOf(speaker), { x: incident.x, z: incident.z });
      voices.ask({ manner: "thought", pool, speaker, at, about: incident });
    }
  }

  const bystanders = (): Bystander[] =>
    simulation.pedestrians.map((person) => {
      const { x, z, heading } = pedestrianPose(world.walk, person);
      return { id: person.id, x, z, heading, state: pedestrianState(world.walk, person) };
    });

  function stepDogs({ seconds, view, eye, frustum, canSee, clear }: LayerStep) {
    if (!dogs) return;
    const { pack, picture } = dogs;
    pack.step(seconds, simulation.pedestrians, {
      insideFootprint: world.insideFootprint,
      fenceBetween: dogs.fenceBetween,
      boxes: [
        ...simulation.carBoxes(),
        ...simulation.wreckBoxes(),
        ...(view.lying ?? []),
        ...world.bodies(),
      ],
      eye,
      canSee,
    });
    const distance = layer.most <= SMALL_CROWD ? NEAR_DOGS : DOG_DISTANCE;
    picture.update(pack.all, world.heightAt, eye, frustum, distance, clear);
  }

  const { guard } = options;
  const deafen = simulation.listen((cue) => guard.run(() => hear(cue), false));
  const release = layer.protection.protect(voices.holds);

  return {
    /** What it draws; whoever adds it compiles the shaders first (REQ-073). */
    meshes: [
      bubbles.mesh,
      smoke.mesh,
      ...(dogs ? [dogs.picture.mesh] : []),
    ] as readonly InstancedMesh[],
    step(now: LayerStep) {
      watchMisses(now);
      voices.step(now.seconds, world.quiet());
      bubbles.step(now.seconds, now.layout);
      smoke.step(now.seconds);
      // Whoever smokes right before the camera of a scene is not drawn (REQ-061).
      const { x, z } = smoke.mesh.position;
      if (Math.hypot(x - now.eye.x, z - now.eye.z) < now.clear) smoke.mesh.visible = false;
      stepDogs(now);
    },
    harm({ kind, x, z, by }: Parameters<LayerLife["harm"]>[0]) {
      if (world.quiet()) return;
      const { time } = simulation;
      const about = incidents.harm({ what: damageOf(kind), x, z, by }, time);
      const witness = witnesses.find(about, time, bystanders(), world.insideFootprint);
      if (!witness) return;
      const { id: speaker } = witness;
      simulation.scold(speaker);
      const at = follow(() => placeOf(speaker), witness);
      voices.ask({ manner: "witness", pool: "W", speaker, at, about });
    },
    /** For the tests. */
    get states() {
      return {
        dogs: (dogs?.pack.all ?? []).map(({ id, breed, state, x, z, shown }) => ({
          ...{ id, state, x, z, shown },
          breed: DOG_NAMES[breed],
        })),
        incidents: incidents.all.map((one) => ({ ...one })),
        heard: [...heard],
        /** The words in the long bubbles now. */
        bubbles: bubbles.texts,
        /** The cigarette shows. */
        smoke: smoke.mesh.visible,
      };
    },
    dispose() {
      deafen();
      release();
      world.speech.hush();
      world.hush();
      bubbles.dispose();
      smoke.dispose();
      dogs?.picture.dispose();
    },
  };
}

export type Life = ReturnType<typeof createLife>;
export type LifeStates = Life["states"];
