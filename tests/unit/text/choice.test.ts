// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: which language the game starts with, how another one comes in, and what happens when its
// file does not load.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LANGUAGE_KEY,
  LANGUAGE_NAMES,
  LANGUAGE_WAIT,
  LANGUAGES,
  chooseLanguage,
  startLanguage,
} from "../../../src/text/choice";
import { en } from "../../../src/text/en";
import { language, onLanguage, say, setLanguage, type Spoken } from "../../../src/text/language";
import { words, type Language } from "../../../src/text/words";

const PAGE = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const [HEAD, FOOT] = [...PAGE.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => code);

/** What the page does before the program is here. */
function openPage(stored: string | null, { blocked = false, languages = ["de-AT", "de"] } = {}) {
  const root = { lang: "en" };
  const status = { textContent: "Loading Turnerschule…" };
  let failed: () => void = () => undefined;
  const page = {
    document: { documentElement: root, querySelector: () => status },
    navigator: { languages },
    get localStorage() {
      if (blocked) throw new Error("blocked");
      return { getItem: (key: string) => (key === LANGUAGE_KEY ? stored : "wrong key") };
    },
    addEventListener: (_type: string, listener: () => void) => (failed = listener),
  };
  Object.assign(page, { window: page });
  runInNewContext(`${HEAD}\n${FOOT}`, page);
  const loading = status.textContent;
  failed();
  return { lang: root.lang, loading, failed: status.textContent };
}

describe("the page before the program (REQ-084)", () => {
  it.each<[string, string | null, string]>([
    ["Croatian when it was chosen", "hr", "hr"],
    ["simplified signs when Chinese was chosen", "zh", "zh-Hans"],
    ["German when it was chosen", "de", "de"],
    ["English when it was chosen", "en", "en"],
    ["English when the stored value is no language", "toString", "en"],
  ])("starts with %s", (_what, stored, lang) => {
    expect(openPage(stored).lang).toBe(lang);
  });

  it("starts in English without a choice: the language of the browser does not count (CR-06)", () => {
    for (const languages of [["de-AT", "de"], ["hr"], ["zh-CN"], ["fr"], []])
      expect(openPage(null, { languages }).lang).toBe("en");
  });

  it("starts in English without a storage too", () => {
    expect(openPage("zh", { blocked: true }).lang).toBe("en");
  });

  it("says in that language that it loads, and that the program did not load", () => {
    expect(openPage(null)).toEqual({
      lang: "en",
      loading: "Loading Turnerschule…",
      failed: "The game did not load. Check the connection, then load the page again.",
    });
    const texts = LANGUAGES.map((one) => openPage(one));
    expect(new Set(texts.map(({ loading }) => loading)).size).toBe(4);
    expect(new Set(texts.map(({ failed }) => failed)).size).toBe(4);
    for (const { loading } of texts) expect(loading).toContain("Turnerschule");
  });
});

/** A language whose Close button says its name. */
const fake = (name: Exclude<Language, "en">): Spoken => ({
  ...{ language: name, numbers: words(name) },
  start: { ...en, close: `close in ${name}` },
});

