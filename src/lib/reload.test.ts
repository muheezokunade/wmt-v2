import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdUpdates, RELOADED, RELOAD_EVERY_MS, reloadIfAllowed } from './reload';
import { onNewVersion } from '../app/appUpdate';
import { BOOT_FAILED_EVENT } from './newVersion';

beforeEach(() => {
  window.sessionStorage.clear();
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('BOOT-RECOVERY: whether the app may reload itself', () => {
  it('once in two minutes, whatever the reason: a missing file, then a new version', () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const reload = vi.fn();
    expect(reloadIfAllowed(reload)).toBe(true);
    vi.advanceTimersByTime(RELOAD_EVERY_MS - 1);
    expect(reloadIfAllowed(reload)).toBe(false);
    onNewVersion(reload);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(reloadIfAllowed(reload)).toBe(true);
  });

  it('never while a voice note is being recorded or waits to be sent', () => {
    const reload = vi.fn();
    const sent = holdUpdates();
    expect(reloadIfAllowed(reload)).toBe(false);
    sent();
    expect(reloadIfAllowed(reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const reload = vi.fn();
    expect(reloadIfAllowed(reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('never when it could not remember having done so', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    const reload = vi.fn();
    expect(reloadIfAllowed(reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('index.html, which runs before any of this has loaded, keeps the same rule', () => {
    const page = readFileSync('index.html', 'utf8');
    expect(page).toContain(`KEY = '${RELOADED}', EVERY = ${RELOAD_EVERY_MS};`);
    expect(page).toContain(`addEventListener('${BOOT_FAILED_EVENT}'`);
  });
});
