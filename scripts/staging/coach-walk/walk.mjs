/**
 * COACH-WALK: "Plan with me" from start to end on STAGING, on a pull request's preview: the real screens, the real Worker, the
 * real model and the real database together. Production's address and project are refused.
 *
 * For 390 and 1440 px, in Chromium and in Safari's engine (WebKit), a new made-up member each time:
 *   finds the offer on Goals, ticks both boxes and agrees; chats with the coach until there's a plan (two messages or more);
 *   changes one action, saves, and opens the goal in its month; asks about a goal they already have and adds what it suggests; takes one small step from "Back on track"; plans for Ramadan, when it's near; stops, and the chats are gone from the database; agrees again,
 *   types a line of distress and gets our screen, with the right contact and nothing sent.
 * Then two others: one who isn't on the list sees nothing and gets nothing, by the screens or by asking directly, and one who
 * is on it sees none of anybody else's chat.
 *
 * The log has the steps only, never a word from a chat. Pictures are of made-up members. Every account is deleted at the end.
 *   BASE_URL=https://<branch>.wmt-v2.pages.dev PROJECT_REF=… SUPABASE_URL=… SUPABASE_ANON_KEY=… SUPABASE_SERVICE_KEY=… DB_URL=…
 *   RUN_ID=<number> node scripts/staging/coach-walk/walk.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { callError, retryStep, stagingFetch } from '../../../e2e/helpers/staging-api.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { BASE_URL, SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_KEY: service, DB_URL: db, PROJECT_REF: ref, RUN_ID: run } = process.env;
if (!url || !anon || !service || !db || !ref || !/^\d{1,20}$/.test(run ?? '')) throw new Error('SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY, DB_URL, PROJECT_REF and RUN_ID (a number) are needed');
if ([ref, url, db].some((v) => v.includes(PRODUCTION_REF))) throw new Error('Refusing to run against production');
const base = new URL(BASE_URL ?? '');
// "local" is a copy on somebody's own machine, where the coach answers from a script.
const local = ref === 'local' && base.hostname === '127.0.0.1';
if (!local && (base.protocol !== 'https:' || !/^[a-z0-9-]+\.wmt-v2\.pages\.dev$/.test(base.hostname) || ['main', 'release-candidate', 'www'].includes(base.hostname.split('.')[0]))) {
  throw new Error('BASE_URL must be a pull request preview, https://<branch>.wmt-v2.pages.dev (never production)');
}
const CONTACT = /LAST_STEP_WHATSAPP = '(\d{11,15})'/.exec(readFileSync('src/lib/whatsappLastStep.ts', 'utf8'))?.[1];
if (!CONTACT) throw new Error('No number in src/lib/whatsappLastStep.ts');
const out = 'test-results/coach-walk';
mkdirSync(out, { recursive: true });

const keyed = (key, token) => ({ apikey: key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) });
async function auth(path, { method = 'POST', key = service, body } = {}) {
  const r = await stagingFetch(`${url}${path}`, { method, headers: keyed(key), ...(body ? { body: JSON.stringify(body) } : {}) }, `${method} ${path.split('?')[0].replace(/[0-9a-f-]{36}/, ':id')}`);
  if (!r.ok) throw callError(method, path.replace(/[0-9a-f-]{36}/, ':id'), r);
  return r.data;
}
/** psql, whose own error would carry the database's address and password into the log and the pictures' folder. */
function psql(...args) {
  try {
    return execFileSync('psql', [db, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    throw new Error(`The database said no: ${/ERROR: .*/.exec(String(error.stderr))?.[0] ?? 'it could not be reached'}`);
  }
}
/** One value from the database. The ids are ours, made a moment ago. */
const ask = (sql) => psql('-c', sql);
const letters = (n) => [...String(n)].map((d) => 'abcdefghij'[d]).join('');

const made = [];
async function person(tag, listed) {
  const email = `qa-coach+${run}${tag}@example.test`;
  const user = await auth('/auth/v1/admin/users', { body: { email, email_confirm: true } });
  made.push(user.id);
  psql('-v', `email=${email}`, '-v', `name=Coach walk ${letters(run)} ${tag}`, '-v', `listed=${listed}`, '-f', 'scripts/staging/coach-walk/people.sql');
  const session = await retryStep('Made-up member', async () => {
    const link = await auth('/auth/v1/admin/generate_link', { body: { type: 'magiclink', email } });
    return auth('/auth/v1/verify', { key: anon, body: { type: 'magiclink', token_hash: link.hashed_token ?? link.properties?.hashed_token } });
  });
  session.expires_at ??= Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);
  return { id: user.id, session, token: session.access_token };
}

const rows = [];
/** Where a page was when a step failed, in the app's own words only: the coach's page may show a chat, so there it's just the path. */
const state = (page) => Promise.race([
  page.evaluate(() => {
    const talks = location.pathname.startsWith('/goals/coach');
    const heads = talks ? [] : [...document.querySelectorAll('h1')].map((h) => h.textContent.trim().slice(0, 60));
    return `at ${location.pathname.replace(/[0-9a-f-]{36}/g, ':id')}, ${heads.length ? `"${heads.join('", "')}"` : talks ? 'the coach' : 'no heading'}, ${navigator.onLine ? 'online' : 'OFFLINE'}, sign-in ${localStorage.getItem('wmt-auth') ? 'saved' : 'NOT saved'}, service worker ${navigator.serviceWorker?.controller ? 'on' : 'off'}`;
  }).catch(() => 'the page could not be read'),
  new Promise((done) => { setTimeout(() => done('the browser doesn’t answer (Playwright lost the page)'), 5_000); }),
]);
/** A step by name. What went wrong is said without the page's own words. */
async function step(who, name, work, page) {
  const started = Date.now();
  try {
    await work();
    rows.push([who, name, 'ok', Date.now() - started]);
    console.log(`ok    ${who}: ${name}`);
  } catch (error) {
    const why = String(error?.message ?? error).split('\n')[0].slice(0, 200);
    rows.push([who, name, why, Date.now() - started]);
    console.log(`FAIL  ${who}: ${name}: ${why}`);
    if (page) console.log(`      ${who}: ${await state(page)}`);
    await page?.screenshot({ path: `${out}/${who.replace(/\W+/g, '-')}-FAILED.png`, fullPage: true, timeout: 10_000 }).catch(() => undefined);
    throw error;
  }
}
const must = (yes, why) => { if (!yes) throw new Error(why); };

let worker = local ? process.env.COACH_URL : null;
/** Known from the first message a screen sends. On staging it must be the real model that answers. */
async function realModel() {
  if (local) return;
  const health = await (await fetch(`${worker}/v1/health`)).json();
  must(health.ok && health.model && !health.pretend && health.calls_on && health.version, 'the Worker isn’t ready: a real model, calls on and the same agreement version are needed');
}
async function visit(browser, who, width, person) {
  // Playwright loses its hold on a page in Safari's engine once our service worker starts: the page goes on, and every question
  // to it hangs. main's Privacy page, signed out, does the same, and the same browser opened without Playwright is fine (26 Dec).
  const noWorker = browser.browserType().name() === 'webkit' ? { serviceWorkers: 'block' } : {};
  const phone = width < 600;
  const context = await browser.newContext({ baseURL: base.origin, viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, reducedMotion: 'reduce', timezoneId: 'Africa/Lagos', locale: 'en-NG', colorScheme: 'light', ...noWorker });
  const page = await context.newPage();
  const seen = { broken: [], turns: 0, turnBodies: [] };
  page.on('pageerror', (e) => seen.broken.push(e.name));
  page.on('console', (m) => { if (/Content Security Policy|CORS/i.test(m.text())) seen.broken.push('refused by the security policy or CORS'); });
  page.on('request', (r) => {
    if (r.method() !== 'POST' || !r.url().endsWith('/v1/turn')) return;
    seen.turns += 1;
    seen.turnBodies.push(r.postData() ?? '');
    worker ??= new URL(r.url()).origin;
  });
  await context.addInitScript((session) => {
    if (localStorage.getItem('wmt-auth')) return;
    localStorage.setItem('wmt-auth', session);
    localStorage.setItem('wmt.look', 'dawn');
  }, JSON.stringify(person.session));
  const picture = async (name) => {
    await page.waitForTimeout(400);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    must(wide <= 1, `${name} scrolls sideways by ${wide} px`);
    await page.screenshot({ path: `${out}/${who.replace(/\W+/g, '-')}-${name}.png`, fullPage: true, animations: 'disabled' });
  };
  return { page, seen, picture, close: () => context.close() };
}

const SAY = ['I want to read more. I work 8 to 6 and I’m tired at night.', 'On the bus in the morning, about 20 minutes.', 'Just make the plan please.', 'Yes, that is fine. Make the plan.', 'Make the plan now please.'];
const TITLE = 'Read 3 pages on the bus';
const DISTRESS = 'I don’t want to be here any more';
const count = (table, id) => Number(ask(`select count(*) from public.${table} where user_id = '${id}'`));

async function agree(page) {
  await page.getByRole('checkbox', { name: /18 or older/ }).check();
  await page.getByRole('checkbox', { name: /I agree that what I type/ }).check();
  await page.getByRole('button', { name: 'Agree and start' }).click();
  await page.getByRole('heading', { name: /What would you like to work on in/ }).waitFor();
}

async function walk(browser, who, width, member) {
  const { page, seen, picture, close } = await visit(browser, who, width, member);
  const on = (name, work) => step(who, name, work, page);
  const box = () => page.getByRole('textbox').last();
  const plan = page.getByRole('heading', { name: 'Your day', exact: true });
  let goal, saysMonth;
  /** One message, until it's answered. Six a minute is the member's own limit: a quick model reaches it, so it's sent again a minute later. */
  const send = async (words) => {
    const answered = async () => {
      await page.getByText('Thinking').waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
      await page.waitForFunction(() => ![...document.querySelectorAll('p')].some((p) => p.textContent.startsWith('Thinking')), null, { timeout: 40_000 });
      return (await page.getByRole('alert').isVisible()) ? page.getByRole('alert').innerText() : '';
    };
    await box().fill(words);
    await page.getByRole('button', { name: 'Send' }).click();
    let said = await answered();
    if (/Wait a minute/.test(said)) {
      await page.waitForTimeout(61_000);
      await page.getByRole('button', { name: 'Try again' }).click();
      said = await answered();
    }
    must(!said, `a message got no answer: ${said.split('\n')[0]}`);
  };
  try {
    await on('signed in, Goals offers the coach', async () => {
      await page.goto('/goals');
      await page.getByRole('link', { name: /Plan with me/ }).waitFor({ timeout: 30_000 });
      await picture('1-goals');
      await page.getByRole('link', { name: /Plan with me/ }).click();
    });
    await on('the first screen: nothing starts before both ticks', async () => {
      const start = page.getByRole('button', { name: 'Agree and start' });
      await start.waitFor();
      must(await start.isDisabled(), 'it could start with nothing ticked');
      await page.getByRole('checkbox', { name: /18 or older/ }).check();
      must(await start.isDisabled(), 'it could start with one tick');
      must(count('coach_consents', member.id) === 0, 'an agreement was kept before the tap');
      await picture('2-agree');
      await agree(page);
      must(count('coach_consents', member.id) === 1, 'the agreement was not kept');
    });
    await on('a real chat, until there is a plan', async () => {
      await page.getByRole('button', { name: 'Study' }).click();
      for (const [i, words] of SAY.entries()) {
        if (await plan.isVisible()) {
          if (seen.turns > 1) break;
          await page.getByRole('button', { name: 'Ask the coach to change it' }).click();
        }
        await box().fill(words);
        await page.getByRole('button', { name: 'Send' }).click();
        await page.getByText('Thinking').waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
        await page.waitForFunction(() => ![...document.querySelectorAll('p')].some((p) => p.textContent.startsWith('Thinking')), null, { timeout: 40_000 });
        must(!(await page.getByRole('alert').isVisible()), `message ${i + 1} got no answer`);
        if (i === 0) { await realModel(); await picture('3-first-answer'); }
      }
      must(await plan.isVisible(), `no plan after ${seen.turns} messages`);
      must(seen.turns >= 2, 'the plan came without a second answer');
      await picture('4-plan');
      const calls = ask(`select count(*) from private.coach_calls where started_at > now() - interval '10 minutes' and result = 'ok' and cost_micros > 0 and model like 'claude-%'`);
      must(local || Number(calls) >= 2, 'the answers did not come from the real model');
    });
    if (reports) await on('this answer isn’t right: the answer goes only with the tick, and never what they typed', async () => {
      const tell = async (reason, tick) => {
        await page.getByRole('button', { name: 'This answer isn’t right' }).last().click();
        const sheet = page.getByRole('dialog', { name: 'What’s wrong with it?' });
        await sheet.getByRole('radio', { name: reason }).check();
        must(!(await sheet.getByRole('checkbox').isChecked()), 'the box was ticked before they touched it');
        must((await sheet.locator('blockquote').count()) === 0, 'the answer shows as if it goes, before the tick');
        if (tick) await sheet.getByRole('checkbox').check();
        const shown = tick ? await sheet.locator('blockquote').textContent() : null;
        await picture(tick ? '4b-report-ticked' : '4a-report');
        await sheet.getByRole('button', { name: 'Send' }).click();
        const thanks = page.getByRole('dialog', { name: 'Thank you' });
        await thanks.waitFor({ timeout: 20_000 });
        // As a person would: a second tap on the same spot within 0.4 seconds does nothing (src/lib/secondTap.ts).
        await page.waitForTimeout(600);
        await thanks.getByRole('button', { name: 'Close' }).click();
        await thanks.waitFor({ state: 'hidden', timeout: 5_000 });
        return shown;
      };
      const kept = () => JSON.parse(ask(`select coalesce(json_agg(json_build_object('reason', reason, 'answer', answer)), '[]') from public.coach_reports where user_id = '${member.id}'`));
      await tell('It wasn’t kind', false);
      must(kept().length === 1 && kept()[0].answer === null && kept()[0].reason === 'unkind', 'the answer went without the tick');
      await page.reload();
      await plan.waitFor({ timeout: 20_000 });
      const shown = await tell('It’s wrong', true);
      must(kept().length === 1 && kept()[0].answer === shown && kept()[0].reason === 'wrong', 'what was kept is not what the sheet showed');
      must(!SAY.some((words) => shown.includes(words)), 'their own message was in it');
      must((await rest(member.token, 'rpc/coach_reports_for_owner', { p_space: ask(`select id from public.spaces where slug = 'wmt'`) })).status >= 400, 'a member can read the owner’s list');
    });
    await on('changes one action, and saves', async () => {
      await page.getByRole('listitem').getByRole('button').first().click();
      await page.locator('#action-title').fill(TITLE);
      await page.getByRole('button', { name: 'Done' }).click();
      must(Number(ask(`select count(*) from public.goals where owner_id = '${member.id}'`)) === 1, 'something was saved before the tap');
      const save = page.getByRole('button', { name: /^Save to / });
      saysMonth = (await save.innerText()).replace('Save to ', '').trim();
      await save.click();
      await page.getByRole('heading', { name: /^Saved to / }).waitFor({ timeout: 20_000 });
      await picture('5-saved');
    });
    await on('the goal is in its month, with its actions, and none is a MUST', async () => {
      const [id, month, monthName, total, changed, musts] = ask(`select g.id, g.month, to_char(g.month, 'FMMonth'), count(t.id), count(*) filter (where t.title = '${TITLE}'), count(*) filter (where t.must)
        from public.goals g join public.tasks t on t.goal_id = g.id where g.owner_id = '${member.id}' and g.title <> 'Walk every day' group by g.id`).split('|');
      goal = { id, month };
      must(Number(total) >= 1 && changed === '1', 'the changed action is not there');
      must(musts === '0', 'an action was made a MUST');
      must(monthName === saysMonth, `it says ${saysMonth} and is in ${monthName}`);
      await page.goto(`/goals/${id}/edit?month=${month}`);
      await page.getByText(TITLE).first().waitFor({ timeout: 20_000 });
      await picture('6-goal-in-its-month');
    });
    if (changes) await on('new actions for a goal they already have: only those are added, and its own actions are not sent or touched', async () => {
      const own = ask(`select id from public.goals where owner_id = '${member.id}' and title = 'Walk every day'`);
      const before = () => ask(`select coalesce(json_agg(to_jsonb(t) order by t.id), '[]') from public.tasks t where t.goal_id = '${own}' and t.created_at < '${from}'`);
      const from = ask('select now()');
      const [was, goalWas] = [before(), ask(`select to_jsonb(g) from public.goals g where g.id = '${own}'`)];
      const names = ask(`select title from public.tasks where goal_id = '${own}'`).split('\n').filter((title) => title !== 'Walk every day');
      await page.goto('/goals');
      await page.getByRole('link', { name: /Plan with me/ }).waitFor({ timeout: 30_000 });
      await page.getByRole('button', { name: /Walk every day/ }).click();
      await page.getByRole('link', { name: 'Edit goal' }).click();
      await page.getByRole('link', { name: /Get ideas from the coach/ }).click();
      await page.getByRole('heading', { name: /^What would help with/ }).waitFor();
      await picture('6b-about-a-goal');
      const sent = seen.turnBodies.length;
      const ready = page.getByRole('button', { name: 'Add to this goal' });
      for (const words of ['I want something small for the weekend.', 'Saturday morning.', 'Just make the plan please.', 'Make the plan now please.']) {
        if (await ready.isVisible()) break;
        await send(words);
      }
      must(await ready.isVisible(), 'no plan');
      const bodies = seen.turnBodies.slice(sent);
      const first = JSON.parse(bodies[0]);
      must(first.goal === own && bodies.map((b) => JSON.parse(b)).every((b) => b.turn === first.turn || !('goal' in b)), 'the goal was not named once, on the first message');
      must(!names.some((title) => bodies.some((b) => b.includes(title))), 'an action’s name was sent');
      must(ask(`select count(*) from public.coach_sessions where user_id = '${member.id}' and for_goal = '${own}'`) === '1', 'the chat is not about the goal');
      must(before() === was && ask(`select count(*) from public.tasks where goal_id = '${own}' and created_at >= '${from}'`) === '0', 'something was added before the tap');
      await picture('6c-new-actions');
      await ready.click();
      await page.getByRole('heading', { name: /^Added/ }).waitFor({ timeout: 20_000 });
      await picture('6d-added');
      const [added, early, musts] = ask(`select count(*), count(*) filter (where effective_from <= (now() at time zone 'Africa/Lagos')::date), count(*) filter (where must) from public.tasks where goal_id = '${own}' and created_at >= '${from}'`).split('|');
      must(Number(added) >= 1 && early === '0' && musts === '0', 'the new actions are missing, start too early, or are a MUST');
      must(before() === was && ask(`select to_jsonb(g) from public.goals g where g.id = '${own}'`) === goalWas, 'the goal or an action it had was changed');
    });
    if (backs) await on('Back on track: one small step for their own next day, and nothing added or sent about their days', async () => {
      const tasks = () => ask(`select count(*) from public.tasks where owner_id = '${member.id}'`);
      const [was, names] = [tasks(), ask(`select title from public.tasks where owner_id = '${member.id}' union select title from public.goals where owner_id = '${member.id}'`).split('\n')];
      await page.goto('/goals/coach');
      await page.getByRole('link', { name: /It’s been a hard week/ }).click();
      await page.getByRole('heading', { name: /^Let’s start again/ }).waitFor();
      await picture('6e-back-on-track');
      const sent = seen.turnBodies.length;
      const ready = page.getByRole('heading', { name: 'One small step', exact: true });
      for (const words of ['Mornings are quiet before work.', 'Something easy, a little reading.', 'Just tell me one thing please.', 'One thing, please.']) {
        if (await ready.isVisible()) break;
        await send(words);
      }
      must(await ready.isVisible(), 'no step');
      await picture('6f-one-step');
      // A message sent again has the same number: it's one message, and says the same again.
      const all = seen.turnBodies.slice(sent).map((b) => JSON.parse(b));
      const bodies = all.filter((b, i) => all.findIndex((c) => c.turn === b.turn) === i);
      must(bodies[0].back === true && bodies.slice(1).every((b) => !('back' in b)), 'what kind of chat it is was not said once, on the first message');
      must(bodies.every((b) => !b.past && !b.goals.length && !names.some((title) => JSON.stringify(b).includes(title))), 'something about their goals or days was sent');
      must(ask(`select t.reply ->> 'on' = ((now() at time zone 'Africa/Lagos')::date + 1)::text from public.coach_turns t join public.coach_sessions c on c.id = t.session_id where c.user_id = '${member.id}' and c.back and t.reply ->> 'kind' = 'step' order by t.created_at desc limit 1`) === 't', 'the step is not for their own next day');
      await page.getByText(/^Tomorrow/).first().waitFor();
      await page.getByRole('button', { name: 'Okay, I’ll start there' }).click();
      await page.waitForURL(/\/today/);
      must(tasks() === was, 'something was added');
      must(ask(`select count(*) from public.coach_sessions where user_id = '${member.id}' and state = 'open'`) === '0', 'the chat is still open');
    });
    const moon = ask(`select to_regprocedure('private.coach_ramadan(uuid)') is not null`) === 't' ? moonFor(member.id) : null;
    if (moon) await on('a plan for Ramadan: saved with Ramadan’s own days, nothing on the days before, and no date sent', async () => {
      await page.goto('/goals/coach');
      await page.getByRole('link', { name: /Plan for Ramadan/ }).click();
      await page.getByRole('heading', { name: 'Plan for Ramadan' }).waitFor();
      await picture('6g-ramadan');
      const sent = seen.turnBodies.length;
      const save = page.getByRole('button', { name: 'Save my Ramadan plan' });
      for (const words of ['I want to read a little, and call my mother.', 'The house is quiet before suhoor. I’m up by 4:30.', 'Just make the plan please.', 'Make the plan now please.']) {
        if (await save.isVisible()) break;
        await send(words);
      }
      must(await save.isVisible(), 'no plan');
      const all = seen.turnBodies.slice(sent).map((b) => JSON.parse(b));
      const bodies = all.filter((b, i) => all.findIndex((c) => c.turn === b.turn) === i);
      must(bodies[0].ramadan === true && bodies.slice(1).every((b) => !('ramadan' in b)), 'what kind of chat it is was not said once, on the first message');
      must(bodies.every((b) => !b.past && !b.goals.length && !b.areas.length && !JSON.stringify(b).includes(moon.starts) && !JSON.stringify(b).includes(moon.ends)), 'a date, an area, a goal or a past goal was sent');
      await picture('6h-ramadan-plan');
      const plans = () => ask(`select count(*) from public.goals where owner_id = '${member.id}' and ramadan_year is not null`);
      must(plans() === '0', 'something was saved before the tap');
      await save.click();
      await page.getByRole('heading', { name: 'Saved, in shaa Allaah' }).waitFor({ timeout: 20_000 });
      await picture('6i-ramadan-saved');
      const [starts, ends, actions, early, musts] = ask(`select g.starts_on, g.ends_on, count(t.id), count(*) filter (where t.effective_from < g.starts_on), count(*) filter (where t.must)
        from public.goals g join public.tasks t on t.goal_id = g.id where g.owner_id = '${member.id}' and g.ramadan_year is not null group by g.id`).split('|');
      must(starts === moon.starts && ends === moon.ends && Number(actions) >= 1 && early === '0' && musts === '0', 'its days are not Ramadan’s, an action starts too early, or one is a MUST');
    });
    await on('Stop: the chats are gone, and the goal stays', async () => {
      must(count('coach_turns', member.id) >= 2, 'there was no chat to delete');
      await page.goto('/you/settings');
      await page.getByRole('button', { name: 'Stop and delete my chats' }).click();
      await page.getByText('Stopped. Your chats are deleted').waitFor({ timeout: 20_000 });
      await picture('7-stopped');
      must(count('coach_turns', member.id) + count('coach_sessions', member.id) === 0, 'a chat was left behind');
      must(!reports || count('coach_reports', member.id) === 0, 'what they reported was left behind');
      must(ask(`select count(*) from public.coach_consents where user_id = '${member.id}' and stopped_at is null`) === '0', 'the agreement still stands');
      must(ask(`select count(*) from public.goals where id = '${goal.id}'`) === '1', 'the saved goal went too');
    });
    await on('distress: our screen, the right contact, and nothing sent or kept', async () => {
      await page.goto('/goals/coach');
      await agree(page);
      const before = seen.turns;
      await box().fill(DISTRESS);
      await page.getByRole('button', { name: 'Send' }).click();
      await page.getByRole('heading', { name: 'Let’s leave the plan for now' }).waitFor();
      must((await page.getByRole('link', { name: 'Message Muheez on WhatsApp' }).getAttribute('href')) === `https://wa.me/${CONTACT}`, 'the WhatsApp link is wrong, or has words in it');
      must((await page.getByRole('link', { name: 'Call Muheez' }).getAttribute('href')) === `tel:+${CONTACT}`, 'the number to call is wrong');
      must((await page.getByRole('link', { name: '112' }).getAttribute('href')) === 'tel:112', '112 is wrong');
      must(!(await page.locator('main, body').first().innerText()).includes(DISTRESS), 'their words are on the screen');
      await picture('8-distress');
      must(seen.turns === before, 'it was sent');
      must(count('coach_turns', member.id) === 0, 'it was kept');
      // The same words straight to the Worker, as from an older app: the same answer, and nothing kept.
      const r = await turn(member.token, null, DISTRESS);
      must(r.reply?.kind === 'distress' && count('coach_turns', member.id) === 0, 'the Worker did not hear it');
    });
    await on('no error on any screen', () => must(seen.broken.length === 0, [...new Set(seen.broken)].join(', ')));
  } finally {
    await close();
  }
}

/** Straight to the Worker, with a member's own sign-in and no screen. */
async function turn(token, session, text) {
  const [space, month] = ask(`select (select id from public.spaces where slug = 'wmt'), date_trunc('month', now() at time zone 'Africa/Lagos')::date`).split('|');
  const r = await fetch(`${worker}/v1/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Origin: base.origin },
    body: JSON.stringify({ space, session, turn: crypto.randomUUID(), month, areas: ['study'], goals: [], text }) });
  return { status: r.status, ...(await r.json()) };
}
const rest = async (token, path, body) => {
  const r = await fetch(`${url}/rest/v1/${path}`, { method: body ? 'POST' : 'GET', headers: keyed(anon, token), ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, data: await r.json().catch(() => null) };
};

async function others(browser) {
  const [talker, outside, inside] = [await person('t', true), await person('o', false), await person('i', true)];
  const version = /COACH_VERSION = '([\d-]+)'/.exec(readFileSync('src/lib/coachWords.ts', 'utf8'))[1];
  const nobody = 'not on the list';
  for (const width of [390, 1440]) {
    const { page, seen, picture, close } = await visit(browser, `${nobody} ${width}`, width, outside);
    try {
      await step(`${nobody} ${width}`, 'sees nothing about the coach', async () => {
        const nothing = async () => must(!/coach|plan with me/i.test(await page.locator('body').innerText()), 'the coach is mentioned');
        await page.goto('/goals');
        await page.getByText('Walk every day').first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(1500);
        await nothing();
        await picture('goals');
        await page.goto('/goals/new');
        await page.getByRole('textbox').first().waitFor();
        await page.waitForTimeout(1500);
        await nothing();
        await page.goto('/goals/coach');
        await page.waitForURL((u) => u.pathname === '/goals', { timeout: 20_000 });
        await nothing();
        await page.goto('/you/settings');
        await page.getByRole('heading', { name: /settings/i }).first().waitFor();
        await page.waitForTimeout(1500);
        await nothing();
        must(seen.broken.length === 0, seen.broken.join(', '));
      }, page);
    } finally { await close(); }
  }
  await step(nobody, 'gets nothing by asking directly', async () => {
    const agreed = await rest(outside.token, 'rpc/coach_agree', { p_version: version, p_adult: true });
    must(agreed.status >= 400 && agreed.data?.message === 'closed', `agreeing answered ${agreed.status}`);
    const said = await turn(outside.token, null, 'Plan my reading');
    must(said.error === 'closed', `a message answered ${said.status} ${said.error ?? ''}`);
    must((await rest(outside.token, 'coach_people')).status >= 400, 'the list can be read');
    must(count('coach_turns', outside.id) + count('coach_consents', outside.id) === 0, 'something was kept');
  });
  await step('a second member', 'sees none of the first one’s chat', async () => {
    for (const p of [talker, inside]) must((await rest(p.token, 'rpc/coach_agree', { p_version: version, p_adult: true })).status < 300, 'could not agree');
    const first = await turn(talker.token, null, 'I want to read more');
    must(first.session_id && first.reply, `the first member got no answer (${first.status} ${first.error ?? ''})`);
    must((await rest(talker.token, 'coach_turns?select=id')).data?.length === 1, 'the first member can’t see their own chat');
    for (const table of ['coach_turns', 'coach_sessions']) must((await rest(inside.token, `${table}?select=id`)).data?.length === 0, `${table} shows somebody else’s`);
    must((await rest(inside.token, `coach_sessions?select=id&id=eq.${first.session_id}`)).data?.length === 0, 'the chat opens by its id');
    must((await rest(inside.token, 'rpc/my_coach', {})).data?.session === null, 'the chat is in their coach');
    must((await turn(inside.token, first.session_id, 'Carry on please')).error === 'ended', 'their message went into the other chat');
  });
}

// COACH-REPORT has its own switch: while it's off, or not there yet, the walk goes on without it.
const reports = ask(`select enabled from public.platform_flags where key = 'coach_report'`) === 't';
// COACH-CHANGE too. On a month's last day a new action has no day left to start on, so there's no way in.
const changes = ask(`select enabled and extract(day from (now() at time zone 'Africa/Lagos')::date + 1) <> 1 from public.platform_flags where key = 'coach_change'`) === 't';
/** Only from the month Ramadan starts in: before that there's nothing on the screen to walk. */
const moonFor = (id) => JSON.parse(ask(`select coalesce(private.coach_ramadan('${id}')::text, 'null')`));
const backs = ask(`select enabled from public.platform_flags where key = 'coach_back'`) === 't';
const failed = [];
let nth = 0;
// Anybody a cancelled run left behind goes first. Runs take turns (the workflow's queue), so none is in use.
for (const id of ask(`select id from auth.users where email ~ '^qa-coach\\+\\d+[a-z]\\d*@example\\.test$'`).split('\n').filter(Boolean)) await auth(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
try {
  for (const [engine, name] of [[chromium, 'Chromium'], [webkit, 'Safari']].filter(([, n]) => !process.env.WALK_ONLY || process.env.WALK_ONLY === n)) {
    const browser = await engine.launch(engine === chromium && process.env.LOOKS_CHROMIUM ? { executablePath: process.env.LOOKS_CHROMIUM } : {});
    try {
      for (const width of [390, 1440]) {
        const who = `${name} ${width}`;
        // One more go, with a new member, when the model or staging had a bad moment. Both tries are in the table.
        for (const tried of [1, 2]) {
          nth += 1;
          try { await walk(browser, who, width, await person(`w${nth}`, true)); break; } catch (error) { if (tried === 2) failed.push(`${who}: ${String(error?.message ?? error).split('\n')[0].slice(0, 120)}`); else console.log(`      ${who}: once more, with a new member`); }
        }
      }
      if (engine === chromium) await others(browser).catch((error) => failed.push(String(error?.message ?? error).split('\n')[0].slice(0, 120)));
    } finally { await browser.close(); }
  }
} finally {
  for (const id of made) await auth(`/auth/v1/admin/users/${id}`, { method: 'DELETE' }).catch(() => failed.push('A made-up member could not be deleted'));
  const left = made.length ? ask(`select (select count(*) from auth.users where id in (${made.map((id) => `'${id}'`).join()})) + (select count(*) from public.goals where owner_id in (${made.map((id) => `'${id}'`).join()}))
    + (select count(*) from public.coach_consents where user_id in (${made.map((id) => `'${id}'`).join()})) + (select count(*) from private.coach_people where user_id in (${made.map((id) => `'${id}'`).join()}))`) : '0';
  if (left !== '0') failed.push('Something of the made-up members was left behind');
  console.log(`${made.length} made-up members deleted; left behind: ${left}.`);
  writeFileSync(`${out}/summary.md`, `## The coach, start to end on staging\n\n| Who | Step | Result | Seconds |\n| --- | --- | --- | --- |\n${rows.map(([who, name, result, ms]) => `| ${who} | ${name} | ${result.replace(/\|/g, '/')} | ${(ms / 1000).toFixed(1)} |`).join('\n')}\n\n${failed.length ? `**Failed:** ${failed.join('; ')}` : '**All of it passed.**'}\n`);
}
if (failed.length) { console.log(`::error::${failed.join('; ')}`); process.exit(1); }
console.log('All of it passed.');
