// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-055: the list of releases stays complete, short and in order, and a wrong time of the
// release build stops the build.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildReleaseTime, releaseProblems, requireEntries } from "../../../src/ui/releaseCheck";
import { RELEASES, type Release } from "../../../src/ui/releases";

const VERSION = readFileSync(new URL("../../../VERSION", import.meta.url), "utf8").trim();

const NEXT: Release = { version: "0.10.0", changes: ["Two cats follow you."] };
const LAST: Release = {
  version: "0.9.0",
  released: "2026-12-16T12:47:06Z",
  changes: ["Real streets."],
};
const FIRST: Release = {
  version: "0.8.0",
  released: "2026-12-15T23:04:59Z",
  changes: ["Traffic."],
};
const GOOD = [NEXT, LAST, FIRST];

describe("the releases in the game (REQ-055)", () => {
  it("have an entry for VERSION, short bullets, and versions and times in order", () => {
    expect(releaseProblems(RELEASES, VERSION)).toEqual([]);
  });

  it("have no time in the future, which would stop the next release build", () => {
    const now = new Date().toISOString();
    expect(RELEASES.filter(({ released }) => released !== undefined && released > now)).toEqual([]);
  });

  it("start with v0.2.0 and leave out the three versions that were never published", () => {
    const versions = RELEASES.map(({ version }) => version);
    expect(versions.at(-1)).toBe("0.2.0");
    for (const version of ["0.6.0", "0.7.0", "0.9.0"]) expect(versions).not.toContain(version);
  });
});

describe("releaseProblems (REQ-055)", () => {
  it("accepts a good list; only the newest entry may lack a time", () => {
    expect(releaseProblems(GOOD, "0.10.0")).toEqual([]);
    expect(releaseProblems([LAST, FIRST], "0.9.0")).toEqual([]);
  });

  it("asks for an entry only when VERSION is a release", () => {
    expect(releaseProblems(GOOD, "0.11.0")).toEqual(["v0.11.0 is a release without an entry"]);
    expect(releaseProblems(GOOD, "0.10.7")).toEqual([]);
  });

  const cases: [string, Release[], string[]][] = [
    ["no bullets", [{ ...NEXT, changes: [] }, LAST], ["v0.10.0 has 0 bullets, not 1 to 5"]],
    [
      "six bullets",
      [{ ...NEXT, changes: ["a", "b", "c", "d", "e", "f"] }, LAST],
      ["v0.10.0 has 6 bullets, not 1 to 5"],
    ],
    [
      "a blank bullet",
      [{ ...NEXT, changes: [" "] }, LAST],
      ["v0.10.0 has a bullet with 0 characters, not 1 to 90"],
    ],
    [
      "a bullet that is too long",
      [{ ...NEXT, changes: ["x".repeat(91)] }, LAST],
      ["v0.10.0 has a bullet with 91 characters, not 1 to 90"],
    ],
    [
      "a requirement ID in a bullet",
      [{ ...NEXT, changes: ["Two cats (REQ-008)."] }, LAST],
      ["v0.10.0 names a requirement or decision in a bullet"],
    ],
    ["a version that is no version", [{ ...NEXT, version: "v1" }], ["vv1 is not a version"]],
    [
      "versions in the wrong order",
      [NEXT, FIRST, LAST],
      [
        "v0.9.0 stands below v0.8.0, but is not older",
        "v0.9.0 has a time that is not before the one of v0.8.0",
      ],
    ],
    [
      "the same version twice",
      [NEXT, { ...LAST, version: "0.10.0" }],
      ["v0.10.0 stands below v0.10.0, but is not older"],
    ],
    [
      "times in the wrong order",
      [{ ...NEXT, released: "2026-12-16T12:47:06Z" }, LAST],
      ["v0.9.0 has a time that is not before the one of v0.10.0"],
    ],
    [
      "an older entry without a time",
      [NEXT, { version: "0.9.0", changes: ["a"] }, FIRST],
      ["v0.9.0 has no time; only the newest entry may lack it"],
    ],
    [
      "a time that is not UTC",
      [{ ...NEXT, released: "2026-12-16T13:47:06+01:00" }],
      ["v0.10.0 has a wrong time: 2026-12-16T13:47:06+01:00"],
    ],
  ];
  it.each(cases)("finds %s", (_, releases, problems) => {
    expect(releaseProblems(releases, "0.10.1")).toEqual(problems);
  });

  it("counts characters as the player sees them", () => {
    // 90 families of seven code points each, and 90 letters with a combining accent.
    for (const seen of ["👨‍👩‍👧‍👦", "e\u0301"]) {
      expect(releaseProblems([{ ...NEXT, changes: [seen.repeat(90)] }], "0.10.0")).toEqual([]);
      expect(releaseProblems([{ ...NEXT, changes: [seen.repeat(91)] }], "0.10.0")).toHaveLength(1);
    }
  });
});

