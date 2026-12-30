// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: the dialog in which the player chooses keys, with the keyboard alone and with a mouse.
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { KEYS_STORAGE_KEY, openKeys, ownKeys } from "../../../src/input/keyStore";
import { setLanguage } from "../../../src/text/language";
import { createKeysDialog } from "../../../src/ui/keysDialog";
import { MARKED, strays } from "../text/marked";
import { keyPage } from "../input/keyPage";
import { TestElement, all, button, textOf } from "./testDom";

const focus = { now: undefined as TestElement | undefined };
const setFocus = (element: TestElement) => (focus.now = element);
/** An element of a page that knows its focus, and where a closed dialog tells so. */
class PageElement extends TestElement {
  override readonly ownerDocument = {
    createElement: (tag: string) => new PageElement(tag),
    get activeElement() {
      return focus.now;
    },
  };
  open = false;
  scrollTop = 0;
  querySelectorAll() {
    return this.children.flatMap((child) => [...all(child, "button"), ...all(child, "input")]);
  }
  focus() {
    setFocus(this);
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
    this.listeners.get("close")?.();
  }
}

type Press = Pick<KeyboardEvent, "code" | "type"> & Partial<KeyboardEvent>;

async function setup(options: Parameters<typeof keyPage>[0] = {}) {
  const page = keyPage(options);
  await openKeys(page);
  const heard = new Map<string, (event: unknown) => void>();
  const body = new PageElement("body");
  const window = {
    document: Object.assign(pageOf(body), { body }),
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      heard.set(type, listener),
  };
  const onClose = vi.fn();
  const keys = createKeysDialog(window as unknown as Window, onClose);
  const dialog = body.children[0]?.children[0] as PageElement;
  /** Sends one event, and says whether the dialog kept it from the browser and from the game. */
  function send(type: "keydown" | "keyup", code: string, more: Partial<Press> = {}) {
    const event = {
      ...{ type, code, repeat: false, ctrlKey: false, altKey: false, metaKey: false, ...more },
      ...{ preventDefault: vi.fn(), stopPropagation: vi.fn() },
    };
    heard.get(type)?.(event);
    return [event.preventDefault, event.stopPropagation].map(({ mock }) => mock.calls.length > 0);
  }
  /** One press of a key, as the browser tells it. */
  function press(code: string, more: Partial<Press> = {}) {
    const answer = send("keydown", code, more);
    send("keyup", code, more);
    return answer;
  }
  const row = (name: string) => {
    const found = all(dialog, "button").find((one) =>
      one.attributes.get("aria-label")?.startsWith(`${name}: `),
    );
    if (!found) throw new Error(`no row ${name}`);
    return found as TestElement & Pick<PageElement, "focus">;
  };
  const click = (element: TestElement) => element.listeners.get("click")?.();
  return {
    ...{ page, keys, dialog, onClose, send, press, row, click, heard },
    /** Enter or a click on a row, and then the new key. */
    choose: (name: string, code: string) => {
      row(name).focus();
      click(row(name));
      press(code);
    },
    label: (name: string) => row(name).attributes.get("aria-label"),
    status: () =>
      textOf(
        all(dialog, "p").find((one) => one.attributes.get("role") === "status") as TestElement,
      ),
    set: (name: string) => {
      const label = all(dialog, "label").find((one) => textOf(one) === name) as TestElement;
      label.children[0]?.listeners.get("change")?.();
    },
    /** The control with the focus; one that has left the page has none in a browser. */
    focused: () => {
      const one = all(dialog, "button").find((button) => button === focus.now);
      return one?.attributes.get("aria-label") ?? one?.textContent;
    },
    saved: () => JSON.parse(page.values.get(KEYS_STORAGE_KEY) ?? "null") as unknown,
  };
}
/** The document of the page makes elements and knows the focus. */
const pageOf = (body: PageElement) => body.ownerDocument;

beforeEach(() => {
  focus.now = undefined;
});
afterEach(async () => {
  setLanguage();
  await openKeys(keyPage());
});

