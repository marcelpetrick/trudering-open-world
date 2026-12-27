// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084, REQ-088: which subtitle shows, for how long, and what a change of the language does.
import { describe, expect, it } from "vitest";
import { spoken as de } from "../../../src/text/spoken/de";
import { spoken as en, type Spoken, type SpokenLine } from "../../../src/text/spoken/en";
import { spoken as hr } from "../../../src/text/spoken/hr";
import { createSubtitleRule, createSubtitles, type Sight } from "../../../src/ui/subtitles";
import { TestElement } from "./testDom";

/** The camera stands 5 m behind the player and looks along +z. */
const SIGHT: Sight = { player: { x: 0, z: 0 }, camera: { x: 0, z: -5 }, look: { x: 0, z: 1 } };
const at = (z: number, x = 0) => ({ x, z });
const PRINTER = "Der Drucker geht wieder nicht!";
const SMOKE = "erstmal eene rochn";

function street(texts: Spoken = en) {
  const rule = createSubtitleRule();
  let language: Spoken | undefined = texts;
  return {
    ...rule,
    speak: (next: Spoken | undefined) => (language = next),
    /** One step of so many seconds. */
    step: (dt = 0, sight = SIGHT) => rule.step(dt, sight, language),
    /** Says a line and returns what shows at once. */
    shows: (...said: Parameters<typeof rule.say>) => {
      rule.say(...said);
      return rule.step(0, SIGHT, language);
    },
  };
}

describe("REQ-084 a short shout", () => {
  it("shows its meaning up to 12 m from the player", () => {
    expect(street().shows("Langsam!", at(12))).toBe("Slow down!");
    expect(street().shows("Langsam!", at(12.1))).toBe("");
    // The distance goes across the ground, both ways.
    expect(street().shows("Langsam!", at(7.2, 9.6))).toBe("Slow down!");
    expect(street().shows("Langsam!", at(7.3, 9.6))).toBe("");
  });

  it("shows only in front of the camera, also for somebody behind the player", () => {
    expect(street().shows("Langsam!", at(-4.9))).toBe("Slow down!");
    expect(street().shows("Langsam!", at(-5.1))).toBe("");
  });

  it("gives the nearest speaker of a moment the place, whoever was first", () => {
    for (const reversed of [false, true]) {
      const { say, step } = street();
      const both = [() => say("Langsam!", at(8)), () => say("Vorsicht!", at(3))];
      for (const speak of reversed ? both.toReversed() : both) speak();
      expect(step()).toBe("Look out!");
      // The other one does not come later.
      expect(step(1.9)).toBe("Look out!");
      expect(step(0.2)).toBe("");
      expect(step(1)).toBe("");
    }
  });

  it("stays 1.2 s and 0.06 s for each character, at least 2 s and at most 5 s", () => {
    // 32 characters: 3.12 s.
    expect(en[PRINTER]).toHaveLength(32);
    const long = street();
    long.shows(PRINTER, at(3));
    expect(long.step(3.1)).toBe(en[PRINTER]);
    expect(long.step(0.03)).toBe("");
    const short = street();
    short.shows("Langsam!", at(3));
    expect(short.step(1.99)).toBe("Slow down!");
    expect(short.step(0.02)).toBe("");
    // 70 characters would be 5.4 s.
    const longest = street({ ...en, "Langsam!": "x".repeat(70) });
    longest.shows("Langsam!", at(3));
    expect(longest.step(4.99)).toHaveLength(70);
    expect(longest.step(0.02)).toBe("");
  });

  it("makes room for a new one after 1 s, and the new one waits for it", () => {
    const { say, step, shows } = street();
    shows("Langsam!", at(3));
    step(0.5);
    say("Vorsicht!", at(4));
    expect(step(0.4)).toBe("Slow down!");
    expect(step(0.1)).toBe("Look out!");
    // It has its full time from now on.
    expect(step(1.99)).toBe("Look out!");
    expect(step(0.02)).toBe("");
  });

  it("keeps the nearest of those who wait, and nobody who is behind the camera by then", () => {
    const { say, step, shows } = street();
    shows("Langsam!", at(3));
    say("Vorsicht!", at(4));
    step(0.5);
    say("Aua!", at(6));
    expect(step(0.5)).toBe("Look out!");
    say("Langsam!", at(4));
    expect(step(0.5)).toBe("Look out!");
    expect(step(0.6, { ...SIGHT, camera: at(5) })).toBe("Look out!");
    expect(step(0.5)).toBe("Look out!");
    expect(step(0.5)).toBe("");
  });

  it("shows nothing when it means the same words, and leaves the place to others", () => {
    expect(street().shows("Hey!", at(1))).toBe("");
    expect(street(de).shows("Langsam!", at(1))).toBe("");
    const { say, step } = street();
    say("Hey!", at(1));
    say("Langsam!", at(9));
    expect(step()).toBe("Slow down!");
  });
});

