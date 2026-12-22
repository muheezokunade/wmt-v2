import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activateWaiting, AWAY_MS, holdUpdates, isBusy, onNewVersion, safeWhileAway, updateReady, updateWhileAway, watchForWaiting } from './appUpdate';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the app updates itself (D-16)', () => {
  it('NO-SELF-RELOAD: a new version shows the bar and never reloads by itself in front of the member', () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    const stop = updateWhileAway(reload, () => true);
    onNewVersion();
    expect(updateReady()).toBe(true);
    vi.advanceTimersByTime(60 * 60_000);
    expect(reload).not.toHaveBeenCalled();
    stop();
    vi.useRealTimers();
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

describe('NO-SELF-RELOAD: a new version is taken while nobody is looking', () => {
  let sight: 'visible' | 'hidden' = 'visible';
  const see = (state: 'visible' | 'hidden') => {
    sight = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  beforeEach(() => {
    vi.useFakeTimers();
    sight = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => sight);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads it after the app has been away for a while, not on a quick switch', () => {
    const reload = vi.fn();
    const stop = updateWhileAway(reload, () => true);
    onNewVersion();
    see('hidden');
    vi.advanceTimersByTime(AWAY_MS - 1);
    see('visible');
    vi.advanceTimersByTime(AWAY_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    see('hidden');
    vi.advanceTimersByTime(AWAY_MS);
    expect(reload).toHaveBeenCalledOnce();
    stop();
  });

  it('leaves the page alone when something would be lost', () => {
    const reload = vi.fn();
    const stop = updateWhileAway(reload, () => false);
    onNewVersion();
    see('hidden');
    vi.advanceTimersByTime(AWAY_MS * 5);
    expect(reload).not.toHaveBeenCalled();
    stop();
  });

  it('a phone that froze the app and wakes it late does not reload as the member returns', () => {
    const reload = vi.fn();
    let run: () => void = () => undefined;
    const stop = updateWhileAway(reload, () => true);
    onNewVersion();
    const timer = vi.spyOn(window, 'setTimeout').mockImplementation(((fn: () => void) => { run = fn; return 1; }) as never);
    see('hidden');
    timer.mockRestore();
    vi.setSystemTime(Date.now() + 60 * 60_000);
    run();
    expect(reload).not.toHaveBeenCalled();
    stop();
  });

  it('is safe only on a main screen with nothing open, typed or under way', () => {
    expect(safeWhileAway(document, '/today')).toBe(true);
    expect(safeWhileAway(document, '/grow/quran')).toBe(true);
    for (const path of ['/signin', '/you/membership', '/goals/new', '/today/close', '/grow/quran/read', '/join/2027', '/community/new']) {
      expect(safeWhileAway(document, path), path).toBe(false);
    }
    document.body.innerHTML = '<div role="dialog">A sheet</div>';
    expect(safeWhileAway(document, '/today')).toBe(false);
    document.body.innerHTML = '<iframe title="Pay"></iframe>';
    expect(safeWhileAway(document, '/today')).toBe(false);
    document.body.innerHTML = '<audio></audio>';
    expect(safeWhileAway(document, '/today')).toBe(true);
    Object.defineProperty(document.querySelector('audio'), 'paused', { value: false });
    expect(safeWhileAway(document, '/today')).toBe(false);
  });

  it('keeps a screen something was typed on, even after the cursor has left the field', () => {
    window.history.pushState({}, '', '/community');
    const stop = updateWhileAway(vi.fn());
    document.body.innerHTML = '<textarea></textarea>';
    expect(safeWhileAway()).toBe(true);
    document.querySelector('textarea')?.dispatchEvent(new Event('input', { bubbles: true }));
    expect(safeWhileAway()).toBe(false);
    expect(safeWhileAway(document, '/today')).toBe(true);
    stop();
    window.history.pushState({}, '', '/');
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
