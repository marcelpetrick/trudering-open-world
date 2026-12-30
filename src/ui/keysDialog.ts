// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-106: the page of the options in which the player chooses keys. Enter or a click on an action
 * waits for its new key; Esc keeps the old one, and Delete gives back the standard one. A key that
 * another action has is offered as a swap. It loads when the player opens it (optionsOverlay.ts).
 */
import { changeKeys, isOwn, standardSet } from "../input/keyChange";
import { ownKeys, saveKeys } from "../input/keyStore";
import { ESCAPE } from "../input/keys";
import { SETS, fixedKeys, placesOf, type OwnKeys, type Place, type SetId } from "../input/keyTable";
import { namesNow } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import { choiceInput, maker, mountDialog } from "./dialog";
import "./keysDialog.css";

const texts = () => sayMenu().keys;

/** The names of keys as a screen reader says them: an arrow is a word. */
function spoken(codes: readonly string[]): string {
  const { arrows, none } = texts();
  const words: Readonly<Record<string, string>> = {
    ...{ "↑": arrows.up, "↓": arrows.down, "←": arrows.left, "→": arrows.right },
  };
  const names = namesNow(codes).map((name) => words[name] ?? name);
  return names.join(` ${sayMenu().help.or} `) || none;
}

/** The player may swap keys: the action, and the choices after the swap with those that also change. */
interface Offer {
  readonly place: Place;
  readonly own: OwnKeys;
  readonly by: readonly Place[];
}

