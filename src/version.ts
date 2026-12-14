// SPDX-License-Identifier: GPL-3.0-or-later
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

/** Turns the raw VERSION text into the label shown in the HUD, for example "v0.2.0". */
export function formatVersion(raw: string): string {
  const value = raw.trim();
  return SEMVER.test(value) ? `v${value}` : "v?";
}

/** The HUD line: game name, version and, once the first frame is drawn, "ready". */
export function hudText(raw: string, ready: boolean): string {
  const base = `Trudering open world ${formatVersion(raw)}`;
  return ready ? `${base} · ready` : base;
}
