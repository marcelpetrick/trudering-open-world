// SPDX-License-Identifier: GPL-3.0-or-later
import {
  crowCredits,
  engineCredits,
  leverCredit,
  sirenCredit,
  smokeCredit,
} from "../audio/credits";
import { starCredit } from "../night/credits";
import { treeCredits } from "../trees/credits";
import { inLanguage, say } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import { LICENCE_FILE, NOTICES_FILE } from "./notices";

export interface SourceEntry {
  readonly what: string;
  readonly text: string;
  readonly licence: string;
  readonly url: string;
  /** The text of the licence; without it the dialog links the licences it knows by name. */
  readonly licenceUrl?: string;
}

const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
/** Public addresses of the licences, by the names in the credits; docs/assets.md has the same. */
const LICENCE_URLS: Readonly<Record<string, string>> = {
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  CC0,
  "CC0 1.0": CC0,
  "ODbL 1.0": "https://opendatacommons.org/licenses/odbl/1-0/",
};

const codeAndAssetCredits: readonly SourceEntry[] = [
  ...treeCredits,
  ...engineCredits,
  leverCredit,
  sirenCredit,
  ...crowCredits,
  smokeCredit,
  starCredit,
  {
    what: "three.js",
    text: "three.js authors",
    licence: "MIT",
    url: "https://github.com/mrdoob/three.js/blob/r188/LICENSE",
    licenceUrl: `./${NOTICES_FILE}`,
  },
  {
    what: "meshoptimizer",
    text: "Arseny Kapoulkine, unpacks the buildings; part of three.js",
    licence: "MIT",
    url: "https://github.com/zeux/meshoptimizer/blob/master/LICENSE.md",
    licenceUrl: `./${NOTICES_FILE}`,
  },
  {
    what: "Trudering Open World",
    text: "Project code and original assets",
    licence: "GPL-3.0-or-later",
    url: "https://github.com/marcelpetrick/trudering-open-world/blob/main/LICENSE",
    licenceUrl: `./${LICENCE_FILE}`,
  },
];

/** Keep the first credit for each dataset or asset name, using the manifest for data credits. */
export function collectSources(manifest: { attribution: readonly SourceEntry[] }): SourceEntry[] {
  const credits = new Map<string, SourceEntry>();
  for (const entry of [...manifest.attribution, ...codeAndAssetCredits]) {
    const { what, text, licence, url, licenceUrl = LICENCE_URLS[licence] } = entry;
    const name = what.normalize();
    if (credits.has(name)) continue;
    credits.set(name, { what, text, licence, url, ...(licenceUrl && { licenceUrl }) });
  }
  return [...credits.entries()]
    .sort(([left], [right]) => left.localeCompare(right, "en"))
    .map(([, entry]) => entry);
}

/** Mount a closed dialog in its dedicated container. Open the returned dialog with showModal(). */
export function renderSources(
  container: HTMLElement,
  entries: readonly SourceEntry[],
): HTMLDialogElement {
  const document = container.ownerDocument;
  const dialog = document.createElement("dialog");
  const heading = document.createElement("h2");
  const form = document.createElement("form");
  form.setAttribute("method", "dialog");
  const close = document.createElement("button");
  close.setAttribute("type", "submit");
  form.append(close);
  // The credits themselves are the same in every language.
  inLanguage(() => {
    const { title } = sayMenu().sources;
    dialog.setAttribute("aria-label", title);
    heading.textContent = title;
    close.textContent = say().close;
  });

  /** A link to an external address or to a file beside the game, else plain text. */
  const part = (text: string, url = "") => {
    const external = /^(https?:\/|\.)\//i.test(url);
    const element = document.createElement(external ? "a" : "span");
    if (external) {
      element.setAttribute("href", url);
      element.setAttribute("target", "_blank");
      element.setAttribute("rel", "noopener");
    }
    element.textContent = text;
    return element;
  };
  const list = document.createElement("ul");
  list.setAttribute("lang", "en");
  for (const { what, text, licence, url, licenceUrl } of entries) {
    const item = document.createElement("li");
    item.append(part(what, url), part(` — ${text} (`), part(licence, licenceUrl), part(")"));
    list.append(item);
  }

  dialog.append(heading, form, list);
  container.replaceChildren(dialog);
  return dialog;
}
