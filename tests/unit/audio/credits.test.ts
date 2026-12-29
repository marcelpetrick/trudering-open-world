// SPDX-License-Identifier: GPL-3.0-or-later
// CC BY 4.0 asks for the author, a link to the work, the licence and a note of the changes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  crowCredits,
  crowSounds,
  engineCredits,
  leverCredit,
  sirenCredit,
  smokeCredit,
} from "../../../src/audio/credits";
import { RECORDED } from "../../../src/audio/engineKinds";
import { collectSources } from "../../../src/ui/sources";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const LICENCE = "https://creativecommons.org/licenses/by/4.0/";

describe("the credit of the recorded siren (REQ-009, REQ-051)", () => {
  it("names the author, the work, the licence and the changes in the Sources dialog", () => {
    expect(sirenCredit).toEqual({
      file: "sounds/police-siren.wav",
      what: "Police siren",
      text: "WWS Policecarsiren by Work With Sounds / Konrad Gutkowski, changed: cut to a loop, mono, resampled",
      licence: "CC BY 4.0",
      url: "https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg",
      licenceUrl: LICENCE,
    });
    const { file, ...credit } = sirenCredit;
    expect(file).toBe("sounds/police-siren.wav");
    expect(collectSources({ attribution: [] })).toContainEqual(credit);
  });

  it("ships the sound with a licence file that says the same", () => {
    expect(read(`web/public/${sirenCredit.file}`).slice(0, 4)).toBe("RIFF");
    const note = read("web/public/sounds/police-siren.LICENSE.txt");
    for (const part of [
      "WWS Policecarsiren",
      "Work With Sounds / Konrad Gutkowski",
      sirenCredit.url,
      "CC BY 4.0",
      LICENCE,
      "cut to a loop, mono, resampled",
    ]) {
      expect(note).toContain(part);
    }
  });

  it("is credited in the README too, with links to the work and the licence", () => {
    const line = read("README.md")
      .split("\n")
      .find((text) => text.includes(`(${sirenCredit.url})`));
    expect(line).toContain("Work With Sounds / Konrad Gutkowski");
    expect(line).toContain(`[CC BY 4.0](${LICENCE})`);
    expect(line).toContain("cut to a loop, mono, resampled");
  });
});

describe("the credits of the recorded engines and levers (REQ-009, REQ-042)", () => {
  const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
  /** The files and the page of each credit, in the order of the credits. */
  const engines = [
    ["engine", "669622", ["engine-930"]],
    [
      "engine",
      "669623",
      ["engine-1800", "engine-2700", "engine-4050", "engine-5250", "engine-6250"],
    ],
    ["small-engine", "141240", ["small-engine-780", "small-engine-5700"]],
    ["sports-engine", "585215", ["sports-engine-1140"]],
    ["sports-engine", "496171", ["sports-engine-2800", "sports-engine-6900", "sports-release"]],
    ["diesel-engine", "819018", ["diesel-engine-850", "diesel-engine-4200"]],
    ["bus-engine", "831721", ["bus-engine-690", "bus-engine-1800"]],
  ] as const;
  const credits = [
    ...engineCredits.map((credit, i) => ({ credit, of: engines[i] })),
    {
      credit: leverCredit,
      of: ["levers", "opengameart", ["gear-shift-1", "gear-shift-4", "handbrake"]] as const,
    },
  ].map(({ credit, of }) => ({ credit, note: of?.[0], page: of?.[1], files: of?.[2] ?? [] }));

  it.each(credits)(
    "$credit.what: Sources, licence file, README and docs say the same",
    ({ credit, note, page, files }) => {
      const [work, rest] = credit.text.split(" by ") as [string, string];
      const [author, changes] = rest.split(", changed: ") as [string, string];
      expect(credit.licence).toBe("CC0 1.0");
      expect(credit.url).toContain(page);
      expect(changes).toMatch(/^cut .*mono, resampled/);
      expect(collectSources({ attribution: [] })).toContainEqual({ ...credit, licenceUrl: CC0 });
      const licence = read(`web/public/sounds/${note}.LICENSE.txt`);
      for (const part of [work, author, credit.url, "CC0 1.0", CC0, changes, ...files]) {
        expect(licence).toContain(part);
      }
      for (const name of ["README.md", "docs/assets.md"]) {
        const line = read(name)
          .split("\n")
          .find((text) => text.includes(`(${credit.url})`));
        expect(line, name).toContain(author);
        expect(line, name).toMatch(/CC0 1\.0/);
      }
    },
  );

  it("cover every engine file that the game ships", () => {
    expect(engineCredits).toHaveLength(engines.length);
    const notes = [...new Set(engines.map(([note]) => note))]
      .map((note) => read(`web/public/sounds/${note}.LICENSE.txt`))
      .join("\n");
    const shipped = Object.values(RECORDED).flatMap(({ loops, release }) => [
      ...loops.map(({ file }) => file),
      ...(release === undefined ? [] : [release]),
    ]);
    expect(shipped).toHaveLength(23);
    for (const file of shipped) expect(notes).toContain(file.replace("sounds/", ""));
  });
});

describe("the credit of the driver who smokes (REQ-009, REQ-088)", () => {
  it("says in Sources, beside the file, in the README and in the docs how the voice was made", () => {
    const { file, ...credit } = smokeCredit;
    expect(read(`web/public/${file}`).slice(0, 4)).toBe("RIFF");
    expect(collectSources({ attribution: [] })).toContainEqual(credit);
    const line = (name: string) =>
      read(name)
        .split("\n")
        .find((text) => text.includes(`(${credit.url})`));
    const note = read("web/public/sounds/driver-smoke.LICENSE.txt");
    for (const text of [note, line("README.md"), line("docs/assets.md")]) {
      expect(text).toContain(credit.url);
      expect(text).toContain("Piper");
      expect(text).toContain("Thorsten Müller");
      expect(text).toMatch(/synthetic speech/i);
      expect(text).toContain("CC0 1.0");
      expect(text).toContain(credit.licenceUrl);
    }
  });
});

describe("the credits of the crows (REQ-009, REQ-070)", () => {
  const notes = [crowSounds.calls, crowSounds.flock].map((name) =>
    read(`web/public/${name.replace(".wav", ".LICENSE.txt")}`),
  );

  it.each(crowCredits.map((credit) => [credit.what, credit] as const))(
    "%s: the author and the work are in Sources, in the licence file, in the README and in the docs",
    (_, credit) => {
      const [work, author] = (credit.text.split(", changed")[0] as string).split(" by ");
      const note = notes.find((text) => text.includes(credit.url)) ?? "";
      const lines = [
        note,
        ...["README.md", "docs/assets.md"].map(
          (name) =>
            read(name)
              .split("\n")
              .find((line) => line.includes(`(${credit.url})`)) ?? "",
        ),
      ];
      for (const line of lines) {
        expect(line).toContain(work);
        expect(line).toContain(author);
        expect(line).toMatch(/CC0 1\.0/);
      }
      expect(collectSources({ attribution: [] })).toContainEqual({
        ...credit,
        licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      });
    },
  );

  it("ship both sounds", () => {
    for (const name of [crowSounds.calls, crowSounds.flock]) {
      expect(read(`web/public/${name}`).slice(0, 4)).toBe("RIFF");
    }
  });
});
