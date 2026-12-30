// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-045, REQ-080: what comes into the game after its first picture. The late parts load one after
 * the other, each in an idle turn of its own, so that they do not all stop the page at once. Their
 * meshes join the scene when their shaders are built.
 */
import type { Object3D } from "three";
import { whenIdle } from "../guard/later";

/** So long at most the next part waits for one that does not come to an end (ms). */
export const MOST_WAIT = 10_000;

export interface LateQueue {
  /** Loads a part in an idle turn after the first picture; `name` is for the message of an error. */
  add(name: string, load: () => unknown): void;
}

export function createLateQueue(
  page: Parameters<typeof whenIdle>[0],
  failed: (name: string, error: unknown) => void,
) {
  const waiting: { readonly name: string; readonly load: () => unknown }[] = [];
  let started = false;
  let busy = false;
  /** Shaders in the making. */
  let builds = 0;
  /** Works beside the game. */
  let works = 0;

  async function attempt({ name, load }: (typeof waiting)[number]) {
    try {
      await load();
    } catch (error) {
      failed(name, error);
    }
  }
  function next() {
    const part = started && !busy ? waiting.shift() : undefined;
    if (!part) return;
    busy = true;
    whenIdle(page, () => {
      const enough = new Promise<void>((done) => page.setTimeout(done, MOST_WAIT));
      void Promise.race([attempt(part), enough]).then(() => {
        busy = false;
        next();
      });
    });
  }
  const left = () => waiting.length + Number(busy) + builds;
  return {
    /** How much is still loading, without the works beside the game. */
    get left() {
      return left();
    },
    /** How much of the game is still to come; 0 when all of it is there. */
    get toCome() {
      return left() + works;
    },
    /** Long work in short idle turns: neither the next part nor the game waits for it. */
    async beside(name: string, load: () => Promise<unknown>): Promise<void> {
      works++;
      await attempt({ name, load });
      works--;
    },
    /** Counts this work until it ends. */
    async during<Result>(work: Promise<Result>): Promise<Result> {
      builds++;
      try {
        return await work;
      } finally {
        builds--;
      }
    },
    add(name, load) {
      waiting.push({ name, load });
      next();
    },
    /** The first picture is there. */
    start() {
      started = true;
      next();
    },
  } satisfies LateQueue & Record<string, unknown>;
}

/**
 * Adds a late mesh to the scene when its shaders are built; a shader that is new in the picture stops
 * the game. The result takes the mesh out, also before it has joined. Who made it frees it
 * (src/takeAway.ts).
 */
export function createJoin(
  scene: Pick<Object3D, "add" | "remove">,
  compile: (group: Object3D) => Promise<unknown>,
) {
  return (group: Object3D): (() => void) => {
    let wanted = true;
    const enter = () => {
      if (wanted) scene.add(group);
    };
    void compile(group).then(enter, enter);
    return () => {
      wanted = false;
      scene.remove(group);
    };
  };
}
