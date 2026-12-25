import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askServer, holdUpdates, isBusy, openAfresh } from './reload';
import { onNewVersion, updateOffered } from '../app/appUpdate';
import { BOOT_FAILED_EVENT } from './newVersion';

const page = (entry: string) => new Response(`<script type="module" src="${entry}"></script>`);
const server = vi.fn<typeof fetch>();
beforeEach(() => {
  document.head.innerHTML = '<script type="module" src="/assets/index-a.js"></script>';
  vi.stubGlobal('fetch', server.mockReset());
});
afterEach(() => {
  document.head.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('what our server says now', () => {
  it('the version she has, or a new one, asked past every cache', async () => {
    server.mockResolvedValueOnce(page('/assets/index-a.js'));
    expect(await askServer()).toBe('same');
    server.mockResolvedValueOnce(page('/assets/index-b.js'));
    expect(await askServer()).toBe('new');
    expect(server).toHaveBeenLastCalledWith(expect.stringMatching(/^\/\?asked=\d+$/), expect.objectContaining({ cache: 'no-store' }));
  });

  it('nothing: refused, an error of its own, no reply in 8 seconds, or offline', async () => {
    server.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await askServer()).toBe('none');
    server.mockResolvedValueOnce(new Response('', { status: 503 }));
    expect(await askServer()).toBe('none');
    vi.useFakeTimers();
    server.mockImplementationOnce((_, init) => new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(new DOMException('late', 'AbortError')))));
    const late = askServer();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await late).toBe('none');
    server.mockClear();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await askServer()).toBe('none');
    expect(server).not.toHaveBeenCalled();
  });
});

describe('NO-SELF-RELOAD', () => {
  it('her tap opens the app afresh only when WMT answers', async () => {
    const open = vi.fn();
    server.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await openAfresh(undefined, open)).toBe(false);
    expect(open).not.toHaveBeenCalled();
    server.mockResolvedValueOnce(page('/assets/index-a.js'));
    expect(await openAfresh('/today', open)).toBe(true);
    expect(open).toHaveBeenCalledExactlyOnceWith('/today');
  });

  it('the installed app opens from the phone, line or no line', async () => {
    vi.stubGlobal('navigator', { onLine: false, serviceWorker: { controller: {} } });
    const open = vi.fn();
    expect(await openAfresh(undefined, open)).toBe(true);
    expect(server).not.toHaveBeenCalled();
  });

  it('SAFARI-IMPORT: a broken stored copy: Try again drops the stored copies, then opens, only when WMT answers', async () => {
    const open = vi.fn();
    const drop = vi.fn(async () => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<script type="module" src="/x.js">')));
    expect(await openAfresh(undefined, open, true, drop)).toBe(true);
    expect(drop).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(drop.mock.invocationCallOrder[0]!).toBeLessThan(open.mock.invocationCallOrder[0]!);
  });

  it('SAFARI-IMPORT: with no answer from WMT, nothing is dropped: she keeps the offline app', async () => {
    const open = vi.fn();
    const drop = vi.fn(async () => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await openAfresh(undefined, open, true, drop)).toBe(false);
    expect(drop).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('SAFARI-IMPORT: index.html’s own Try again drops the copies too, only after WMT answered', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain("if (broken && answer !== 'none') { await dropCopies(); location.reload(); return; }");
    expect(html).toContain('broken = Boolean(detail.broken)');
  });

  it('a new version only shows the bar', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    onNewVersion();
    expect(updateOffered()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it('knows a voice note is being recorded or waits to be sent', () => {
    const sent = holdUpdates();
    expect(isBusy()).toBe(true);
    sent();
    expect(isBusy()).toBe(false);
  });

  it('index.html, which runs before any of this has loaded, listens for the same event', () => {
    expect(readFileSync('index.html', 'utf8')).toContain(`addEventListener('${BOOT_FAILED_EVENT}'`);
  });
});
