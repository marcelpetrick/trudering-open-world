// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The licence texts that the build ships beside the game (REQ-009). The MIT and the ISC licence ask
 * for their text and the copyright line in every copy, and the minified code has neither. vite.config.ts writes the
 * files from the installed packages, so they always fit the version that ships. three.js also holds
 * copies of small libraries without their texts; those are in src/ui/licences. The Creative Commons
 * licences ask for the address of their text only.
 */

/** Beside index.html, so the links also work in the zip of a release. */
export const NOTICES_FILE = "THIRD-PARTY-NOTICES.txt";
export const LICENCE_FILE = "LICENSE.txt";

export interface Notice {
  readonly name: string;
  readonly version?: string;
  readonly url: string;
  readonly licence: string;
}

/** One text with the licence of each library; a licence without its copyright line stops the build. */
export function noticesText(notices: readonly Notice[]): string {
  const parts = notices.map(({ name, version, url, licence }) => {
    if (
      !/copyright/i.test(licence) ||
      !/permission (is hereby granted|to use, copy)|creativecommons\.org\/licenses\//i.test(licence)
    )
      throw new Error(`The licence text of ${name} is not complete`);
    return `${name}${version ? ` ${version}` : ""}\n${url}\n\n${licence.trim()}\n`;
  });
  const intro =
    "Trudering Open World contains code of these libraries. The map data, pictures and sounds are\n" +
    'listed in the game under "Sources".\n';
  return [intro, ...parts].join(`\n${"-".repeat(80)}\n\n`);
}
