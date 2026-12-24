import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ignoreSecondTaps } from './secondTap';

// #830 (24 Dec): a double tap on "Use 100 coins instead" spent them: the sheet's own button came up under the finger.
let now = 10_000;
/** A finger: what the browser sends. `at` is when, in ms after the last one. */
function tap(on: Element, after: number, x = 200, y = 700, whileDown?: () => Element) {
  now += after;
  for (const type of ['pointerdown', 'click']) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 });
    Object.defineProperty(event, 'timeStamp', { value: now });
    on.dispatchEvent(event);
    on = whileDown?.() ?? on;
  }
}
const button = (label: string) => {
  const b = document.createElement('button');
  const words = document.createElement('span');
  words.textContent = label;
  b.append(words);
  const done = vi.fn();
  b.addEventListener('click', done);
  document.body.append(b);
  return { on: words, b, done };
};

beforeAll(() => { ignoreSecondTaps(); });
beforeEach(() => { now += 10_000; });
afterEach(() => { document.body.innerHTML = ''; });

describe('a quick second tap on the same spot', () => {
  it('does nothing when something else is there now, however long they go on tapping', () => {
    const ask = button('Use 100 coins instead');
    const spend = button('Use 100 coins');
    tap(ask.on, 0);
    expect(ask.done).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 8; i++) tap(spend.on, 200);
    expect(spend.done).not.toHaveBeenCalled();
    tap(spend.on, 600);
    expect(spend.done).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the button changes while the finger is on it', () => {
    const save = button('That’s me');
    const none = button('None of these');
    tap(save.on, 0, 200, 700, () => { save.b.remove(); return none.on; });
    expect(none.done).not.toHaveBeenCalled();
    tap(none.on, 600);
    expect(none.done).toHaveBeenCalledTimes(1);
  });

  it('still counts on the same button, as fast as anyone likes', () => {
    const next = button('Next page');
    for (let i = 0; i < 5; i++) tap(next.on, 90);
    expect(next.done).toHaveBeenCalledTimes(5);
  });

  it('still counts after a scroll that began there', () => {
    const list = button('Fajr');
    const row = button('Isha');
    now += 200;
    const start = new MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 700 });
    Object.defineProperty(start, 'timeStamp', { value: now });
    list.on.dispatchEvent(start);
    list.on.dispatchEvent(new Event('pointercancel', { bubbles: true }));
    tap(row.on, 300);
    expect(row.done).toHaveBeenCalledTimes(1);
  });

  it('still counts somewhere else on the screen', () => {
    const one = button('Fajr');
    const two = button('Dhuhr');
    tap(one.on, 0);
    tap(two.on, 150, 200, 640);
    expect(two.done).toHaveBeenCalledTimes(1);
  });

  it('never stops a key or a screen reader', () => {
    const ask = button('Use 100 coins instead');
    const spend = button('Use 100 coins');
    tap(ask.on, 0);
    tap(spend.on, 200);
    spend.b.click();
    expect(spend.done).toHaveBeenCalledTimes(1);
  });
});