describe("REQ-088 a long line", () => {
  const long = (seconds = 3, spoken?: string) => ({ seconds, spoken });

  it("shows up to 40 m away, also behind the camera", () => {
    expect(street().shows("Des erzähl i daheim. Glaubt ma koana.", at(-40), long())).toBe(
      "Nobody at home will believe this.",
    );
    expect(street().shows("Des erzähl i daheim. Glaubt ma koana.", at(-40.1), long())).toBe("");
  });

  it("stays as long as the voice", () => {
    const { step, shows } = street();
    shows(PRINTER, at(20), long(4));
    expect(step(3.99)).toBe(en[PRINTER]);
    expect(step(0.02)).toBe("");
  });

  it("does not make room for a shout, but takes its place after 1 s", () => {
    const { say, step, shows } = street();
    shows("Langsam!", at(3));
    say("Du schon wieder!", at(30), long(3));
    say("Vorsicht!", at(1));
    expect(step(0.9)).toBe("Slow down!");
    expect(step(0.1)).toBe("You again!");
    say("Vorsicht!", at(1));
    expect(step(1.5)).toBe("You again!");
    expect(step(1.49)).toBe("You again!");
    expect(step(0.02)).toBe("");
  });

  it("ends when the voice is hushed, and the next one shows at once", () => {
    const { say, step, shows, hush } = street();
    shows("Du schon wieder!", at(5), long());
    hush();
    say("Mein Lack!", at(5), long());
    expect(step(0.1)).toBe("My paint!");
    // Neither does a line that still waits or was only just said come later.
    const other = street();
    other.shows("Langsam!", at(3));
    other.say("Du schon wieder!", at(5), long());
    other.step(0.5);
    other.say("Mein Lack!", at(5), long());
    other.hush();
    expect(other.step(0.6)).toBe("Slow down!");
    expect(other.step(1)).toBe("");
    // A shout is no part of the voices: it stays, and so does one that waits.
    const shout = street();
    shout.shows("Langsam!", at(3));
    shout.say("Vorsicht!", at(3));
    shout.step(0.5);
    shout.hush();
    expect(shout.step(0.4)).toBe("Slow down!");
    expect(shout.step(0.1)).toBe("Look out!");
  });

  it("is hidden only when the voice says the same words", () => {
    const line = "Des is koa Delle, des is Charakter.";
    const [polish, same] = ["To nie wgniecenie, to charakter.", "Du schon wieder!"] as const;
    expect(street(de).shows(line, at(3), long(3, line))).toBe(
      "Das ist keine Delle, das ist Charakter.",
    );
    expect(street(de).shows(line, at(3), long(3, polish))).toBe(
      "Das ist keine Delle, das ist Charakter.",
    );
    // In standard German: a German player reads it only under a Polish line.
    expect(street(de).shows(same, at(3), long(3, same))).toBe("");
    expect(street(de).shows(same, at(3), long(3, "To znowu ty!"))).toBe(same);
    // The owner wants the dialect of the cigarette in the subtitle, too (CR-08).
    expect(street(de).shows(SMOKE, at(3), long())).toBe(SMOKE);
  });
});

describe("REQ-084 a change of the language", () => {
  it("changes the words of the line that shows, and not its time", () => {
    const { step, shows, speak } = street();
    shows("Langsam!", at(3));
    speak(hr);
    expect(step(1.5)).toBe("Polako!");
    speak(de);
    expect(step(0.1)).toBe("");
    speak(en);
    expect(step(0.3)).toBe("Slow down!");
    expect(step(0.2)).toBe("");
  });

  it("shows nothing before the first language is there, and no old line after that", () => {
    const { step, shows, speak } = street();
    speak(undefined);
    expect(shows("Langsam!", at(3))).toBe("");
    speak(en);
    expect(step()).toBe("");
    expect(shows("Langsam!", at(3))).toBe("Slow down!");
  });
});

describe("REQ-084 the subtitle in the page", () => {
  const page = (load: (language: "en" | "hr" | "de") => Promise<Spoken>) => {
    const lane = new TestElement("div");
    const subtitles = createSubtitles(lane as unknown as HTMLElement, load);
    const element = lane.children[0] as TestElement;
    const says = (line: SpokenLine) => {
      subtitles.say(line, at(3));
      subtitles.step(0, SIGHT);
      return element.textContent;
    };
    return { lane, subtitles, element, says };
  };

  it("is one line that screen readers leave out", () => {
    const { lane, element } = page(() => Promise.resolve(en));
    expect(lane.children).toHaveLength(1);
    expect(Object.fromEntries(element.attributes)).toEqual({
      id: "subtitle",
      "aria-hidden": "true",
    });
    expect(element.textContent).toBe("");
  });

  it("writes to the page only when the words change", async () => {
    const { subtitles, element } = page(() => Promise.resolve(en));
    const written: string[] = [];
    let text = "";
    Object.defineProperty(element, "textContent", {
      get: () => text,
      set: (next: string) => written.push((text = next)),
    });
    await subtitles.speak("en");
    subtitles.say("Langsam!", at(3));
    for (let i = 0; i < 30; i++) subtitles.step(0.1, SIGHT);
    expect(written).toEqual(["Slow down!", ""]);
  });

  it("ends a long line when the voices are hushed", async () => {
    const { subtitles, element } = page(() => Promise.resolve(en));
    await subtitles.speak("en");
    subtitles.say("Mein Lack!", at(3), { seconds: 3 });
    subtitles.step(0, SIGHT);
    expect(element.textContent).toBe("My paint!");
    subtitles.hush();
    subtitles.step(0, SIGHT);
    expect(element.textContent).toBe("");
  });

  it("keeps the old language when the new one does not load, and tells the caller", async () => {
    const { subtitles, says } = page((language) =>
      language === "hr" ? Promise.reject(new Error("offline")) : Promise.resolve(en),
    );
    await subtitles.speak("en");
    await expect(subtitles.speak("hr")).rejects.toThrow("offline");
    expect(says("Langsam!")).toBe("Slow down!");
  });

  it("takes the last choice, also when an earlier one arrives after it", async () => {
    const arrive: Record<string, (table: Spoken) => void> = {};
    const { subtitles, says } = page(
      (language) => new Promise((resolve) => (arrive[language] = resolve)),
    );
    const [first, last] = [subtitles.speak("hr"), subtitles.speak("en")];
    arrive.en?.(en);
    await last;
    arrive.hr?.(hr);
    await first;
    expect(says("Langsam!")).toBe("Slow down!");
  });
});
