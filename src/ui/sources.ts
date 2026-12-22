// SPDX-License-Identifier: GPL-3.0-or-later
import { sirenCredit } from "../audio/credits";
import { treeCredits } from "../trees/credits";

export interface SourceEntry {
  readonly what: string;
  readonly text: string;
  readonly licence: string;
  readonly url: string;
}

const codeAndAssetCredits: readonly SourceEntry[] = [
  ...treeCredits,
  sirenCredit,
  {
    what: "three.js",
    text: "three.js authors",
    licence: "MIT",
    url: "https://github.com/mrdoob/three.js/blob/r187/LICENSE",
  },
  {
    what: "Trudering Open World",
    text: "Project code and original assets",
    licence: "GPL-3.0-or-later",
    url: "https://github.com/marcelpetrick/trudering-open-world/blob/main/LICENSE",
  },
];

/** Keep the first credit for each dataset or asset name, using the manifest for data credits. */
export function collectSources(manifest: { attribution: readonly SourceEntry[] }): SourceEntry[] {
  const credits = new Map<string, SourceEntry>();
  for (const { what, text, licence, url } of [...manifest.attribution, ...codeAndAssetCredits]) {
    const name = what.normalize();
    if (!credits.has(name)) credits.set(name, { what, text, licence, url });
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
  const title = "Sources and licences";
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", title);
  const heading = document.createElement("h2");
  heading.textContent = title;
  const form = document.createElement("form");
  form.setAttribute("method", "dialog");
  const close = document.createElement("button");
  close.setAttribute("type", "submit");
  close.textContent = "Close";
  form.append(close);

  const list = document.createElement("ul");
  for (const { what, text, licence, url } of entries) {
    const item = document.createElement("li");
    const external = /^https?:\/\//i.test(url);
    const label = document.createElement(external ? "a" : "span");
    if (external) {
      label.setAttribute("href", url);
      label.setAttribute("target", "_blank");
      label.setAttribute("rel", "noopener");
    }
    label.textContent = what;
    const credit = document.createElement("span");
    credit.textContent = ` — ${text} (${licence})`;
    item.append(label, credit);
    list.append(item);
  }

  dialog.append(heading, form, list);
  container.replaceChildren(dialog);
  return dialog;
}
