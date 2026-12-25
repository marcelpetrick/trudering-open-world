// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: what happens when a file of the game is missing, cut short or broken. The game cannot
 * start without a needed file and says which one; every other file has a simpler replacement.
 */
import { messageOf } from "./parts";

/** A file that the game needs did not load. */
export class NeededFileError extends Error {
  constructor(what: string, cause: unknown) {
    super(`${what} did not load: ${messageOf(cause)}`, { cause });
    this.name = "NeededFileError";
    this.what = what;
  }
  readonly what: string;
}

/** Loads and reads a file that the game needs; `what` is a name that a player understands. */
export async function needed<T>(what: string, load: () => T | Promise<T>): Promise<T> {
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
  if (error instanceof NeededFileError) {
    return `The game cannot start. ${error.what} did not load. Check the connection, then load again.`;
  }
  if (/webgl/i.test(messageOf(error))) {
    return "The game cannot start. This browser gives no 3D picture (WebGL 2). Switch on hardware acceleration or use another browser, then load again.";
  }
  return "The game cannot start because of an error. Load again.";
}
