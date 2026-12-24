// SPDX-License-Identifier: GPL-3.0-or-later
// The page parts that the big map needs: a canvas with a size on the page that records its calls,
// a dialog that opens and closes, and events with a place.
import { TestElement } from "./testDom";

export type Call = [name: string, ...args: unknown[]];

function recorder(calls: Call[], ink: Record<string, unknown>) {
  return new Proxy(ink, {
    get: (target, name: string) => {
      if (name in target) return target[name];
      if (name === "measureText") return (text: string) => ({ width: 7 * text.length });
      return (...args: unknown[]) => {
        const colour = name === "fill" || name === "fillText" ? ink.fillStyle : ink.strokeStyle;
        calls.push([name, ...args, colour]);
      };
    },
  });
}

export class MapElement extends TestElement {
  readonly calls: Call[] = [];
  readonly #context = recorder(this.calls, {});
  readonly captured: number[] = [];
  clientWidth = 0;
  clientHeight = 0;
  width = 0;
  height = 0;
  open = false;
  override readonly ownerDocument = {
    createElement: (tag: string): MapElement => {
      const element = new MapElement(tag);
      this.made.push(element);
      return element;
    },
  };

  constructor(
    tag: string,
    readonly made: MapElement[] = [],
  ) {
    super(tag);
  }

  getContext() {
    return this.#context;
  }
  getBoundingClientRect() {
    return { left: 10, top: 20 };
  }
  setPointerCapture(id: number) {
    this.captured.push(id);
  }
  /** Sends an event to the listener; true when the page's own action was prevented. */
  send(type: string, event: object = {}): boolean {
    let prevented = false;
    const listener = this.listeners.get(type) as ((event: object) => void) | undefined;
    if (!listener) throw new Error(`nothing listens to ${type}`);
    listener({ target: this, preventDefault: () => (prevented = true), ...event });
    return prevented;
  }
  named(name: string) {
    return this.calls.filter(([call]) => call === name).map(([, ...args]) => args);
  }
}

/** The element as one with the calls above, or an error. */
export function mapPart(element: TestElement | undefined): MapElement {
  if (!(element instanceof MapElement)) throw new Error("no such part");
  return element;
}
