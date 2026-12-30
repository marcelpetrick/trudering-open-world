// SPDX-License-Identifier: GPL-3.0-or-later
// Vitest runs before Chromium is installed, so the UI tests record the DOM calls.
export class TestElement {
  readonly children: TestElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, () => void>();
  readonly ownerDocument: {
    createElement(tag: string): TestElement;
    querySelectorAll?(): readonly TestElement[];
  } = {
    createElement: (tag: string) => new TestElement(tag),
    querySelectorAll: () => [],
  };
  textContent = "";
  className = "";
  /** The state of a checkbox or a radio button. */
  checked = false;
  hidden = false;
  readonly style: { width?: string } = {};

  constructor(readonly tag: string) {}

  private parent: TestElement | undefined;

  append(...children: TestElement[]) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }

  remove() {
    const list = this.parent?.children ?? [];
    list.splice(list.indexOf(this), 1);
  }

  insertBefore(child: TestElement, next: TestElement) {
    this.children.splice(this.children.indexOf(next), 0, child);
  }

  prepend(...children: TestElement[]) {
    this.children.unshift(...children);
  }

  replaceChildren(...children: TestElement[]) {
    this.children.splice(0, this.children.length, ...children);
  }

  /** Finds a direct child by its id: "#name". */
  querySelector(selector: string): { remove(): void } | null {
    const at = this.children.findIndex((child) => `#${child.attributes.get("id")}` === selector);
    return at < 0 ? null : { remove: () => void this.children.splice(at, 1) };
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
}

/** The element and all its descendants with this tag, in document order. */
export function all(element: TestElement, tag: string): TestElement[] {
  return [
    ...(element.tag === tag ? [element] : []),
    ...element.children.flatMap((child) => all(child, tag)),
  ];
}

/** The text of the element and of all its descendants, in document order. */
export function textOf(element: TestElement): string {
  return element.textContent + element.children.map(textOf).join("");
}

/** The element right after the h3 with this title. */
export function section(dialog: TestElement, title: string): TestElement {
  const index = dialog.children.findIndex(
    (child) => child.tag === "h3" && child.textContent === title,
  );
  const next = dialog.children[index + 1];
  if (index < 0 || !next) throw new Error(`no section ${title}`);
  return next;
}

/** The button with this text, or an error. */
export function button(element: TestElement, text: string): TestElement {
  const found = all(element, "button").find((candidate) => candidate.textContent === text);
  if (!found) throw new Error(`no button ${text}`);
  return found;
}
