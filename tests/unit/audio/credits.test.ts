// SPDX-License-Identifier: GPL-3.0-or-later
// CC BY 4.0 asks for the author, a link to the work, the licence and a note of the changes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  crowCredits,
  crowSounds,
  engineCredit,
  leverCredit,
  sirenCredit,
  smokeCredit,
} from "../../../src/audio/credits";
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

describe("the credits of the recorded engine and levers (REQ-009, REQ-042)", () => {
  const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
  const credits = [
    {
      credit: engineCredit,
      note: "web/public/sounds/engine.LICENSE.txt",
      author: "TheLittleCrow",
      url: "https://freesound.org/people/TheLittleCrow/sounds/669622/",
      changes: "cut to five loops at fixed engine speeds, mono, resampled, level evened",
      files: ["engine-930", "engine-1800", "engine-2700", "engine-4050", "engine-5250"],
    },
    {
      credit: leverCredit,
      note: "web/public/sounds/levers.LICENSE.txt",
      author: "Ziph",
      url: "https://opengameart.org/content/some-sounds-0",
      changes: "cut short, mono, resampled",
      files: ["gear-shift-1", "gear-shift-4", "handbrake"],
    },
  ];

  it("name the author, the work, the licence and the changes in the Sources dialog", () => {
    for (const { credit, author, url, changes } of credits) {
      expect(credit.text).toContain(`by ${author}, changed: ${changes}`);
      expect([credit.licence, credit.url, credit.licenceUrl]).toEqual(["CC0 1.0", url, CC0]);
      expect(collectSources({ attribution: [] })).toContainEqual(credit);
    }
  });

  it("ship with a licence file and a README line that say the same", () => {
    for (const { credit, note, author, changes, files } of credits) {
      const licence = read(note);
      for (const part of [author, credit.url, "CC0 1.0", CC0, changes, ...files]) {
        expect(licence, note).toContain(part);
      }
      const line = read("README.md")
        .split("\n")
        .find((text) => text.includes(`(${credit.url})`));
      expect(line).toContain(author);
      expect(line).toContain(`[CC0 1.0](${CC0})`);
    }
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
      expect(text).toContain("eSpeak NG");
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
