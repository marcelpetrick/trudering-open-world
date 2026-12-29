// SPDX-License-Identifier: GPL-3.0-or-later
// The part of the recorded runs that runs in the page (REQ-104). Playwright sends the function as
// text, so it uses only its own names.
import type { RecordedRun, RunAction } from "./recordedRuns.ts";
import type { Still } from "./recordedText.ts";

export interface RunOptions extends Pick<RecordedRun, "steps" | "events"> {
  /** Steps in a picture. */
  readonly per: 1 | 2;
  /** So many steps lie between two stills. */
  readonly every: number;
}

export interface PlayedRun {
  readonly stills: readonly Still[];
  /** Milliseconds of the loop, on the clock of the computer. */
  readonly ms: number;
}

/**
 * Plays a run in one go: no worker, file or timer of the page comes in between, and every clock of the
 * page shows the time of the game. The page has installMeter (pageDriver.ts) and does not draw, so no
 * picture is left out because the last one is not finished.
 */
export async function playRun({ steps, events, per, every }: RunOptions): Promise<PlayedRun> {
  const game = window.__game;
  const profile = game?.profile;
  if (!game || !profile) throw new Error("The page has no profiling hooks.");
  const { __teleport: put } = window as unknown as {
    readonly __teleport: (who: string, x: number, z: number, heading: number, v?: number) => void;
  };
  /** Later than any time that the page has seen while it loaded (ms). */
  let clock = 1e7;

  function key(type: "down" | "up", code: string) {
    const event = new KeyboardEvent(`key${type}`, { code, bubbles: true, cancelable: true });
    // A short press of S calls the car, and the time of a real event is that of the computer.
    Object.defineProperty(event, "timeStamp", { value: clock });
    window.dispatchEvent(event);
  }
  function act(action: RunAction) {
    if (action.do === "put") {
      put(action.who, action.x, action.z, action.heading, action.speed);
    } else if (action.do === "fourHits") {
      const { x, z, heading } = (game as NonNullable<typeof game>).car;
      const normal = [-Math.sin(heading), -Math.cos(heading)];
      for (const id of [90_001, 90_002, 90_003, 90_004]) {
        const detail = { kind: "car", id, point: [x, z], normal, impactSpeed: 1.6 };
        window.dispatchEvent(new CustomEvent("traffic-crash", { detail }));
      }
    } else {
      if (action.do !== "up") key("down", action.code);
      if (action.do !== "down") key("up", action.code);
    }
  }
  /** Everything that the game counts with, and nothing that only the picture needs. */
  function read(): Record<string, unknown> {
    const { mode, cats, car, police, race, bikes, npc, orbit, camera, posts, broken, missions } =
      game as NonNullable<typeof game>;
    const { walker, session, police: patrols, random } = profile?.exact() ?? {};
    const { car: pose, ...rest } = session as Record<string, unknown>;
    const { vehicle, taken, siren, explosions, respawns } = car;
    const { cars: traffic, pedestrians: people, wrecks, drivers } = npc?.states ?? {};
    const state = {
      ...{ mode, walker, car: pose, ...rest },
      own: { vehicle, taken, siren, explosions, respawns },
      ...{ traffic, people, wrecks, drivers, street: npc?.street, police: patrols },
      chase: {
        ...{ phase: police?.phase, hits: police?.hits, arrest: police?.arrest },
        ...{ incidents: police?.incidents, wanted: police?.wanted, slots: police?.slots },
      },
      ...{
        broken: broken.things,
        trees: broken.trees,
        parked: broken.parked,
        posts: posts.knocked,
      },
      ...{ race, bikes: bikes && { riding: bikes.riding, moved: bikes.moved, at: bikes.places } },
      ...{ take: game?.take, edge: game?.edge, inside: game?.inside?.phase, riders: game?.riders },
      ...{ cats, wildlife: game?.wildlife?.animals, plane: game?.plane, chute: game?.chute },
      ...{ errand: missions, orbit, camera: { eye: camera.eye, fov: camera.fov }, random },
    };
    const text = JSON.stringify(state, (_name, value: unknown) => {
      if (value instanceof Map) return [...(value as Map<unknown, unknown>)];
      return typeof value === "number" && !Number.isFinite(value) ? String(value) : value;
    });
    return JSON.parse(text) as Record<string, unknown>;
  }
  function healthy() {
    const { caught = [], missing = [], errors = NaN, losses = NaN } = window.__guard ?? {};
    if (caught.length + missing.length + errors + losses === 0) return;
    throw new Error(`The game has an error: ${JSON.stringify(window.__guard)}`);
  }

  await profile.settle();
  const frame = profile.frames(clock);
  // What loads late begins after the first picture. Time stands still until all of it is there.
  for (let picture = 0; picture < 3; picture++) frame(clock);
  const real = { now: () => performance.now(), random: Math.random, date: Date.now };
  const until = real.now() + 60_000;
  while (game.loading !== 0 || !game.race?.ready) {
    if (real.now() > until) throw new Error("The late parts of the game do not load.");
    await new Promise((done) => setTimeout(done, 5));
  }
  healthy();

  const started = real.now();
  // The game asks these clocks for the end of a search or of a notice, and never for a step.
  Object.defineProperty(performance, "now", { value: () => clock, configurable: true });
  Date.now = () => clock;
  let seed = 1;
  Math.random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  try {
    const first = game.ticks;
    const stills: Still[] = [{ step: 0, state: read() }];
    const waiting = [...events];
    // A little more than the steps need, so that rounding never leaves a picture without one.
    const length = (1000 / 60) * per * (1 + 1e-9);
    for (let step = 0; step < steps; step += per) {
      while (waiting[0] && waiting[0].at <= step) act(waiting.shift() as RunAction);
      const { frames } = game.drawn;
      clock += length;
      frame(clock);
      const done = step + per;
      if (game.ticks - first !== done || game.drawn.frames !== frames + 1) {
        throw new Error(
          `The picture at step ${step} has ${game.ticks - first - step} steps in place of ${per}.`,
        );
      }
      if (done % every === 0) stills.push({ step: done, state: read() });
    }
    healthy();
    // The own property goes, and the clock of the computer is there again.
    Reflect.deleteProperty(performance, "now");
    return { stills, ms: real.now() - started };
  } finally {
    Reflect.deleteProperty(performance, "now");
    Object.assign(Date, { now: real.date });
    Object.assign(Math, { random: real.random });
  }
}
