// SPDX-License-Identifier: GPL-3.0-or-later
// CC BY 4.0 asks for the author, a link to the work, the licence and a note of the changes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sirenCredit } from "../../../src/audio/credits";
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
