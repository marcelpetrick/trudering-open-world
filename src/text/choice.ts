// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: which language the player reads. The script at the top of index.html finds the one of the
 * start and writes it into `<html lang>`: the choice that was kept, else English; the language of the
 * browser does not count (CR-06). Only English is part of the start code; each other language is a
 * file of its own that loads when it is wanted. If it does not load, the old language stays.
 */
import { messageOf } from "../guard/parts";
import { language, onLanguage, setLanguage, type Spoken } from "./language";
import { applyTexts } from "./page";
import type { Language } from "./words";

/** In the order of the options. */
export const LANGUAGES = ["en", "hr", "zh", "de"] as const satisfies readonly Language[];
/** Each one in its own words, so everybody finds theirs. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  ...{ en: "English", hr: "Hrvatski", zh: "中文（简体）", de: "Deutsch" },
};
/** The script in index.html reads it too. */
export const LANGUAGE_KEY = "trudering-open-world.language";
/** So long (ms) the start waits for the texts; after that they come in later. */
export const LANGUAGE_WAIT = 3000;

type Page = Pick<Window, "document" | "localStorage" | "setTimeout">;
type Loaders = Readonly<
  Record<Exclude<Language, "en">, () => Promise<{ readonly spoken: Spoken }>>
>;
const LOADERS: Loaders = {
  hr: () => import("./hr"),
  zh: () => import("./zh"),
  de: () => import("./de"),
};

/** The name of the language for the browser: it picks the letters and the hyphens by it. */
export const tagOf = (one: Language) => (one === "zh" ? "zh-Hans" : one);

let page: Page;
let missing: (text: string) => void;
let loaders = LOADERS;
/** The last one that was asked for. */
let wanted: Language = "en";

const tellPage = () => (page.document.documentElement.lang = tagOf(language()));

/** Loads the texts and shows them. False when the wanted language did not load. */
async function show(next: Language): Promise<boolean> {
  wanted = next;
  let spoken: Spoken | undefined;
  try {
    if (next !== "en") ({ spoken } = await loaders[next]());
  } catch (error) {
    missing(`The texts of the language "${next}" did not load: ${messageOf(error)}`);
    if (wanted !== next) return true;
    tellPage();
    return false;
  }
  // The player has chosen another one meanwhile.
  if (wanted === next) setLanguage(spoken);
  return true;
}

/** Shows the language of the start. The promise never fails: the game starts with it or without it. */
export async function startLanguage(
  view: Page,
  warn: typeof missing,
  load = LOADERS,
): Promise<void> {
  [page, missing, loaders] = [view, warn, load];
  onLanguage(() => {
    tellPage();
    applyTexts(page.document);
  });
  const { lang } = page.document.documentElement;
  const first = LANGUAGES.find((one) => tagOf(one) === lang) ?? "en";
  if (first === "en") return;
  await Promise.race([show(first), new Promise((go) => page.setTimeout(go, LANGUAGE_WAIT))]);
}

/** The player chooses a language. False when it did not load: then the old one stays. */
export async function chooseLanguage(next: Language): Promise<boolean> {
  if (!(await show(next))) return false;
  if (wanted === next) {
    try {
      page.localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      // Blocked or full storage: the choice holds until the page closes.
    }
  }
  return true;
}
