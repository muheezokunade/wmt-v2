import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// SENTRY-3 (WMT-V2-APP-7, #27 19 Dec): "InvalidStateError: Transition was aborted because of invalid state.
// Document hidden". The browser throws it when a view transition starts while the tab is hidden.
type Transition = { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void> };

let visibility: DocumentVisibilityState = 'visible';
let started: Array<() => void>;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_LOOKS', 'true');
  localStorage.setItem('wmt.look', 'dusk');
  delete document.documentElement.dataset.look;
  started = [];
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  localStorage.clear();
  delete (document as { startViewTransition?: unknown }).startViewTransition;
});

const transitions = (make: (update: () => void) => Transition) => {
  (document as unknown as { startViewTransition: unknown }).startViewTransition = vi.fn((update: () => void) => {
    started.push(update);
    return make(update);
  });
};

describe('SENTRY-3: view transitions while the app is hidden', () => {
  it('hidden: no transition is started, and the look changes at once', async () => {
    transitions(() => ({ finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve() }));
    visibility = 'hidden';
    const { updateDocumentLook } = await import('./looks');
    updateDocumentLook('/today');
    expect(started).toHaveLength(0);
    expect(document.documentElement.dataset.look).toBe('dusk');
  });

  it('visible: the transition runs as before', async () => {
    transitions((update) => { update(); return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve() }; });
    const { updateDocumentLook } = await import('./looks');
    updateDocumentLook('/today');
    expect(started).toHaveLength(1);
    expect(document.documentElement.dataset.look).toBe('dusk');
  });

  it('a transition aborted anyway: its rejections are caught, and the look still changes', async () => {
    const aborted = () => Promise.reject(new DOMException('Transition was aborted because of invalid state. Document hidden', 'InvalidStateError'));
    transitions(() => ({ finished: aborted(), ready: aborted(), updateCallbackDone: aborted() }));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { updateDocumentLook } = await import('./looks');
      updateDocumentLook('/today');
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).not.toHaveBeenCalled();
      expect(document.documentElement.dataset.look).toBe('dusk');
      expect(document.documentElement.dataset.lookTransition).toBeUndefined();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a browser that throws on start: the look still changes', async () => {
    (document as unknown as { startViewTransition: unknown }).startViewTransition = vi.fn(() => { throw new DOMException('hidden', 'InvalidStateError'); });
    const { updateDocumentLook } = await import('./looks');
    expect(() => updateDocumentLook('/today')).not.toThrow();
    expect(document.documentElement.dataset.look).toBe('dusk');
  });
});
