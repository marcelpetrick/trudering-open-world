// SPDX-License-Identifier: GPL-3.0-or-later
// The odometer of the speedometer (REQ-064, A-63): the distance driven in all vehicles together,
// kept in the browser, and the trip of this visit. Pure: the browser storage is passed in.

/** Whole metres as decimal digits. */
export const ODOMETER_STORAGE_KEY = "trudering-open-world.odometer";
/** The total is stored each time that it reaches a new 100 m, the last digit of the display. */
const TENTH = 100;

export interface Odometer {
  /** In metres. */
  readonly total: number;
  readonly trip: number;
  /** Adds a driven distance in metres. */
  drive(metres: number): void;
  /** Stores what is not stored yet; call it when the page closes. */
  save(): void;
}

/** The text of a distance in metres: kilometres with one decimal, not rounded up. */
export function kilometres(metres: number): string {
  return (Math.floor(metres / TENTH) / 10).toFixed(1);
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createOdometer(storage: () => Pick<Storage, "getItem" | "setItem">): Odometer {
  /** The stored metres; 0 for a missing or broken value and a blocked storage. */
  const read = () => {
    try {
      const text = storage().getItem(ODOMETER_STORAGE_KEY) ?? "";
      return /^\d{1,10}$/.test(text) ? Number(text) : 0;
    } catch {
      return 0;
    }
  };
  let saved = read();
  let fresh = 0;
  let trip = 0;

  function save() {
    if (fresh === 0) return;
    // Another window may have driven in the meantime.
    saved = Math.max(read(), saved) + fresh;
    fresh = 0;
    try {
      storage().setItem(ODOMETER_STORAGE_KEY, String(Math.floor(saved)));
    } catch {
      // Blocked or full storage: the total counts on until the page closes.
    }
  }

  return {
    get total() {
      return saved + fresh;
    },
    get trip() {
      return trip;
    },
    drive(metres) {
      const before = Math.floor((saved + fresh) / TENTH);
      fresh += metres;
      trip += metres;
      if (Math.floor((saved + fresh) / TENTH) > before) save();
    },
    save,
  };
}