describe("the languages of a release (REQ-055, REQ-084)", () => {
  const texts = {
    hr: ["Dvije mačke te slijede."],
    zh: ["两只猫跟着你。"],
    de: ["Zwei Katzen folgen dir."],
  };
  const NEWEST: Release = { ...NEXT, version: "0.33.0", texts };
  const missing = (language: string) => `v0.33.0 has no bullets in ${language}`;

  it("asks for Croatian, Chinese and German from v0.33.0 on, and not before", () => {
    expect(releaseProblems([NEWEST, LAST], "0.33.0")).toEqual([]);
    expect(releaseProblems([{ ...NEXT, version: "0.32.0" }, LAST], "0.32.0")).toEqual([]);
    expect(releaseProblems([{ ...NEXT, version: "0.33.0" }, LAST], "0.33.0")).toEqual([
      missing("Croatian (hr)"),
      missing("Chinese (zh)"),
      missing("German (de)"),
    ]);
  });

  it("asks for as many bullets as in English, each short and in its own language", () => {
    const problems = (hr: readonly string[]) =>
      releaseProblems([{ ...NEWEST, texts: { ...texts, hr } }, LAST], "0.33.0");
    expect(problems([])).toEqual([missing("Croatian (hr)")]);
    expect(problems(["Jedna.", "Dvije."])).toEqual([
      "v0.33.0 has 2 bullets in Croatian (hr), but 1 in English",
    ]);
    expect(problems(["č".repeat(90)])).toEqual([]);
    expect(problems(["č".repeat(91)])).toEqual([
      "v0.33.0 has a bullet with 91 characters, not 1 to 90",
    ]);
    expect(problems([...NEXT.changes])).toEqual([
      "v0.33.0 has an English bullet in Croatian (hr): Two cats follow you.",
    ]);
  });

  it("stops the build when a language is missing, or a bullet is too long or too many", () => {
    expect(() => requireEntries([NEWEST, LAST])).not.toThrow();
    const build = (de: readonly string[], changes = NEWEST.changes) => {
      requireEntries([{ ...NEWEST, changes, texts: { ...texts, de } }, LAST]);
    };
    expect(() => build([])).toThrow(missing("German (de)"));
    expect(() => build(["ä".repeat(91)])).toThrow("a bullet with 91 characters, not 1 to 90");
    expect(() => build(texts.de, Array<string>(6).fill("Cats."))).toThrow("6 bullets, not 1 to 5");
  });
});

describe("buildReleaseTime (REQ-055)", () => {
  it("is null without the variable and passes a UTC time on", () => {
    expect(buildReleaseTime(undefined, GOOD)).toBeNull();
    expect(buildReleaseTime("2026-12-16T18:00:00Z", GOOD)).toBe("2026-12-16T18:00:00Z");
  });

  it.each([
    "",
    " ",
    "now",
    "2026-12-16",
    "2026-12-16T18:00:00",
    "2026-12-16T18:00:00+01:00",
    "2026-12-16T18:00:00.000Z",
    "2026-12-16T18:00:00Z\n",
    "2026-02-30T18:00:00Z",
    "2026-12-16T25:00:00Z",
  ])("stops the build for %j", (raw) => {
    expect(() => buildReleaseTime(raw, GOOD)).toThrow(
      `RELEASE_TIME must be a UTC time such as 2026-12-22T14:49:32Z, not ${JSON.stringify(raw)}`,
    );
  });

  it("stops the build for a time that is not after the last release", () => {
    for (const raw of ["2026-12-16T12:47:06Z", "1970-01-01T00:00:00Z"]) {
      expect(() => buildReleaseTime(raw, GOOD)).toThrow(
        `RELEASE_TIME ${raw} is not after the last release, 2026-12-16T12:47:06Z`,
      );
    }
    expect(buildReleaseTime("1970-01-01T00:00:00Z", [NEXT])).toBe("1970-01-01T00:00:00Z");
  });
});

describe("vite.config.ts (REQ-055)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function injected(time: string | undefined) {
    vi.stubEnv("RELEASE_TIME", time);
    vi.resetModules();
    const { default: config } = await import("../../../vite.config");
    return (config as { define: { __RELEASE_TIME__: string } }).define.__RELEASE_TIME__;
  }

  it("puts the time of the release build into the page, or null", async () => {
    expect(await injected("2100-01-01T00:00:00Z")).toBe('"2100-01-01T00:00:00Z"');
    expect(await injected(undefined)).toBe("null");
  });

  it("stops the build for a wrong time", async () => {
    await expect(injected("yesterday")).rejects.toThrow("RELEASE_TIME must be a UTC time");
    await expect(injected("")).rejects.toThrow("RELEASE_TIME must be a UTC time");
  });

  it("stops the build for a release without all languages (REQ-084)", async () => {
    vi.doMock("../../../src/ui/releases", () => ({ RELEASES: [{ ...NEXT, version: "0.40.0" }] }));
    try {
      await expect(injected(undefined)).rejects.toThrow("v0.40.0 has no bullets in Croatian (hr)");
    } finally {
      vi.doUnmock("../../../src/ui/releases");
    }
  });
});
