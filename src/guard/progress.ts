// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: the line of the loading screen. Its text says what the game does now, and a bar below it
 * moves. The browser moves the bar beside the page, so it goes on while the page is busy.
 */
const LINE = "margin-top:0.4rem;width:12rem;height:0.2rem;overflow:hidden;background:#ffffff40";
const BAR = "width:30%;height:100%;background:currentColor";
const SLIDE = [{ transform: "translateX(-100%)" }, { transform: "translateX(333%)" }];
const PULSE = [{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }];

/** Takes over the line; `still` is true for a player who wants no movement on the screen. */
export function createProgress(status: HTMLElement, still: boolean) {
  const page = status.ownerDocument;
  const text = page.createElement("span");
  text.textContent = status.textContent;
  const line = page.createElement("div");
  line.setAttribute("style", LINE);
  line.setAttribute("aria-hidden", "true");
  const bar = page.createElement("div");
  bar.setAttribute("style", BAR);
  line.append(bar);
  status.replaceChildren(text, line);
  bar.animate(still ? PULSE : SLIDE, { duration: 1500, iterations: Infinity });
  return {
    /** Says what the game does now. */
    say(now: string) {
      text.textContent = now;
    },
    done() {
      status.hidden = true;
      // A hidden bar needs no movement.
      status.replaceChildren();
    },
  };
}
