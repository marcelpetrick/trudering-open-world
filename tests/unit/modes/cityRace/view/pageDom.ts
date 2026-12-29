// SPDX-License-Identifier: GPL-3.0-or-later
// The page as the two dialogs of the city race need it: a focus, values, and events with their facts.
import { all, TestElement, textOf } from "../../../ui/testDom";

type Listener = (event: object) => void;

export class PageElement extends TestElement {
  static focused: PageElement | undefined;
  value = "";
  disabled = false;
  open = false;
  readonly heard = new Map<string, Listener>();
  override readonly ownerDocument = {
    createElement: (tag: string) => new PageElement(tag),
    querySelectorAll: () => [],
    get activeElement() {
      return PageElement.focused;
    },
  };

  override addEventListener(type: string, listener: Listener) {
    this.heard.set(type, listener);
  }
  /** Tells the listener; the answer says what the page did with the event. */
  fire(type: string, facts: object = {}) {
    const done = { prevented: false, stopped: false };
    const listener = this.heard.get(type);
    if (!listener) throw new Error(`nobody listens to ${type}`);
    listener({
      ...facts,
      preventDefault: () => (done.prevented = true),
      stopPropagation: () => (done.stopped = true),
    });
    return done;
  }
  focus() {
    PageElement.focused = this;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
}

/** The elements with this tag, or with this class. */
const ours = (found: readonly TestElement[]) =>
  found.filter((element): element is PageElement => element instanceof PageElement);
export const tagged = (element: TestElement, tag: string) => ours(all(element, tag));
export function classed(element: TestElement, name: string): PageElement[] {
  const own = element.attributes.get("class")?.split(" ").includes(name) ? [element] : [];
  return [...ours(own), ...element.children.flatMap((child) => classed(child, name))];
}
export function one(found: readonly PageElement[]): PageElement {
  const [first, ...more] = found;
  if (!first || more.length > 0) throw new Error(`${found.length} elements`);
  return first;
}
/** The button with this text. */
export const pressed = (element: TestElement, text: string) =>
  one(tagged(element, "button").filter((button) => textOf(button) === text));
