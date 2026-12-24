import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, SPACE_DOMAIN } from '../../workers/shared/spaceHost';
import { APP_ORIGIN, MAIN_ORIGIN, endOldApp, onMainAddress, whereItOpens } from './mainAddress';
import { keepFriendCode, readFriendCode } from './friendCode';

const at = (address: string, friend: string | null = null) => whereItOpens(new URL(address), friend);

describe('wemovetomorrow.com holds the pages people read, and sends the rest to the app', () => {
  it('is the address the rest of the app knows', () => {
    expect(MAIN_ORIGIN).toBe('https://' + SPACE_DOMAIN);
    expect(APP_ORIGIN).toBe('https://' + APP_HOST);
    expect(['wemovetomorrow.com', 'www.wemovetomorrow.com', 'WWW.wemovetomorrow.com'].map(onMainAddress)).toEqual([true, true, true]);
    expect(['app.wemovetomorrow.com', 'wmt-v2.pages.dev', 'localhost', 'noor.wemovetomorrow.com', 'wemovetomorrow.com.example.test'].map(onMainAddress)).toEqual([false, false, false, false, false]);
  });

  it('never moves anyone on any other address', () => {
    for (const host of ['app.wemovetomorrow.com', 'wmt-v2.pages.dev', 'localhost:5173']) {
      for (const path of ['/', '/today', '/join/2027', '/rant?post=1', '/resources/']) expect(at(`https://${host}${path}`)).toBeNull();
    }
  });

  it.each(['/', '/about', '/about/', '/how-it-works', '/how-it-works#belts', '/rules/', '/manifesto', '/privacy/', '/terms', '/contact',
    '/events/goal-setting-night-2027', '/goal-setting-night', '/?utm_source=whatsapp'])('%s opens there', (path) => {
    expect(at(MAIN_ORIGIN + path)).toBeNull();
  });

  it('www goes to the plain address, once', () => {
    expect(at('https://www.wemovetomorrow.com/rules?a=1#leave')).toBe('https://wemovetomorrow.com/rules?a=1#leave');
    expect(at('https://www.wemovetomorrow.com/today')).toBe('https://app.wemovetomorrow.com/today');
  });

  it('joining, signing in and the app itself open on the app\'s address, with everything after the name', () => {
    expect(at(MAIN_ORIGIN + '/join/2027?friend=K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    expect(at(MAIN_ORIGIN + '/signin')).toBe('https://app.wemovetomorrow.com/signin');
    expect(at(MAIN_ORIGIN + '/today/item/1?a=b#c')).toBe('https://app.wemovetomorrow.com/today/item/1?a=b#c');
    expect(at(MAIN_ORIGIN + '/invite/abc')).toBe('https://app.wemovetomorrow.com/invite/abc');
    expect(at(MAIN_ORIGIN + '/verify/WMT-1')).toBe('https://app.wemovetomorrow.com/verify/WMT-1');
    expect(at(MAIN_ORIGIN + '/no-such-page')).toBe('https://app.wemovetomorrow.com/no-such-page');
  });

  it('a friend\'s code kept here goes along to Join, since the other address can\'t read it', () => {
    expect(at(MAIN_ORIGIN + '/join/2027', 'K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    expect(at(MAIN_ORIGIN + '/join/2027?friend=ABCDEFGH', 'K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=ABCDEFGH');
    expect(at(MAIN_ORIGIN + '/signin', 'K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/signin');
  });

  // Reviewer, 24 Dec: a friend's link and an invite link opened on the main address arrive on app. with their code.
  it('a friend\'s link and an invite link, opened here, arrive on the app\'s address with their code', () => {
    // The friend's link as shared, but on the main address: straight across, code and all.
    expect(at(MAIN_ORIGIN + '/join/2027?friend=K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    expect(at('https://www.wemovetomorrow.com/join/2027?friend=K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    // Landed on the home page with a code: it stays here, is kept (main.tsx's keepFriendCode), and goes along when she taps Join.
    expect(at(MAIN_ORIGIN + '/?friend=K7MQ2RXA')).toBeNull();
    window.localStorage.clear();
    expect(keepFriendCode('?friend=K7MQ2RXA')).toBe('K7MQ2RXA');
    expect(at(MAIN_ORIGIN + '/join/2027', readFriendCode())).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    expect(at(MAIN_ORIGIN + '/2027', readFriendCode())).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    window.localStorage.clear();
    // An invite link keeps its code in the path, and anything after it.
    expect(at(MAIN_ORIGIN + '/invite/K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/invite/K7MQ2RXA');
    expect(at('https://www.wemovetomorrow.com/invite/K7MQ2RXA?x=1#top')).toBe('https://app.wemovetomorrow.com/invite/K7MQ2RXA?x=1#top');
  });

  it('the old app\'s sign-up and sign-in pages open Join and sign-in, never "not found"', () => {
    expect(at(MAIN_ORIGIN + '/signup')).toBe('https://app.wemovetomorrow.com/join/2027');
    expect(at(MAIN_ORIGIN + '/signup', 'K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
    expect(at(MAIN_ORIGIN + '/login?onboarding=continue')).toBe('https://app.wemovetomorrow.com/signin');
    expect(at('https://www.wemovetomorrow.com/forgot-password')).toBe('https://app.wemovetomorrow.com/signin');
  });

  it('the old app\'s addresses open what took their place', () => {
    expect(at(MAIN_ORIGIN + '/2027')).toBe('https://app.wemovetomorrow.com/join/2027');
    for (const old of ['/home', '/checklist', '/dashboard', '/leaderboard/', '/journal', '/family', '/notifications']) {
      expect(at(MAIN_ORIGIN + old)).toBe('https://app.wemovetomorrow.com/today');
    }
    expect(at(MAIN_ORIGIN + '/rant?post=0b6c')).toBe('https://app.wemovetomorrow.com/community');
    expect(at(MAIN_ORIGIN + '/belt-system')).toBe('https://wemovetomorrow.com/how-it-works#belts');
    expect(at(MAIN_ORIGIN + '/resources/')).toBe('https://wemovetomorrow.com/how-it-works');
    expect(at(MAIN_ORIGIN + '/muslim-accountability-community/')).toBe('https://wemovetomorrow.com/about');
  });

  it('never sends anyone round in a circle, or off our addresses', () => {
    for (const path of ['/', '/2027', '/home', '/belt-system', '/resources', '/rant', '/join/2027', '//evil.example/x', '/\\evil.example', '/signup', '/muslim-accountability-community']) {
      const first = at(MAIN_ORIGIN + path);
      if (!first) continue;
      expect([MAIN_ORIGIN, APP_ORIGIN]).toContain(new URL(first).origin);
      expect(at(first)).toBeNull();
    }
  });
});

describe('the old app\'s own copy on a phone', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is taken off: its worker and what it kept', async () => {
    const unregister = vi.fn(async () => true), gone: string[] = [];
    vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => [{ unregister }, { unregister }] } });
    vi.stubGlobal('caches', { keys: async () => ['wmt-pages', 'workbox-precache-v2-https://wemovetomorrow.com/'], delete: async (name: string) => gone.push(name) });
    await endOldApp();
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(gone).toEqual(['wmt-pages', 'workbox-precache-v2-https://wemovetomorrow.com/']);
  });
  it('and a browser without either is left alone', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('caches', undefined);
    await expect(endOldApp()).resolves.toBeUndefined();
  });
});
