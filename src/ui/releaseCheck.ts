// SPDX-License-Identifier: GPL-3.0-or-later
// Checks of the release list (REQ-055) for vite.config.ts and the unit tests; not in the page.
import type { Release } from "./releases";

const MAX_BULLETS = 5;
const MAX_CHARACTERS = 90;
/** REQ-084: from this version on, a release has its bullets in these languages too. */
const FIRST_IN_ALL = "0.33.0";
const OTHERS = { hr: "Croatian (hr)", zh: "Chinese (zh)", de: "German (de)" } as const;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** True for a UTC time such as 2026-12-22T14:49:32Z that exists in the calendar. */
function isUtcTime(text: string): boolean {
  const time = Date.parse(text);
  // Date.parse turns 30 February into 2 March, so compare the text again.
  return (
    UTC_TIME.test(text) &&
    !Number.isNaN(time) &&
    new Date(time).toISOString() === text.replace("Z", ".000Z")
  );
}

const byNumber = new Intl.Collator("en", { numeric: true });

/** True if version a is older than version b; 0.9.0 is older than 0.10.0. */
const isOlder = (a: string, b: string) => byNumber.compare(a, b) < 0;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** What is missing in the other languages. */
function languageProblems({ version, changes, texts }: Release): string[] {
  if (!VERSION.test(version) || isOlder(version, FIRST_IN_ALL)) return [];
  return Object.entries(OTHERS).flatMap(([language, name]) => {
    const own = texts?.[language as keyof typeof OTHERS] ?? [];
    if (own.length === 0) return [`v${version} has no bullets in ${name}`];
    if (own.length !== changes.length)
      return [`v${version} has ${own.length} bullets in ${name}, but ${changes.length} in English`];
    return own
      .filter((change) => changes.includes(change))
      .map((change) => `v${version} has an English bullet in ${name}: ${change}`);
  });
}

function entryProblems(release: Release): string[] {
  const { version, released, changes, texts } = release;
  const problems = languageProblems(release);
  if (!VERSION.test(version)) problems.push(`v${version} is not a version`);
  if (changes.length < 1 || changes.length > MAX_BULLETS) {
    problems.push(`v${version} has ${changes.length} bullets, not 1 to ${MAX_BULLETS}`);
  }
  for (const change of [changes, ...Object.values(texts ?? {})].flat()) {
    const length = [...graphemes.segment(change.trim())].length;
    if (length < 1 || length > MAX_CHARACTERS) {
      problems.push(
        `v${version} has a bullet with ${length} characters, not 1 to ${MAX_CHARACTERS}`,
      );
    }
    if (/\b(?:REQ|D|A)-\d+/.test(change)) {
      problems.push(`v${version} names a requirement or decision in a bullet`);
    }
  }
  if (released !== undefined && !isUtcTime(released)) {
    problems.push(`v${version} has a wrong time: ${released}`);
  }
  return problems;
}

/** What is wrong with the release list, for the version in the VERSION file; empty if nothing. */
export function releaseProblems(releases: readonly Release[], version: string): string[] {
  const problems = releases.flatMap(entryProblems);
  if (version.endsWith(".0") && !releases.some((release) => release.version === version)) {
    problems.push(`v${version} is a release without an entry`);
  }
  releases.forEach((release, index) => {
    const above = releases[index - 1];
    if (!above) return;
    if (!isOlder(release.version, above.version)) {
      problems.push(`v${release.version} stands below v${above.version}, but is not older`);
    }
    if (release.released === undefined) {
      problems.push(`v${release.version} has no time; only the newest entry may lack it`);
    } else if (above.released !== undefined && release.released >= above.released) {
      problems.push(
        `v${release.version} has a time that is not before the one of v${above.version}`,
      );
    }
  });
  return problems;
}

/** A wrong release entry throws, which stops the build: also one without all languages (REQ-084). */
export function requireEntries(releases: readonly Release[]): void {
  const problems = releases.flatMap(entryProblems);
  if (problems.length > 0) throw new Error(problems.join("\n"));
}

/**
 * The time of the release build from the environment variable RELEASE_TIME; null if it is not
 * set, as in every other build. A wrong value throws, which stops the build.
 */
export function buildReleaseTime(
  raw: string | undefined,
  releases: readonly Release[],
): string | null {
  if (raw === undefined) return null;
  if (!isUtcTime(raw)) {
    throw new Error(
      `RELEASE_TIME must be a UTC time such as 2026-12-22T14:49:32Z, not ${JSON.stringify(raw)}`,
    );
  }
  const last = releases.find(({ released }) => released !== undefined)?.released;
  if (last !== undefined && raw <= last) {
    throw new Error(`RELEASE_TIME ${raw} is not after the last release, ${last}`);
  }
  return raw;
}
