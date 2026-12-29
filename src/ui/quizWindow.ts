// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The window with the question of the police (REQ-100). Unlike the other dialogs it has no Close, and
 * Esc does nothing. Keys type into it wherever the focus is; a touch screen has a number pad of its
 * own, so no keyboard of the system covers the game. It loads late, with its texts.
 */
import type { Question } from "../police/quiz";
import { sayMenu } from "../text/sayMenu";
import { maker } from "./dialog";
import "./quizWindow.css";

/** The longest answer has three digits. */
const DIGITS = 3;

export interface QuizWindowOptions {
  /** Every work of a key or a button runs in here (REQ-080). */
  readonly run: (work: () => void) => void;
  /** The player has sent this entry. */
  readonly onEntry: (entry: string) => void;
}

export function createQuizWindow(page: Window, { run, onEntry }: QuizWindowOptions) {
  const { document } = page;
  const make = maker(document);
  const dialog = make("dialog") as HTMLDialogElement;
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "quiz-title");
  dialog.setAttribute("aria-describedby", "quiz-line");
  // Without a control of its own in the focus, the window has it.
  dialog.setAttribute("tabindex", "-1");
  document.body.append(dialog);

  let input = make("input") as HTMLInputElement;
  let status = make("p");
  let shown = false;
  /** The player may answer. */
  let waits = false;

  const touch = () => document.body.classList.contains("touch-active");
  const focus = () => {
    // A finger needs no caret, and some phones would open their keyboard.
    if (touch()) dialog.focus();
    else input.focus();
  };
  function send() {
    if (waits) onEntry(input.value);
  }
  function type(digit: string) {
    if (!waits) return;
    status.textContent = "";
    if (input.value.length < DIGITS) input.value += digit;
  }
  function erase() {
    if (waits) input.value = input.value.slice(0, -1);
  }
  function button(text: string, work: () => void, label?: string) {
    const made = make("button", text);
    made.setAttribute("type", "button");
    if (label) made.setAttribute("aria-label", label);
    made.addEventListener("click", () => {
      run(work);
    });
    return made;
  }

  /** The form, for a screen reader one labelled entry with its button. */
  function entry({ a, b }: Question) {
    const { how, answer } = sayMenu().quiz;
    const form = make("form");
    input = make("input") as HTMLInputElement;
    for (const [name, value] of Object.entries({
      ...{ type: "text", inputmode: "none", autocomplete: "off", maxlength: String(DIGITS) },
      ...{ "aria-label": how({ a, b }), "aria-describedby": "quiz-status" },
    }))
      input.setAttribute(name, value);
    input.addEventListener("input", () => {
      status.textContent = "";
    });
    const sum = make("span", `${a} × ${b} =`);
    // The name of the entry says it already.
    sum.setAttribute("aria-hidden", "true");
    const ready = make("button", answer);
    ready.setAttribute("type", "submit");
    form.append(sum, input, ready);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      run(send);
    });
    return form;
  }
  function pad() {
    const { answer, erase: eraser } = sayMenu().quiz;
    const keys = make("div");
    keys.setAttribute("class", "quiz-pad");
    const digit = (one: number) =>
      button(String(one), () => {
        type(String(one));
      });
    keys.append(
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit),
      button("⌫", erase, eraser),
      digit(0),
      button("✓", send, answer),
    );
    return keys;
  }

  function onKey(event: KeyboardEvent) {
    if (!shown) return;
    // No key reaches the game or its menus.
    event.stopPropagation();
    if (event.type === "keyup" || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") event.preventDefault();
    if (event.target === input) return;
    if (/^\d$/.test(event.key)) type(event.key);
    else if (event.key === "Backspace") erase();
    else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) send();
  }
  for (const kind of ["keydown", "keyup"] as const)
    page.addEventListener(
      kind,
      (event) => {
        run(() => {
          onKey(event);
        });
      },
      { capture: true },
    );
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  // A browser may close it all the same, for example with the back gesture of a phone.
  dialog.addEventListener("close", () => {
    run(() => {
      if (shown) dialog.showModal();
    });
  });

  /** The answer is there: nothing more to type. */
  function end(look: "right" | "wrong", text: string) {
    waits = false;
    dialog.classList.add(look);
    dialog.focus();
    for (const control of dialog.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      "input, button",
    ))
      control.disabled = true;
    status.textContent = text;
  }

  return {
    /** The window is in front of the game. */
    get open() {
      return shown;
    },
    /** Asks; `pick` chooses the line of the officer. */
    ask(question: Question, pick: (count: number) => number) {
      const { title, lines } = sayMenu().quiz;
      dialog.setAttribute("class", "quiz");
      const heading = make("h2", title);
      heading.setAttribute("id", "quiz-title");
      const line = make("p", lines[pick(lines.length)]);
      line.setAttribute("id", "quiz-line");
      status = make("p");
      status.setAttribute("id", "quiz-status");
      status.setAttribute("role", "status");
      dialog.replaceChildren(heading, line, entry(question), status, pad());
      waits = shown = true;
      if (!dialog.open) dialog.showModal();
      focus();
    },
    /** The entry was no number. */
    again() {
      input.value = "";
      status.textContent = sayMenu().quiz.again;
      focus();
    },
    praise() {
      end("right", sayMenu().quiz.right);
    },
    /** The window shows the right answer, and nothing of the game any more. */
    correct({ a, b }: Question, seconds: number) {
      const result = a * b;
      input.value = String(result);
      end("wrong", sayMenu().quiz.wrong({ a, b, result, seconds }));
    },
    close() {
      waits = shown = false;
      dialog.close();
    },
  };
}
export type QuizWindow = ReturnType<typeof createQuizWindow>;
