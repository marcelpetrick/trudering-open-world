// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the way to the race of two and back. The race always begins in a new city, so each way loads the
 * page anew: with `?race2` in the address, or with a word in the session storage that the menu and "Race
 * Again" leave there (twoPlayers.ts reads it).
 */
import { PARAMETER, WISH } from "./twoPlayers";

/** Loads the page anew: with the start screen of the race, or without the race. */
export function goTo(page: Window, race: boolean) {
  const address = new URL(page.location.href);
  address.searchParams.delete(PARAMETER);
  try {
    if (race) page.sessionStorage.setItem(WISH, "1");
  } catch {
    // Blocked storage: the address says it.
    address.searchParams.set(PARAMETER, "");
  }
  page.location.replace(address);
}
