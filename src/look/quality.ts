// SPDX-License-Identifier: GPL-3.0-or-later

/** The two settings a player can choose. */
export type QualitySetting = "low" | "high";

/**
 * The quality setting: `?quality=low|high` in the page address first, then the stored
 * choice, then high on desktop and low on devices with only a coarse (touch) pointer or a
 * software renderer (no graphics card).
 */
export function pickQuality(
  search: string,
  stored: string | null,
  coarsePointerOnly: boolean,
  softwareRenderer: boolean,
): QualitySetting {
  const asked = new URLSearchParams(search).get("quality");
  for (const choice of [asked, stored]) {
    if (choice === "low" || choice === "high") return choice;
  }
  return coarsePointerOnly || softwareRenderer ? "low" : "high";
}
