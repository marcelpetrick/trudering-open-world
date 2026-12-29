// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the line between the two halves. */
import { maker } from "./page";
import "./half.css";

export function createDivider(parent: HTMLElement) {
  const line = maker(parent.ownerDocument)("div", "race-divider");
  line.setAttribute("aria-hidden", "true");
  parent.append(line);
  return { remove: () => line.remove() };
}
