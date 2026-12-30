// SPDX-License-Identifier: GPL-3.0-or-later
// A page with a storage and a keyboard for the tests of the keys (REQ-106).
import { KEYS_STORAGE_KEY, type KeyPage } from "../../../src/input/keyStore";

interface PageOptions {
  /** What is saved. */
  readonly text?: string;
  readonly blocked?: boolean;
  readonly full?: boolean;
  readonly language?: string;
  /** What the browser says about the keyboard; without it, it says nothing. */
  readonly layout?: ReadonlyMap<string, string> | Error;
}

export function keyPage({ text, blocked, full, language = "en", layout }: PageOptions = {}) {
  const values = new Map(text === undefined ? [] : [[KEYS_STORAGE_KEY, text]]);
  const getLayoutMap = () =>
    layout instanceof Error
      ? Promise.reject(layout)
      : Promise.resolve(layout ?? new Map<string, string>());
  const page: KeyPage = {
    get localStorage() {
      if (blocked) throw new Error("blocked");
      return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (full) throw new Error("full");
          values.set(key, value);
        },
      };
    },
    navigator: { language, ...(layout && { keyboard: { getLayoutMap } }) },
  };
  return Object.assign(page, { values });
}
