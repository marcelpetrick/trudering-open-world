// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: an error in an optional part of the game (people, police, crows, sound, maps, ...) stays
 * in that part. The error is logged once with the name of the part and counted for the tests. The
 * part starts again, at most RESTARTS times, and then goes off; the frame goes on. The core
 * (walking, driving, the ground, the picture) has no guard: its errors must be seen.
 */

/** So often a part starts again in one session. */
export const RESTARTS = 2;

/** What the tests read: every browser test expects none. */
export interface Caught {
  readonly part: string;
  /** The first error. */
  readonly message: string;
  count: number;
}

export interface PartOptions {
  /** Takes the part out of the game: out of the scene, off the page and out of the frame. */
  readonly off: () => void;
  /** Makes a new one after `off`; a part without it stays off. */
  readonly restart?: () => void;
}

type Method = (...values: never[]) => unknown;
/** The methods that return something: each needs an answer for the time after an error. */
type Asked<T> = {
  [K in keyof T]-?: T[K] extends Method
    ? [ReturnType<T[K]>] extends [ReturnType<() => void>]
      ? never
      : K
    : never;
}[keyof T];
export type Answers<T> = Readonly<Pick<T, Asked<T>>>;

export interface Part {
  readonly on: boolean;
  /** Runs a piece of the part; after an error, and once the part is off, the result is `instead`. */
  run<R>(work: () => R, instead: R): R;
  /**
   * The same object with a guard round each of its methods. After an error of the part this object
   * does nothing more and only gives the answers; a restart makes a new one. Values and getters stay
   * as they are.
   */
  wrap<T extends object>(target: T, answers: Answers<T>): T;
  /** Takes an error that came from elsewhere, such as a promise. */
  fail(error: unknown): void;
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function createParts(log: (text: string, error: unknown) => void) {
  const caught: Caught[] = [];

  /** True for the first error of the part. */
  function count(part: string, error: unknown): boolean {
    const known = caught.find((one) => one.part === part);
    if (known) known.count++;
    else caught.push({ part, message: messageOf(error), count: 1 });
    return !known;
  }
  function note(part: string, error: unknown) {
    if (count(part, error)) log(`An error in the part "${part}"; the game goes on.`, error);
  }

  /** The parts that a test breaks; see breakNext. */
  const broken = new Set<string>();
  function trip(name: string) {
    if (broken.delete(name)) throw new Error("broken on purpose");
  }

  return {
    caught: caught as readonly Readonly<Caught>[],
    count,
    note,
    /** For the tests: the next piece of work of this part throws. */
    breakNext: (name: string) => void broken.add(name),
    part(name: string, { off, restart }: PartOptions): Part {
      let on = true;
      let restarts = 0;
      /** Counts the lives of the part: an object of an earlier life does nothing more. */
      let life = 0;

      /** Runs a step of the switching itself; an error there leaves the part off. */
      function safely(step: () => void) {
        try {
          step();
        } catch (error) {
          on = false;
          note(name, error);
        }
      }
      function fail(error: unknown) {
        note(name, error);
        life++;
        const again = restart !== undefined && restarts < RESTARTS;
        // While it is switched, nothing asks the part.
        on = false;
        safely(off);
        if (!again) return;
        restarts++;
        on = true;
        safely(restart);
      }
      /** The part may have started again since the work began; its new life goes on. */
      function failed(error: unknown, born: number) {
        if (life === born) fail(error);
        else note(name, error);
      }
      return {
        get on() {
          return on;
        },
        run(work, instead) {
          if (!on) return instead;
          const born = life;
          try {
            trip(name);
            return work();
          } catch (error) {
            failed(error, born);
            return instead;
          }
        },
        wrap(target, answers) {
          const born = life;
          const guarded = Object.create(target) as typeof target;
          for (const key of Object.keys(target) as (keyof typeof target)[]) {
            if (Object.getOwnPropertyDescriptor(target, key)?.get) continue;
            const method = target[key] as unknown;
            if (typeof method !== "function") continue;
            const work = method as (...values: unknown[]) => unknown;
            const answer = (answers as Partial<Record<PropertyKey, typeof work>>)[key];
            const guard = (...values: unknown[]): unknown => {
              if (!on || life !== born) return answer?.(...values);
              try {
                trip(name);
                return work(...values);
              } catch (error) {
                failed(error, born);
                return answer?.(...values);
              }
            };
            Object.defineProperty(guarded, key, { value: guard, enumerable: true });
          }
          return guarded;
        },
        fail,
      };
    },
  };
}

export type Parts = ReturnType<typeof createParts>;
