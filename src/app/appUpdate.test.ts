import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdUpdates, isBusy, onNewVersion, updateReady } from './appUpdate';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the app updates itself (D-16)', () => {
  it('reloads at once when nobody is typing or recording', () => {
    const reload = vi.fn();
    onNewVersion(reload, () => false);
    expect(reload).toHaveBeenCalledOnce();
    expect(updateReady()).toBe(false);
  });

  it('waits with a "New version ready" bar while busy', () => {
    const reload = vi.fn();
    onNewVersion(reload, () => true);
    expect(reload).not.toHaveBeenCalled();
    expect(updateReady()).toBe(true);
  });

  it('counts typing in a text field, not a focused button or checkbox', () => {
    document.body.innerHTML = '<input id="t" type="text"><textarea id="a"></textarea><button id="b">x</button><input id="c" type="checkbox">';
    const focus = (id: string) => (document.getElementById(id) as HTMLElement).focus();
    focus('t');
    expect(isBusy()).toBe(true);
    focus('a');
    expect(isBusy()).toBe(true);
    focus('b');
    expect(isBusy()).toBe(false);
    focus('c');
    expect(isBusy()).toBe(false);
  });

  it('counts a recording until it is released, once', () => {
    const release = holdUpdates();
    expect(isBusy()).toBe(true);
    release();
    release();
    expect(isBusy()).toBe(false);
  });
});
