import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askServer, goodCopy, holdUpdates, isBusy, mendStoredCopies, openAfresh } from './reload';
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

  it('SAFARI-IMPORT: a broken stored copy: Try again mends the stored copies, then opens, only when WMT answers', async () => {
    const open = vi.fn();
    const mend = vi.fn(async () => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<script type="module" src="/x.js">')));
    expect(await openAfresh(undefined, open, true, mend)).toBe(true);
    expect(mend).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(mend.mock.invocationCallOrder[0]!).toBeLessThan(open.mock.invocationCallOrder[0]!);
  });

  it('SAFARI-IMPORT: with no answer from WMT, nothing is touched: she keeps the offline app', async () => {
    const open = vi.fn();
    const mend = vi.fn(async () => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await openAfresh(undefined, open, true, mend)).toBe(false);
    expect(mend).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  describe('SAFARI-IMPORT: mending the stored copies', () => {
    const ORIGIN = window.location.origin;
    const broken = `${ORIGIN}/assets/FamilyStrip-abc.js`, page = `${ORIGIN}/assets/FamilySpace-def.js`, other = `${ORIGIN}/assets/Goals-ghi.js`;
    // A Cache Storage with one cache, as Workbox keeps it: the empty copy, a good one, and one this page didn't ask for.
    function storage() {
      const kept = new Map<string, Response>([
        [broken, new Response('', { headers: { 'content-type': 'text/javascript' } })],
        [page, new Response('export const a = 1;', { headers: { 'content-type': 'text/javascript' } })],
        [other, new Response('export const b = 2;', { headers: { 'content-type': 'text/javascript' } })],
        [`${ORIGIN}/index.html`, new Response('<html></html>', { headers: { 'content-type': 'text/html' } })],
      ]);
      const cache = {
        keys: async () => [...kept.keys()].map((url) => new Request(url)),
        delete: async (request: Request) => kept.delete(request.url),
        match: async (request: Request) => kept.get(request.url)?.clone(),
        put: async (url: string, response: Response) => { kept.set(url, response); },
      } as unknown as Cache;
      return { kept, store: { keys: async () => ['workbox-precache-v2'], open: async () => cache } as unknown as CacheStorage };
    }

    it('fetches the page’s files past the browser’s cache and stores them; good copies it didn’t ask for stay', async () => {
      const { kept, store } = storage();
      const asked: Array<[string, RequestInit | undefined]> = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        asked.push([url, init]);
        return new Response('export const fixed = true;', { headers: { 'content-type': 'text/javascript' } });
      }));
      await mendStoredCopies(8000, () => [page, broken], store);
      // The empty copy in the browser's own cache is passed by: every fetch is cache: 'reload'.
      expect(asked.map(([url, init]) => [url, init?.cache])).toEqual([[page, 'reload'], [broken, 'reload']]);
      expect(await kept.get(broken)!.text()).toBe('export const fixed = true;');
      expect(kept.has(page)).toBe(true);
      // A good copy the page didn't ask for stays: Workbox wouldn't store it again until the next version.
      expect(await kept.get(other)!.text()).toBe('export const b = 2;');
      // Not an /assets/ file: the page itself stays, so the app still opens offline.
      expect(kept.has(`${ORIGIN}/index.html`)).toBe(true);
    });

    it('another stored copy that is empty or a page is deleted too, and left for the network', async () => {
      const { kept, store } = storage();
      const bad = `${ORIGIN}/assets/Bad-jkl.js`, html = `${ORIGIN}/assets/Html-mno.css`;
      kept.set(bad, new Response('', { headers: { 'content-type': 'text/javascript' } }));
      kept.set(html, new Response('<html></html>', { headers: { 'content-type': 'text/html' } }));
      const fetched = vi.fn(async () => new Response('ok', { headers: { 'content-type': 'text/javascript' } }));
      vi.stubGlobal('fetch', fetched);
      await mendStoredCopies(8000, () => [broken], store);
      expect([kept.has(bad), kept.has(html), kept.has(other), kept.has(page)]).toEqual([false, false, true, true]);
      expect(fetched).toHaveBeenCalledTimes(1);
    });

    it('a file that comes back as a page, empty, or refused isn’t stored', async () => {
      const { kept, store } = storage();
      const answers: Record<string, Response> = {
        [broken]: new Response('<html>Not found</html>', { headers: { 'content-type': 'text/html' } }),
        [page]: new Response('', { headers: { 'content-type': 'text/javascript' } }),
        [other]: new Response('x', { status: 500 }),
      };
      vi.stubGlobal('fetch', vi.fn(async (url: string) => answers[url]!));
      await mendStoredCopies(8000, () => [broken, page, other], store);
      expect([kept.has(broken), kept.has(page), kept.has(other)]).toEqual([false, false, false]);
    });

    it('keeps the worker, so the phone’s push subscription stays', async () => {
      const unregister = vi.fn();
      vi.stubGlobal('navigator', { ...navigator, onLine: true, serviceWorker: { controller: {}, getRegistrations: async () => [{ unregister }] } });
      const { store } = storage();
      vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', { headers: { 'content-type': 'text/javascript' } })));
      await mendStoredCopies(8000, () => [broken], store);
      expect(unregister).not.toHaveBeenCalled();
    });

    it('goodCopy: answered, not HTML, not empty', async () => {
      expect(await goodCopy(new Response('a', { headers: { 'content-type': 'text/javascript' } }))).toBe(true);
      expect(await goodCopy(new Response('', { headers: { 'content-type': 'text/javascript' } }))).toBe(false);
      expect(await goodCopy(new Response('<p>', { headers: { 'content-type': 'text/html; charset=utf-8' } }))).toBe(false);
      expect(await goodCopy(new Response('a', { status: 404 }))).toBe(false);
    });
  });

  it('SAFARI-IMPORT: index.html’s own Try again mends the copies too, only after WMT answered', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain("if (broken && answer !== 'none') { await mendCopies(); location.reload(); return; }");
    expect(html).toContain('broken = Boolean(detail.broken)');
    expect(html).not.toContain('unregister');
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
