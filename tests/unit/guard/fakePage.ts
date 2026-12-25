// SPDX-License-Identifier: GPL-3.0-or-later
/** A page with a clock that the test moves, for the guards of REQ-080. */
export function fakePage() {
  const target = new EventTarget();
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; work: () => void }>();
  return {
    target,
    page: {
      addEventListener: target.addEventListener.bind(target) as Window["addEventListener"],
      setTimeout(work: () => void, ms: number) {
        timers.set(next, { at: now + ms, work });
        return next++;
      },
      clearTimeout(id: number | undefined) {
        if (id !== undefined) timers.delete(id);
      },
    },
    get waiting() {
      return timers.size;
    },
    pass: (ms: number) => {
      now += ms;
      for (const [id, { at, work }] of [...timers]) {
        if (at > now) continue;
        timers.delete(id);
        work();
      }
    },
    send: (type: string, more: object = {}) => {
      const event = Object.assign(new Event(type, { cancelable: true }), more);
      target.dispatchEvent(event);
      return event;
    },
  };
}

/** Notes what the box says. */
export function fakeNotice() {
  const said: (readonly [string, string, boolean] | readonly [string])[] = [];
  return {
    said,
    say: (reason: string, text: string, again: boolean) => void said.push([reason, text, again]),
    clear: (reason: string) => void said.push([reason]),
  };
}