function setup(lang: string, { storage = new Map<string, string>(), blocked = false } = {}) {
  /** The files on their way; the test lets them arrive or fail. */
  const files: { name: string; arrive: () => void; fail: () => void }[] = [];
  const load = (name: Exclude<Language, "en">) => () =>
    new Promise<{ spoken: Spoken }>((resolve, reject) => {
      files.push({
        name,
        arrive: () => resolve({ spoken: fake(name) }),
        fail: () => reject(new Error("offline")),
      });
    });
  const root = { lang };
  const title = {
    textContent: "",
    getAttribute: () => "close",
  };
  const page = {
    document: {
      documentElement: root,
      querySelectorAll: (selector: string) => (selector === "[data-text]" ? [title] : []),
    },
    setTimeout: (work: () => void, ms: number) => setTimeout(work, ms),
    get localStorage() {
      if (blocked) throw new Error("blocked");
      return { setItem: (key: string, value: string) => void storage.set(key, value) };
    },
  } as unknown as Parameters<typeof startLanguage>[0];
  const missing = vi.fn();
  const loaders = { hr: load("hr"), zh: load("zh"), de: load("de") };
  const ready = startLanguage(page, missing, loaders);
  return { files, root, title, missing, ready, storage };
}
/** Lets everything run that waits for a promise. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  setLanguage();
});

describe("the start (REQ-084)", () => {
  it("is ready at once in English and loads nothing", async () => {
    const { files, ready, root } = setup("en");
    await ready;
    expect([files.length, say().close, root.lang]).toEqual([0, "Close", "en"]);
  });

  it("is in English when a translator of the browser has changed the language of the page", async () => {
    const { files, ready } = setup("fr");
    await ready;
    expect([files.length, say().close, language()]).toEqual([0, "Close", "en"]);
  });

  it("waits for the language of the page, and writes the texts of the page in it", async () => {
    const { files, ready, title, root, storage } = setup("zh-Hans");
    const done = vi.fn();
    void ready.then(done);
    await settle();
    expect([files.map(({ name }) => name), done.mock.calls.length]).toEqual([["zh"], 0]);
    files[0]?.arrive();
    await settle();
    expect(done).toHaveBeenCalledOnce();
    expect([language(), title.textContent, root.lang]).toEqual(["zh", "close in zh", "zh-Hans"]);
    // Only a choice is kept.
    expect(storage.size).toBe(0);
  });

  it("goes on in English after 3 s, and the language comes later", async () => {
    const { files, ready } = setup("de");
    const done = vi.fn();
    void ready.then(done);
    await vi.advanceTimersByTimeAsync(LANGUAGE_WAIT - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect([done.mock.calls.length, say().close, LANGUAGE_WAIT]).toEqual([1, "Close", 3000]);
    files[0]?.arrive();
    await settle();
    expect(say().close).toBe("close in de");
  });

  it("stays English with one warning when the file does not load", async () => {
    const { files, ready, root, missing } = setup("hr");
    files[0]?.fail();
    await ready;
    expect([say().close, root.lang]).toEqual(["Close", "en"]);
    expect(missing.mock.calls).toEqual([['The texts of the language "hr" did not load: offline']]);
  });
});

describe("a choice (REQ-084)", () => {
  it("loads, then shows, then is kept", async () => {
    const { files, root, storage } = setup("en");
    const heard: string[] = [];
    const stop = onLanguage(() => heard.push(`${language()} ${storage.size}`));
    const chosen = chooseLanguage("hr");
    await settle();
    expect([say().close, storage.size]).toEqual(["Close", 0]);
    files[0]?.arrive();
    expect(await chosen).toBe(true);
    stop();
    expect(heard).toEqual(["hr 0"]);
    expect([say().close, root.lang, storage.get(LANGUAGE_KEY)]).toEqual([
      ...["close in hr", "hr", "hr"],
    ]);
    // English is part of the game.
    expect(await chooseLanguage("en")).toBe(true);
    expect([say().close, root.lang, storage.get(LANGUAGE_KEY), files.length]).toEqual([
      "Close",
      "en",
      "en",
      1,
    ]);
  });

  it("keeps the old language, with one warning, when the file does not load; the next try works", async () => {
    const { files, root, storage, missing } = setup("de");
    files[0]?.arrive();
    await settle();
    const chosen = chooseLanguage("zh");
    files[1]?.fail();
    expect(await chosen).toBe(false);
    expect([say().close, root.lang, storage.size]).toEqual(["close in de", "de", 0]);
    expect(missing).toHaveBeenCalledOnce();
    const again = chooseLanguage("zh");
    files[2]?.arrive();
    expect(await again).toBe(true);
    expect([language(), storage.get(LANGUAGE_KEY)]).toEqual(["zh", "zh"]);
  });

  it("follows the last of two quick choices, whichever file comes first", async () => {
    const { files, storage, missing } = setup("en");
    const all = [chooseLanguage("hr"), chooseLanguage("zh"), chooseLanguage("de")];
    files[2]?.arrive();
    await settle();
    expect(language()).toBe("de");
    files[0]?.arrive();
    // What the player no longer wants may fail without a word in the options.
    files[1]?.fail();
    expect(await Promise.all(all)).toEqual([true, true, true]);
    expect([language(), storage.get(LANGUAGE_KEY)]).toEqual(["de", "de"]);
    expect(missing).toHaveBeenCalledOnce();
  });

  it("holds until the page closes when the storage is blocked", async () => {
    const { files } = setup("en", { blocked: true });
    const chosen = chooseLanguage("de");
    files[0]?.arrive();
    expect(await chosen).toBe(true);
    expect(language()).toBe("de");
  });
});

it("names each language in its own words, English first (CR-06)", () => {
  expect(LANGUAGES.map((one) => LANGUAGE_NAMES[one])).toEqual([
    ...["English", "Hrvatski", "中文（简体）", "Deutsch"],
  ]);
});

it("loads the real files when nobody says otherwise", async () => {
  vi.useRealTimers();
  const { missing } = setup("en");
  const page = {
    ...{ document: { documentElement: { lang: "en" }, querySelectorAll: () => [] } },
    ...{ setTimeout: () => 0, localStorage: { setItem: () => undefined } },
  } as unknown as Parameters<typeof startLanguage>[0];
  await startLanguage(page, missing);
  for (const [one, close] of [
    ["hr", "Zatvori"],
    ["zh", "关闭"],
    ["de", "Schließen"],
  ] as const) {
    expect(await chooseLanguage(one)).toBe(true);
    expect([language(), say().close]).toEqual([one, close]);
  }
});
