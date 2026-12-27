// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: what happens when a file of the game is missing, cut short or broken. The game cannot
 * start without a needed file and says which one; every other file has a simpler replacement.
 */
import { say, type Texts } from "../text/language";
import { messageOf } from "./parts";

/** The files that the game needs; the player reads which one is missing. */
export type NeededFile = keyof Texts["guard"]["needed"];

/** A file that the game needs did not load. */
export class NeededFileError extends Error {
  constructor(what: NeededFile, cause: unknown) {
    super(`The needed file "${what}" did not load: ${messageOf(cause)}`, { cause });
    this.name = "NeededFileError";
    this.what = what;
  }
  readonly what: NeededFile;
}

/** Loads and reads a file that the game needs. */
export async function needed<T>(what: NeededFile, load: () => T | Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    throw new NeededFileError(what, error);
  }
}

/** Loads and reads a file that the game can do without; a problem gives a warning and `instead`. */
export async function optional<T, R>(
  what: string,
  load: () => T | Promise<T>,
  instead: R,
  warn: (text: string) => void,
): Promise<T | R> {
  try {
    return await load();
  } catch (error) {
    warn(`${what} did not load; the game starts without: ${messageOf(error)}`);
    return instead;
  }
}

/** What the player reads when the game cannot start. */
export function startProblem(error: unknown): string {
  const texts = say().guard;
  if (error instanceof NeededFileError) return texts.needed[error.what];
  return /webgl/i.test(messageOf(error)) ? texts.noPicture : texts.failed;
}
