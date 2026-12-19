import { afterEach, describe, expect, it, vi } from 'vitest';
import { activateWaiting, holdUpdates, isBusy, onNewVersion, updateReady, watchForWaiting } from './appUpdate';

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

describe('a waiting worker is told to take over (D-16 live bug)', () => {
  function fakeRegistration() {
    const listeners: Record<string, () => void> = {};
    const workerListeners: Record<string, () => void> = {};
    const installing = {
      state: 'installing',
      addEventListener: (type: string, fn: () => void) => (workerListeners[type] = fn),
      postMessage: vi.fn(),
    };
    const reg = {
      waiting: null as null | { postMessage: ReturnType<typeof vi.fn> },
      installing: null as null | typeof installing,
      addEventListener: (type: string, fn: () => void) => (listeners[type] = fn),
    };
    return { reg, installing, listeners, workerListeners };
  }

  it('sends SKIP_WAITING to a worker already waiting when the app opens', () => {
    const { reg } = fakeRegistration();
    const waiting = { postMessage: vi.fn() };
    reg.waiting = waiting;
    watchForWaiting(reg as never, () => true);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('sends SKIP_WAITING once a new worker finishes installing', () => {
    const { reg, installing, listeners, workerListeners } = fakeRegistration();
    watchForWaiting(reg as never, () => true);
    reg.installing = installing;
    listeners.updatefound?.();
    installing.state = 'installed';
    reg.waiting = installing;
    workerListeners.statechange?.();
    expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('leaves a first install alone (no page to replace)', () => {
    const { reg } = fakeRegistration();
    const waiting = { postMessage: vi.fn() };
    reg.waiting = waiting;
    activateWaiting(reg as never, () => false);
    expect(waiting.postMessage).not.toHaveBeenCalled();
  });

  // SENTRY-2 (WMT-V2-APP-8): 139 events a day of "Cannot read properties of undefined (reading 'waiting')".
  it('SENTRY-2: no registration (a private window, an in-app browser): nothing happens, nothing throws', () => {
    expect(() => activateWaiting(undefined, () => true)).not.toThrow();
    expect(() => activateWaiting(null, () => true)).not.toThrow();
    expect(() => watchForWaiting(undefined, () => true)).not.toThrow();
    expect(() => watchForWaiting(null, () => true)).not.toThrow();
  });
});