/** Makes the dialog, closed; `onClose` runs each time that it has closed. */
export function createKeysDialog(page: Window, onClose: () => void) {
  const { document } = page;
  const make = maker(document);
  // These stay the same while the rest is written anew, so a screen reader hears each change.
  const status = make("p");
  status.setAttribute("role", "status");
  const answers = make("span");
  const list = make("div");
  let set: SetId = "alone";
  /** The action whose new key comes next. */
  let waiting: Place | undefined;
  let offer: Offer | undefined;
  /** The key that the dialog took and that is still down. */
  let held: string | undefined;
  let rows = new Map<Place, HTMLElement>();
  /** The buttons that give back the standard keys. */
  let resets = make("p");

  function button(text: string, work: () => void, label?: string) {
    const made = make("button", text);
    made.setAttribute("type", "button");
    if (label) made.setAttribute("aria-label", label);
    made.addEventListener("click", work);
    return made;
  }
  /** The name of an action; one of another set says whose it is. */
  function nameOf(place: Place) {
    const { actions, sets } = texts();
    const name = actions[place.id];
    return place.set === set ? name : `${name} (${sets[place.set]})`;
  }
  const namesOf = (places: readonly Place[]) => places.map(nameOf).join(", ");
  const doneText = (places: readonly Place[]) =>
    places
      .map((place) => texts().done({ action: nameOf(place), keys: spoken(ownKeys().at(place)) }))
      .join(" ");
  const caps = (codes: readonly string[]) => namesNow(codes).map((name) => make("kbd", name));

  function row(place: Place) {
    const text = texts();
    const codes = ownKeys().at(place);
    const name = nameOf(place);
    const waits = place === waiting;
    const label = `${name}: ${waits ? text.press : spoken(codes)}`;
    const choose = button("", () => wait(place), label);
    choose.setAttribute("class", waits ? "key-row waiting" : "key-row");
    const keys = make("span", waits ? text.press : codes.length > 0 ? "" : text.none);
    if (!waits) keys.append(...caps(codes));
    choose.append(make("span", name), keys);
    rows.set(place, choose);
    const line = make("li");
    line.append(choose);
    if (isOwn(ownKeys(), place))
      line.append(button("↺", () => change(place, place.standard), text.reset({ action: name })));
    return line;
  }
  function fixedRow([code, id]: readonly [string, keyof ReturnType<typeof texts>["actions"]]) {
    const line = make("li");
    line.append(...caps([code]), make("span", texts().actions[id]));
    return line;
  }
  /** Writes the actions of the set and the answers to a question. */
  function show() {
    const text = texts();
    rows = new Map();
    const [actions, fixed] = [make("ul"), make("ul")];
    actions.setAttribute("class", "key-rows");
    actions.append(...placesOf(set).map(row));
    fixed.setAttribute("class", "key-fixed");
    fixed.append(...[...fixedKeys(set)].map(fixedRow));
    list.replaceChildren(
      ...(set === "alone" ? [] : [make("p", text.race)]),
      ...[actions, make("h3", text.always), fixed],
    );
    const asked = offer;
    answers.replaceChildren(
      ...(asked
        ? [button(text.swap, () => swap(asked)), button(text.leave, () => keep(asked.place))]
        : []),
    );
  }
  /** Ends what is open, says something and shows the keys of now. */
  function settle(text = "") {
    waiting = offer = undefined;
    status.textContent = text;
    show();
  }
  const focusRow = (place: Place) => (rows.get(place) as HTMLElement).focus();

  function wait(place: Place) {
    settle(texts().waiting({ action: nameOf(place) }));
    waiting = place;
    show();
    focusRow(place);
  }
  /** Esc, or the answer that everything stays. */
  function keep(place: Place) {
    settle();
    focusRow(place);
  }
  /** Saves the choices; every text with a key in it, also here, is written anew. */
  function save(own: OwnKeys, said: () => string) {
    waiting = offer = undefined;
    const kept = saveKeys(own);
    status.textContent = kept ? said() : `${said()} ${texts().notKept}`;
  }
  function swap({ place, own, by }: Offer) {
    save(own, () => doneText([place, ...by]));
    focusRow(place);
  }
  /** `lost`: these actions of the rival have other keys now too. */
  function reset(at: number, own: OwnKeys, lost: readonly Place[] = []) {
    save(own, () => [texts().standard, ...(lost.length > 0 ? [doneText(lost)] : [])].join(" "));
    // The dialog has filled itself anew by now, with other buttons.
    (resets.children[at] as HTMLElement).focus();
  }
  /** Gives an action new keys, or says why not. */
  function change(place: Place, codes: readonly string[]) {
    const text = texts();
    const answer = changeKeys(ownKeys(), place, codes);
    const key = spoken(codes);
    if (answer.kind === "done") {
      save(answer.own, () => doneText([place]));
      focusRow(place);
    } else if (answer.kind === "taken") {
      settle(text.taken({ key, actions: namesOf(answer.by) }));
      offer = { place, own: answer.own, by: answer.by };
      show();
      (answers.children[0] as HTMLElement).focus();
    } else if (answer.kind === "blocked")
      status.textContent = text.blocked({
        ...{ key, actions: namesOf(answer.by), others: namesOf(answer.others) },
      });
    else
      status.textContent =
        answer.kind === "fixed"
          ? text.fixed({ key, action: text.actions[answer.id] })
          : text.browser;
  }

  function onKey(event: KeyboardEvent) {
    if (!dialog.open) return;
    // No key reaches the game or its menus.
    event.stopPropagation();
    const { code, type } = event;
    if (code === held) {
      event.preventDefault();
      if (type === "keyup") held = undefined;
      return;
    }
    if (type === "keyup") return;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (waiting) status.textContent = texts().browser;
      return;
    }
    const focused = [...rows].find(([, one]) => one === document.activeElement)?.[0];
    const own = new Map([
      [ESCAPE, offer?.place],
      ["Delete", focused],
    ]);
    const place = waiting ?? own.get(code);
    if (!place) return;
    event.preventDefault();
    // The key that chose the action may still be down.
    if (event.repeat) return;
    held = code;
    if (code === ESCAPE) keep(place);
    else change(place, code === "Delete" ? place.standard : [code]);
  }

  const container = make("div");
  document.body.append(container);
  const dialog = mountDialog(container, "help options keys", () => {
    const text = texts();
    const sets = make("fieldset");
    sets.setAttribute("class", "segments");
    sets.append(
      make("legend", text.set),
      ...SETS.map((one) => {
        const label = make("label");
        const choice = choiceInput(make, { type: "radio", name: "key-set" }, one === set, () => {
          set = one;
          settle();
        });
        label.append(choice, make("span", text.sets[one]));
        return label;
      }),
    );
    const all = make("p");
    all.append(
      button(text.resetSet, () => {
        const { own, lost } = standardSet(ownKeys().own, set);
        reset(0, own, lost);
      }),
      button(text.resetAll, () => reset(1, {})),
    );
    resets = all;
    show();
    return {
      title: text.title,
      bar: [status, answers],
      content: [make("p", text.how), sets, list, all],
    };
  });
  for (const type of ["keydown", "keyup"] as const)
    page.addEventListener(type, onKey, { capture: true });
  page.addEventListener("blur", () => {
    // The end of the press goes to another window.
    held = undefined;
    if (waiting) keep(waiting);
  });
  dialog.addEventListener("close", () => {
    settle();
    onClose();
  });
  return {
    open() {
      settle();
      dialog.showModal();
    },
  };
}
