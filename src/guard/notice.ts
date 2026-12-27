// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: the box that says why the game waits or cannot go on. It is an alert region, so a screen
 * reader reads it at once. The newest reason shows; when it is gone, the one before shows again.
 */
import { inLanguage, say } from "../text/language";

export type Reason = "loading" | "start" | "graphics" | "stopped";

const BOX =
  "position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);z-index:60;max-width:min(30rem,86vw);" +
  "box-sizing:border-box;padding:1rem 1.2rem;border-radius:.5rem;background:rgb(18 27 30 / 96%);" +
  "border:1px solid rgb(255 255 255 / 40%);color:#f5f4ed;text-align:center;font-size:1rem";
const BUTTON =
  "margin-top:.8rem;min-height:2.8rem;padding:.4rem 1.2rem;font:inherit;color:inherit;cursor:pointer;" +
  "background:rgb(255 255 255 / 14%);border:1px solid rgb(255 255 255 / 40%);border-radius:.35rem";

export function createNotice(
  parent: Pick<HTMLElement, "append" | "ownerDocument">,
  reload: () => void,
) {
  const make = (tag: string, style: string) => {
    const element = parent.ownerDocument.createElement(tag);
    element.setAttribute("style", style);
    return element;
  };
  const box = make("div", BOX);
  box.setAttribute("id", "guard-notice");
  box.setAttribute("role", "alert");
  const line = make("p", "margin:0");
  const button = make("button", BUTTON);
  button.setAttribute("type", "button");
  inLanguage(() => (button.textContent = say().guard.again));
  button.addEventListener("click", reload);
  box.append(line, button);
  box.hidden = true;
  parent.append(box);
  const reasons = new Map<Reason, { text: string; again: boolean }>();

  function show() {
    const now = [...reasons.values()].at(-1);
    box.hidden = now === undefined;
    if (!now) return;
    if (line.textContent !== now.text) line.textContent = now.text;
    button.hidden = !now.again;
    // An open dialog lies over the box, and the button in it would do nothing.
    if (now.again)
      for (const dialog of parent.ownerDocument.querySelectorAll<HTMLDialogElement>("dialog[open]"))
        dialog.close();
  }
  return {
    /** Shows a reason; `again` offers the button that loads the page again. */
    say(reason: Reason, text: string, again: boolean) {
      reasons.delete(reason);
      reasons.set(reason, { text, again });
      show();
    },
    clear(reason: Reason) {
      if (reasons.delete(reason)) show();
    },
    /** What the player reads now, for the tests. */
    get text() {
      return [...reasons.values()].at(-1)?.text;
    },
  };
}
export type Notice = ReturnType<typeof createNotice>;