describe("the dialog of the keys (REQ-106)", () => {
  it("shows each action of a player alone with its keys, and those that stay", async () => {
    const { dialog, keys, label } = await setup();
    expect(dialog.open).toBe(false);
    keys.open();
    expect(dialog.open).toBe(true);
    expect(dialog.attributes.get("aria-label")).toBe("Own keys");
    expect(label("Forward")).toBe("Forward: W or arrow up");
    expect(label("Run")).toBe("Run: Shift");
    expect(label("Get in and out")).toBe("Get in and out: F or Enter");
    expect(all(dialog, "kbd").map(textOf).slice(0, 4)).toEqual(["W", "↑", "S", "↓"]);
    const [actions, fixed] = all(dialog, "ul");
    expect(actions?.children).toHaveLength(24);
    expect(fixed?.children.map(textOf)).toEqual([
      ...["GVehicles", "USound", "MBig map", "HHelp", "IAbout", "OOptions", "LWhat's new"],
      ...["NSmall map", "EscClose"],
    ]);
  });

  it("changes a key with the keyboard alone, keeps it, and reads it out", async () => {
    const { keys, choose, label, status, focused, saved, press, row, click } = await setup();
    keys.open();
    row("Picnic").focus();
    // Nothing is waiting: the press goes on to the button, but not to the game.
    expect(press("Enter")).toEqual([false, true]);
    click(row("Picnic"));
    expect(label("Picnic")).toBe("Picnic: press a key");
    expect(status()).toBe("Press the new key for “Picnic”. Esc keeps the old one.");
    expect(press("KeyK")).toEqual([true, true]);
    expect([label("Picnic"), focused()]).toEqual(["Picnic: K", "Picnic: K"]);
    expect(status()).toBe("Picnic: K.");
    expect(ownKeys().keysOf("alone", "picnic")).toEqual(["KeyK"]);
    expect(saved()).toEqual({ version: 1, sets: { alone: { picnic: ["KeyK"] } } });
    choose("Forward", "ArrowUp");
    expect(status()).toBe("Forward: arrow up.");
  });

  it("takes the whole press: neither its repeats nor its end reach a button", async () => {
    const { keys, send, row, click, label } = await setup();
    keys.open();
    row("Horn").focus();
    // Enter is still down from the choice of the row.
    send("keydown", "Enter");
    click(row("Horn"));
    expect(send("keydown", "Enter", { repeat: true })).toEqual([true, true]);
    expect(send("keyup", "Enter")).toEqual([false, true]);
    expect(label("Horn")).toBe("Horn: press a key");
    expect(send("keydown", "Digit5")).toEqual([true, true]);
    expect(send("keydown", "Digit5", { repeat: true })).toEqual([true, true]);
    expect(send("keyup", "Digit5")).toEqual([true, true]);
    expect(send("keydown", "Digit5")).toEqual([false, true]);
    expect(label("Horn")).toBe("Horn: 5");
  });

  it("keeps the old key on Esc, and when the window or the dialog goes away", async () => {
    const { keys, press, row, click, label, status, heard, dialog, onClose, focused } =
      await setup();
    keys.open();
    click(row("Horn"));
    expect(press("Escape")).toEqual([true, true]);
    expect([label("Horn"), status(), focused()]).toEqual(["Horn: B", "", "Horn: B"]);
    // Now it closes the dialog, by the browser.
    expect(press("Escape")).toEqual([false, true]);
    click(row("Horn"));
    heard.get("blur")?.({});
    expect(label("Horn")).toBe("Horn: B");
    heard.get("blur")?.({});
    click(row("Horn"));
    dialog.close();
    expect(onClose).toHaveBeenCalledOnce();
    expect(label("Horn")).toBe("Horn: B");
    // A closed dialog leaves every key to the game.
    expect(press("KeyK")).toEqual([false, false]);
    expect(ownKeys().keysOf("alone", "honk")).toEqual(["KeyB"]);
  });

  it("forgets a key whose end another window got", async () => {
    const { keys, send, row, click, label, heard } = await setup();
    keys.open();
    click(row("Horn"));
    send("keydown", "KeyK");
    heard.get("blur")?.({});
    click(row("Picnic"));
    send("keydown", "KeyY");
    heard.get("blur")?.({});
    click(row("Fly up"));
    send("keydown", "KeyY");
    expect(label("Fly up")).toBe("Fly up: Y");
  });

  it("refuses the keys of the browser and of the menus, says why, and goes on waiting", async () => {
    const { keys, press, row, click, label, status } = await setup();
    keys.open();
    click(row("Horn"));
    press("F5");
    expect(status()).toBe("The browser or the system needs this key. Choose another one.");
    press("KeyM");
    expect(status()).toBe("M is always for “Big map”. Choose another key.");
    // Ctrl and W together close the tab: that is no W, and the browser gets it.
    expect(press("KeyW", { ctrlKey: true })).toEqual([false, true]);
    expect(status()).toBe("The browser or the system needs this key. Choose another one.");
    expect(label("Horn")).toBe("Horn: press a key");
    press("KeyK");
    expect(label("Horn")).toBe("Horn: K");
    // Without a question there is nothing to say about it.
    expect(press("KeyR", { ctrlKey: true })).toEqual([false, true]);
    expect(status()).toBe("Horn: K.");
  });

  it("names who has the key, and swaps when the player wants that", async () => {
    const { keys, choose, label, status, focused, dialog, click } = await setup();
    keys.open();
    choose("Horn", "KeyR");
    expect(status()).toBe("R is in use for: Repair the car. Swap the keys?");
    expect(focused()).toBe("Swap the keys");
    expect(label("Horn")).toBe("Horn: B");
    click(button(dialog, "Swap the keys"));
    expect([label("Horn"), label("Repair the car")]).toEqual(["Horn: R", "Repair the car: B"]);
    expect(status()).toBe("Horn: R. Repair the car: B.");
    expect(focused()).toBe("Horn: R");
    expect(() => button(dialog, "Swap the keys")).toThrow("no button");
  });

  it("leaves the keys as they are when the player does not want a swap", async () => {
    const { keys, choose, label, status, dialog, click, press, focused } = await setup();
    keys.open();
    choose("Horn", "KeyR");
    click(button(dialog, "Leave them"));
    expect([label("Horn"), status(), focused()]).toEqual(["Horn: B", "", "Horn: B"]);
    choose("Horn", "KeyR");
    // Esc answers the question and does not close the dialog.
    expect(press("Escape")).toEqual([true, true]);
    expect([label("Horn"), status()]).toEqual(["Horn: B", ""]);
  });

  it("says when a swap would only move the clash", async () => {
    const { keys, choose, label, status } = await setup();
    keys.open();
    // On the pogo stick Space jumps: a horn on Space clashes there.
    choose("Handbrake", "KeyB");
    expect(status()).toBe(
      "B is in use for: Horn. They cannot take the old key, which is also for: Big jump on the pogo stick, Fly up. Choose another key.",
    );
    expect(label("Handbrake")).toBe("Handbrake: press a key");
  });

  it("gives back the standard key of one action, with Delete or with the mouse", async () => {
    const { keys, choose, press, row, click, label, dialog, status, focused } = await setup();
    keys.open();
    const resets = () =>
      all(dialog, "button").filter((one) =>
        one.attributes.get("aria-label")?.startsWith("Standard key for"),
      );
    expect(resets()).toEqual([]);
    choose("Horn", "KeyK");
    expect(resets().map((one) => one.attributes.get("aria-label"))).toEqual([
      "Standard key for “Horn”",
    ]);
    row("Horn").focus();
    expect(press("Delete")).toEqual([true, true]);
    expect([label("Horn"), status()]).toEqual(["Horn: B", "Horn: B."]);
    choose("Horn", "KeyK");
    click(row("Horn"));
    press("Delete");
    expect(label("Horn")).toBe("Horn: B");
    choose("Horn", "KeyK");
    click(resets()[0] as TestElement);
    expect([label("Horn"), focused(), resets()]).toEqual(["Horn: B", "Horn: B", []]);
    // Elsewhere Delete is a key as any other.
    focus.now = undefined;
    expect(press("Delete")).toEqual([false, true]);
  });

  it("has the sets of both racers, where a key belongs to one action only", async () => {
    const { keys, set, choose, label, status, dialog, click, row } = await setup();
    keys.open();
    click(row("Horn"));
    set("Red");
    expect(status()).toBe("");
    expect(textOf(dialog)).toContain("For the race of two at one keyboard.");
    expect([label("Boost"), label("Give up")]).toEqual(["Boost: Q", "Give up: X"]);
    expect(all(dialog, "ul")[1]?.children.map(textOf)).toEqual(["EscPause", "USound"]);
    choose("Boost", "Slash");
    expect(status()).toBe("/ is in use for: Boost (Blue). Swap the keys?");
    click(button(dialog, "Swap the keys"));
    expect(status()).toBe("Boost: /. Boost (Blue): Q.");
    set("Blue");
    expect(label("Boost")).toBe("Boost: Q");
    set("One player");
    expect(textOf(dialog)).not.toContain("For the race of two");
    expect(label("Boost")).toBe("Boost: Shift");
  });

  it("gives back the standard keys of one set, and of all", async () => {
    const { keys, set, choose, dialog, click, saved, status, focused } = await setup();
    keys.open();
    choose("Horn", "KeyK");
    set("Red");
    choose("Boost", "Digit1");
    click(button(dialog, "Standard keys here"));
    expect(saved()).toMatchObject({ sets: { alone: { honk: ["KeyK"] }, red: {} } });
    expect([status(), focused()]).toEqual(["The standard keys are back.", "Standard keys here"]);
    // Whoever has such a key gives it back, and the dialog says so.
    set("Blue");
    choose("Boost", "KeyQ");
    click(button(dialog, "Swap the keys"));
    set("Red");
    click(button(dialog, "Standard keys here"));
    expect(status()).toBe("The standard keys are back. Boost (Blue): /.");
    click(button(dialog, "All standard keys"));
    expect([saved(), focused()]).toEqual([{ version: 1, sets: {} }, "All standard keys"]);
  });

  it("says when the browser does not keep the keys, which work all the same", async () => {
    const { keys, choose, status, label } = await setup({ blocked: true });
    keys.open();
    choose("Horn", "KeyK");
    expect(label("Horn")).toBe("Horn: K");
    expect(status()).toBe(
      "Horn: K. The browser does not keep your keys. They hold until you close the page.",
    );
  });

  it("shows an action that lost its key to a choice", async () => {
    const text = JSON.stringify({ version: 1, sets: { alone: { honk: ["KeyR"] } } });
    const { keys, label } = await setup({ text });
    keys.open();
    expect(label("Repair the car")).toBe("Repair the car: no key");
  });

  it("starts anew each time that it opens", async () => {
    const { keys, choose, dialog, status } = await setup();
    keys.open();
    choose("Horn", "KeyR");
    dialog.close();
    keys.open();
    expect(status()).toBe("");
    expect(() => button(dialog, "Swap the keys")).toThrow("no button");
  });

  it("has every word from the language of now (REQ-084)", async () => {
    const { keys, dialog, choose, set } = await setup();
    keys.open();
    set("Red");
    setLanguage(MARKED);
    /** The signs on the keys are the same in every language; the longest first. */
    const others = () =>
      strays(
        dialog,
        all(dialog, "kbd")
          .map(textOf)
          .sort((a, b) => b.length - a.length),
      );
    expect(others()).toEqual([]);
    set("⟦One player⟧");
    choose("⟦Horn⟧", "KeyR");
    expect(others()).toEqual([]);
  });
});
