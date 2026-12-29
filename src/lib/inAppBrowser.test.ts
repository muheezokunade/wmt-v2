import { afterEach, describe, expect, it } from 'vitest';
import { inAppBrowser, joinAddress, openOutside, signInAddress } from './inAppBrowser';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36';
afterEach(() => window.localStorage.clear());

describe('OPEN-OUTSIDE: is this another app’s own browser?', () => {
  it.each([
    ['Instagram on iPhone', `${IPHONE} Mobile/22C152 Instagram 361.0.0.35.82 (iPhone15,3; iOS 18_2; en_GB; scale=3.00)`, { app: 'Instagram', phone: 'iphone', canOpen: false }],
    ['Instagram on Android', `${ANDROID} Instagram 361.0.0.46.88 Android (34/14; 450dpi; samsung; SM-A546E)`, { app: 'Instagram', phone: 'android', canOpen: true }],
    ['Facebook on iPhone', `${IPHONE} Mobile/22C152 [FBAN/FBIOS;FBAV/493.0.0.33.98;FBDV/iPhone15,3]`, { app: 'Facebook', phone: 'iphone', canOpen: false }],
    ['Facebook on Android', `${ANDROID} [FB_IAB/FB4A;FBAV/493.0.0.60.105;]`, { app: 'Facebook', phone: 'android', canOpen: true }],
    ['Messenger on Android', `${ANDROID} [FB_IAB/Orca-Android;FBAV/489.0.0.50.80;]`, { app: 'Messenger', phone: 'android', canOpen: true }],
    ['WhatsApp on iPhone, if it says so', `${IPHONE} Mobile/15E148 WhatsApp/2.26.40`, { app: 'WhatsApp', phone: 'iphone', canOpen: false }],
    ['TikTok on iPhone', `${IPHONE} Mobile/15E148 musical_ly_37.8.0 BytedanceWebview/d8a21c6`, { app: 'TikTok', phone: 'iphone', canOpen: true }],
    ['an app that doesn’t say, on Android', ANDROID, { app: null, phone: 'android', canOpen: true }],
    ['an app that doesn’t say, on iPhone', `${IPHONE} Mobile/15E148`, { app: null, phone: 'iphone', canOpen: true }],
  ])('%s: yes', (_, agent, found) => expect(inAppBrowser(agent, false)).toEqual(found));

  it.each([
    ['Safari on iPhone', `${IPHONE} Version/18.2 Mobile/15E148 Safari/604.1`],
    ['Chrome on iPhone', `${IPHONE} CriOS/131.0.6778.134 Mobile/15E148 Safari/604.1`],
    ['Chrome on Android, and a link WhatsApp opens in it', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'],
    ['Samsung’s browser', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36'],
    ['Firefox on Android', 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0'],
    ['Opera Mini, built on Android’s in-app view', 'Mozilla/5.0 (Linux; U; Android 13; TECNO KJ5 Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.193 Mobile Safari/537.36 OPR/78.2.2254.71476'],
    ['Opera Mini, Extreme data saving', 'Opera/9.80 (Android; Opera Mini/80.0.2254/191.256; U; en) Presto/2.12.423 Version/12.16'],
    ['Edge on Android', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0'],
    ['Firefox on iPhone', `${IPHONE} FxiOS/133.0 Mobile/15E148 Safari/605.1.15`],
    ['Opera on iPhone', `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1 OPT/5.1.0`],
    ['the Google app on iPhone', `${IPHONE} GSA/350.0.698229112 Mobile/15E148 Safari/604.1`],
    ['a laptop', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'],
  ])('%s: no', (_, agent) => expect(inAppBrowser(agent, false)).toBeNull());

  it('WMT’s own icon on an iPhone doesn’t say "Safari" either, and is never taken for another app', () => {
    expect(inAppBrowser(`${IPHONE} Mobile/15E148`, true)).toBeNull();
  });
});

describe('OPEN-OUTSIDE: the way out', () => {
  it('Chrome on Android, with the page itself if Chrome isn’t there; Safari on iPhone', () => {
    const page = 'https://app.wemovetomorrow.com/signin?join=2027';
    expect(openOutside(page, 'android')).toBe('intent://app.wemovetomorrow.com/signin?join=2027#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fapp.wemovetomorrow.com%2Fsignin%3Fjoin%3D2027;end');
    expect(openOutside(page, 'iphone')).toBe('x-safari-https://app.wemovetomorrow.com/signin?join=2027');
  });
  it('the other browser gets the friend’s code, the wish to join, or the invite', () => {
    const at = 'https://app.example.test';
    expect(joinAddress('2027', at)).toBe(`${at}/join/2027`);
    expect(signInAddress(null, false, at)).toBe(`${at}/signin`);
    window.localStorage.setItem('wmt.friend', JSON.stringify({ code: 'ABCD2345', at: Date.now() }));
    expect(joinAddress('2027', at)).toBe(`${at}/join/2027?friend=ABCD2345`);
    expect(signInAddress(null, true, at)).toBe(`${at}/signin?join=2027&friend=ABCD2345`);
    expect(signInAddress('K7/x', true, at)).toBe(`${at}/invite/K7%2Fx`);
  });
});
