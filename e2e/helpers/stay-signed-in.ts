import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * SESS-01: a made-up member whose phone is closed and opened over days, and a stand-in for Supabase Auth that gives
 * each refresh token once, as the real one does. Nothing here reaches a real service.
 */
const user = { id: 'a5000000-0000-4000-8000-0000000000e1', email: 'sess01@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T08:00:00Z' };
const space = { id: 'a5000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

type Mode = 'ok' | 'offline' | 'busy' | 'refused';
type Phone = { state: Awaited<ReturnType<BrowserContext['storageState']>> | undefined; now: number };

/** The sign-ins Supabase knows for this member, one per device. */
export class Account {
  live = new Set<string>();
  /** The devices our server would push to. */
  pushTo = new Set<string>();
  private made = 0;
  next(old?: string) { if (old) this.live.delete(old); this.made += 1; const token = `refresh-${this.made}`; this.live.add(token); return token; }
}

export class Member {
  /** How Supabase answers: normally, not at all, "too many requests", or that this sign-in has been ended. */
  mode: Mode = 'ok';
  refreshes = 0;
  codesAsked = 0;
  signOuts = 0;
  /** Reads sent without the member's own sign-in, which the database would answer with nothing. */
  anonymousReads = 0;
  private live = '';
  /** Set to give this device notifications. The subscription is the browser's, so it outlives the app. */
  push: { endpoint: string; here: boolean } | null = null;
  private phone: Phone = { state: undefined, now: Date.parse('2027-01-04T08:00:00Z') };
  private context: BrowserContext | null = null;

  constructor(private browser: Browser, private baseURL: string, readonly account = new Account()) {}

  private session() {
    const exp = Math.floor(this.phone.now / 1000) + 3600;
    return {
      access_token: [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: user.id, role: 'authenticated', exp }), 'test'].join('.'),
      refresh_token: this.live, token_type: 'bearer', expires_in: 3600, expires_at: exp, user,
    };
  }

  /** Opens the app as a phone does after it was closed: what was in localStorage is there, sessionStorage is not. */
  async open(later = 0, path = '/today'): Promise<Page> {
    if (this.context) { this.phone.state = await this.context.storageState(); await this.context.close(); }
    this.phone.now += later;
    this.context = await this.browser.newContext({ baseURL: this.baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block', storageState: this.phone.state });
    const page = await this.context.newPage();
    await this.context.exposeFunction('wmtPush', (end: boolean) => { if (end && this.push) this.push.here = false; return this.push?.here ? this.push.endpoint : null; });
    await page.addInitScript(() => {
      const device = (window as unknown as { wmtPush: (end: boolean) => Promise<string | null> }).wmtPush;
      const getSubscription = async () => { const endpoint = await device(false); return endpoint && { endpoint, unsubscribe: async () => { await device(true); return true; } }; };
      navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription } }) as unknown as ServiceWorkerRegistration;
    });
    await page.clock.install({ time: this.phone.now });
    await page.route('**/auth/v1/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (this.mode === 'offline') return route.abort('internetdisconnected');
      if (url.pathname.endsWith('/otp')) { this.codesAsked += 1; return route.fulfill({ status: 200, headers: cors, json: {} }); }
      if (url.pathname.endsWith('/verify')) { this.live = this.account.next(); return route.fulfill({ status: 200, headers: cors, json: this.session() }); }
      if (url.pathname.endsWith('/logout')) {
        this.signOuts += 1;
        if (url.searchParams.get('scope') === 'local') this.account.live.delete(this.live);
        else this.account.live.clear();
        return route.fulfill({ status: 204, headers: cors });
      }
      if (url.pathname.endsWith('/token')) {
        if (this.mode === 'busy') return route.fulfill({ status: 429, headers: cors, json: { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' } });
        const sent = (request.postDataJSON() as { refresh_token?: string }).refresh_token;
        if (this.mode === 'refused' || !sent || !this.account.live.has(sent)) return route.fulfill({ status: 400, headers: cors, json: { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' } });
        this.refreshes += 1;
        this.live = this.account.next(sent);
        return route.fulfill({ status: 200, headers: cors, json: this.session() });
      }
      return route.fulfill({ status: 200, headers: cors, json: user });
    });
    await page.route('**/rest/v1/**', async (route) => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname;
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (this.mode === 'offline') return route.abort('internetdisconnected');
      const mine = (request.headers().authorization ?? '').includes(b64({ alg: 'HS256', typ: 'JWT' }) + '.' ) && (request.headers().authorization ?? '').endsWith('.test');
      if (endpoint.endsWith('/rpc/verify_certificate')) return route.fulfill({ status: 200, headers: cors, json: null });
      // JOIN-SWITCH: the sign-in page asks whether sign-ups are open. Public, and nothing of the member's.
      if (endpoint.endsWith('/rpc/season_open')) return route.fulfill({ status: 200, headers: cors, json: true });
      if (mine && endpoint.endsWith('/rpc/remove_push_subscription')) { this.account.pushTo.delete((request.postDataJSON() as { p_endpoint: string }).p_endpoint); return route.fulfill({ status: 204, headers: cors }); }
      if (mine && endpoint.endsWith('/push_subscriptions')) return route.fulfill({ status: 200, headers: cors, json: [...this.account.pushTo].map((to) => ({ endpoint: to, p256dh: 'k', auth: 'a', user_agent: null })) });
      if (!mine) { this.anonymousReads += 1; return route.fulfill({ status: 200, headers: cors, json: [] }); }
      const day = new Date(this.phone.now).toISOString().slice(0, 10);
      let value: unknown = request.headers().accept?.includes('object+json') ? null : [];
      if (endpoint.endsWith('/memberships')) value = [{ role: 'member', space }];
      if (endpoint.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2027-01-01T08:00:00Z' };
      if (endpoint.endsWith('/my_day')) value = {
        day, now: new Date(this.phone.now).toISOString(), lock_at: `${day}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
        tasks: [{ id: 'sess-task', title: 'Read a page', anchor: 'evening', at_time: null, must: false, goal_id: 'sess-goal', pillar: 'learning', done: false }],
        result: null, yesterday: null, stats: { coins: 0, xp: 10, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
      };
      return route.fulfill({ status: 200, headers: cors, json: value });
    });
    await page.goto(path);
    return page;
  }

  /** Signs in with an email code, as a member does. */
  async signIn({ keep = true } = {}): Promise<Page> {
    const page = await this.open(0, '/signin');
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    if (!keep) await page.getByRole('switch').click();
    await page.getByLabel('8-digit code', { exact: true }).fill('12345678'); // Signs in by itself at 8 digits.
    await this.onToday(page);
    this.codesAsked = 0;
    return page;
  }

  turnOnPush(name: string) { this.push = { endpoint: `https://push.example.test/${name}`, here: true }; this.account.pushTo.add(this.push.endpoint); }
  async onToday(page: Page) { await expect(page.getByRole('checkbox', { name: /Read a page/ })).toBeVisible({ timeout: 20_000 }); }
  async asksToSignIn(page: Page) { await expect(page).toHaveURL(/\/signin/, { timeout: 40_000 }); }
  /** The phone itself knows it has no connection, as in flight mode. */
  async flightMode() { this.mode = 'offline'; await this.context!.setOffline(true); }
  async close() { await this.context?.close(); this.context = null; }
}
