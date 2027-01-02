import { prayersApartKey } from '../../lib/prayersApartDay';
import { noFeeKey } from '../../lib/noFee';
import { leaderboardKey } from '../../lib/seasons';
import { coachKey, type CoachState } from '../../lib/coach';
import { WithCoach } from './CoachPreview';
import { COACH_VERSION } from '../../lib/coachWords';
import { salahMustKey } from '../../lib/prayer';
import { whatsappKey } from '../../lib/whatsapp';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { shareCardsKey } from '../../lib/shareCards';
import { SAMPLE_CARDS, askedForCards } from './shareCardSamples';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { historyKey, type MyHistory } from '../../lib/history';
import { membershipKey, planChoicesKey } from '../../lib/membership';
import { mySpacesKey } from '../../lib/spaces';
import { StoreContext } from '../../lib/store';
import { myDayKey, type MyDay } from '../../lib/today';
import { profileKey, type Profile } from '../../lib/you';
import { seedOwnerSettings } from './ownerSettingsSample';
import { seedPlatform } from './platformSample';
import { seedShop } from './shopSample';
import { seedInvites } from './invitesSample';
import { seedHistory } from './historySample';
import { makeStore } from './storeSample';
import { seedPauseRequests } from './pauseRequestsSample';
import { seedMemberDays } from './missedDaySample';
import { seedUndoMissed } from './undoMissedSample';
import { DevAdminFrame } from './DevAdminFrame';
import { adminCountsKey } from '../../lib/adminPages';
import { setSampleNumber } from '../../lib/memberWhatsapp';
import { myBuddyKey } from '../../lib/myBuddy';

/**
 * /dev/you: the G-10 screens with sample data and no sign-in (canvas You).
 * YOU-LOOK: /dev/you?week&member&paid (a member with a week behind them); ?new&member&nobuddy&trial&zero (their first evening).
 * /dev/you (You), /dev/you/settings, /dev/you/delete, /dev/you/free-days, /dev/you/missed-days, /dev/you/slept-off and /dev/you/members. Nothing talks to Supabase.
 * PAID-UP-TO: /dev/you/membership?paidlast (paid on their last free day: paid up to the 10 February lock); ?freelast (free
 *   days to the 11pm lock on 10 January: what paying now buys).
 * PAY-02: /dev/you/membership (not paid yet; ?paid for an active member with a card and a payment; ?owner for an owner, exempt).
 * MT-05: /dev/you/membership?notice (here before the Space had a price, and choosing).
 * G-05: /dev/you/shop and /dev/you/shop-admin (shopSample.ts lists their states).
 * SHOW-REWARDS: /dev/you/certificates (a Yellow belt and a 30-day streak earned); ?zero anywhere for a member with
 *   0 XP, 0 coins and no certificates (with /dev/you/shop, coins 0; ?zero&closed for the closed shop's balance).
 * HOWTO-VIDEOS: /dev/you/how-to (?member hides the two admin videos; ?video=07-your-day-on-today opens one).
 * G-05b: /dev/you/store-admin (storeSample.ts lists its states).
 * PLANS-UI: /dev/you/membership?plans (in the trial: choose a 3, 6 or 12-month plan at the first payment, as once
 *   long_plans is on); ?plans&paid (an active monthly member: move to a longer plan from the next payment).
 * INVITE-1: /dev/you/invite (?zero, ?off, ?nocode) and /dev/you/invites-admin (?zero).
 * FINISH-YOU: /dev/you/history (?zero: no closed day yet); /dev/you/shop shows earned and spent.
 * MY-BUDDY: /dev/you shows the Your buddy row; ?nobuddy and ?support (a support pair only) show the no-buddy line.
 * REFUND-TOLD: /dev/you/membership?refunded (their only payment refunded in full).
 * D-20: /dev/you/membership?renewal (a renewal in its grace, with Ask for more time); /dev/you/extensions (?admin to view as an admin).
 * SPACES-EXIT: /dev/you?groups (in two groups: the name at the top switches); /dev/you/settings lists and leaves them.
 * UX-ADMIN: /dev/you/admin, the admin home (?calm: nothing waiting). Add ?shell to any admin page for the laptop frame.
 * PAUSE-REQUEST: /dev/you/pause (her requests: ?none for none) and /dev/you/pause-requests (?none: nothing waiting).
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'owner' as const };
const USER = { id: 'me', email: 'member@example.test' };
const PROFILE: Profile = {
  id: 'me',
  first_name: 'Muheez',
  gender: 'brother',
  time_zone: 'Africa/Lagos',
  family_visibility_at: '2026-11-20T09:00:00Z',
  deletion_requested_at: null,
  created_at: '2026-03-02T09:00:00Z',
};

export function YouPreview() {
  // Dec-46: owners and admins pay no fee, so Membership is previewed as a member (?owner for the exempt view).
  const params = new URLSearchParams(window.location.search);
  const space = window.location.pathname.includes('/membership') && !params.has('owner') ? { ...SPACE, role: 'member' as const }
    : params.has('admin') ? { ...SPACE, role: 'admin' as const }
    // HOWTO-VIDEOS: ?member for an ordinary member (no admin rows, no admin videos).
    : params.has('member') ? { ...SPACE, role: 'member' as const } : SPACE;
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    // SAYS-OTHERWISE: ?apart, the prayers stand apart (a start date in the past).
    if (new URLSearchParams(window.location.search).has('apart')) qc.setQueryData(prayersApartKey(SPACE.id), '2026-01-01');
    qc.setQueryData(profileKey(USER.id), PROFILE);
    // SOLO: ?solo, the member is solo (Settings says who sees her day); on Members, Sumayyah is solo with Safiya as her buddy.
    if (params.has('solo')) qc.setQueryData(myBuddyKey(SPACE.id, USER.id), { solo: true, buddy: { userId: 'so', firstName: 'Sumayyah', familyName: '', pct: 80, mustLeft: null } });
    if (askedForCards()) qc.setQueryData(shareCardsKey(SPACE.id, USER.id), SAMPLE_CARDS); // CARD-02
    qc.setQueryData(leaderboardKey(USER.id), new URLSearchParams(window.location.search).has('name-off')); // LEADERBOARD: her name shows; ?name-off: members see a letter
    qc.setQueryData(salahMustKey(SPACE.id, USER.id), { fajr: true, dhuhr: false, asr: false, maghrib: true, isha: false });
    // MT-07: ?whatsapp=off, waiting or on.
    // COACH: ?coach has agreed to the coach, so Settings shows how to stop.
    if (params.has('coach')) qc.setQueryData(coachKey(USER.id), { open: true, agreed: COACH_VERSION, full: false, session: null } satisfies CoachState);
    qc.setQueryData(whatsappKey(USER.id), { open: params.has('whatsapp'), phone: (params.get('whatsapp') || 'off') === 'off' ? null : '+2348031234567', status: params.get('whatsapp') || 'off' });
    const cert = (id: string, kind: Certificate['kind'], title: string, issued_at: string): Certificate =>
      ({ id, kind, title, detail: null, code: `WMT-DEV-${id.toUpperCase()}`, issued_at, revoked_at: null });
    qc.setQueryData(certificatesKey(USER.id), params.has('zero') ? []
      : [cert('c2', 'streak', '30 days in a row', '2026-11-30T09:00:00Z'), cert('c1', 'belt', 'Yellow belt', '2026-10-12T09:00:00Z')]);
    // SOLO: You reads the buddy from my_day (as Today does), so the sample's day says who it is: Abdullah, in Ihsan, as the
    // family below; ?nobuddy and ?support have none.
    const buddyRow = params.has('nobuddy') || params.has('support') ? null
      : { user_id: 'u1', first_name: 'Abdullah', family_name: 'Ihsan', same_family: true, pct: 100, must_left: null };
    if (params.has('week') && !params.has('zero')) {
      // A Thursday, so the seven boxes show closed days, today and days to come.
      const day = '2026-12-17';
      qc.setQueryData(myDayKey(SPACE.id, USER.id), {
        day, now: day + 'T09:00:00Z', lock_at: day + 'T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80, tasks: [], result: null, yesterday: null,
        stats: { coins: 42, xp: 2860, streak: 12, best_streak: 19 }, week: { on_track: 2, closed: 3 },
        family: { id: 'fam-1', name: 'Ihsan', members: [{ user_id: 'u1', first_name: 'Abdullah', me: false, buddy: true, pct: 100 }] }, buddy: buddyRow, has_goals: true, plan_month: null,
      } satisfies MyDay);
      if (!params.has('weekfail')) qc.setQueryData(['my-last-days', SPACE.id, USER.id, day], [{ day: '2026-12-11', status: 'met' }, { day: '2026-12-12', status: 'leave' }, { day: '2026-12-13', status: 'met' }, { day: '2026-12-14', status: 'perfect' }, { day: '2026-12-15', status: 'missed' }, { day: '2026-12-16', status: 'met' }]);
    } else {
      // Nothing earned yet: the day has loaded, and it's all zeros. M-46: on /dev/you/history, today is four days
      // after the sample's last closed day, so the calendar shows days not counted, and today.
      const day = window.location.pathname.endsWith('/history') ? '2026-12-22' : '2026-12-17';
      qc.setQueryData(myDayKey(SPACE.id, USER.id), {
        day, now: day + 'T09:00:00Z', lock_at: day + 'T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80, tasks: [], result: null, yesterday: null,
        stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, buddy: buddyRow, has_goals: params.has('new'), plan_month: null,
      } satisfies MyDay);
      // B-01: ?weekfail leaves the last 7 days unread, so the card says so and shows no count.
      if (!params.has('weekfail')) qc.setQueryData(['my-last-days', SPACE.id, USER.id, day], []);
    }
    // MY-BUDDY: Abdullah is the buddy; ?nobuddy has none; ?support has only a support pair, which isn't a buddy.
    qc.setQueryData(['my-family', SPACE.id, USER.id], {
      id: 'fam-1', name: 'Ihsan',
      members: [{ userId: 'me', firstName: 'Muheez', gender: 'brother' }, { userId: 'u1', firstName: 'Abdullah', gender: 'brother' }],
      pairs: params.has('nobuddy') ? [] : [{ id: 'pair-1', a: 'me', b: 'u1', kind: params.has('support') ? 'support' : 'buddy' }],
    });
    qc.setQueryData(['grace', SPACE.id, 'left', USER.id], 2); // YOU-LOOK: the leave days on the row
    const plan = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
    const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
    qc.setQueryData(
      membershipKey(SPACE.id, USER.id),
      // NEWCOMERS: ?practise, ticked while practising: the 10 days start on 1 January.
      params.has('practise')
        ? { subscription: { id: 'sub-1', status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01', current_period_end: null, next_charge_at: null }, plan, card: null, payments: [] }
        : params.has('refunded')
        ? {
            subscription: { id: 'sub-1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(0), next_charge_at: inDays(1), grace_ends_at: inDays(5), refunded_kobo: 500000 },
            plan, card: null,
            payments: [{ id: 'pay-1', amount_kobo: 500000, currency: 'NGN', paid_at: inDays(-2), channel: 'card', kind: 'membership', reference: 'wmt_sample_0001', status: 'reversed' }],
          }
        : params.has('renewal')
        ? {
            subscription: { id: 'sub-1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-2), next_charge_at: inDays(1), grace_ends_at: `${inDays(3).slice(0, 10)}T22:00:00Z` },
            plan, card: null, payments: [],
          }
        // FEE-WORDS: the fee's other states, for pictures.
        : params.has('trialsoon')
        ? { subscription: { id: 'sub-1', status: 'trialing', trial_ends_at: `${inDays(13).slice(0, 10)}T22:00:00Z`, free_from: `${inDays(3).slice(0, 10)}T23:00:00Z`, current_period_end: null, next_charge_at: null },
            plan, card: null, payments: [] }
        : params.has('trialended')
        ? { subscription: { id: 'sub-1', status: 'past_due', trial_ends_at: inDays(-1), current_period_end: null, next_charge_at: null, grace_ends_at: `${inDays(4).slice(0, 10)}T22:00:00Z` },
            plan, card: null, payments: [] }
        : params.has('refused')
        ? { subscription: { id: 'sub-1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-1), next_charge_at: inDays(1), grace_ends_at: `${inDays(4).slice(0, 10)}T22:00:00Z`, failed_attempts: 1 },
            plan, card: { card_brand: 'visa', last4: '4081', channel: 'card' }, refused: true, payments: [] }
        : params.has('blocked')
        ? { subscription: { id: 'sub-1', status: 'blocked', trial_ends_at: null, current_period_end: inDays(-7), next_charge_at: null, grace_ends_at: `${inDays(-2).slice(0, 10)}T22:00:00Z` },
            plan, card: null, payments: [] }
        : (params.has('plans') || params.has('trial')) && !params.has('paid')
        ? { subscription: { id: 'sub-1', status: 'trialing', trial_ends_at: inDays(params.has('trial') ? 7 : 3), current_period_end: null, next_charge_at: null }, plan, card: null, payments: [] }
        : params.has('notice')
        ? { subscription: { id: 'sub-1', status: 'trialing', under_notice: true, trial_ends_at: inDays(24), current_period_end: null, next_charge_at: null }, plan: { ...plan, amount_kobo: 300000 }, card: null, payments: [] }
        : params.has('freelast')
        ? { subscription: { id: 'sub-1', status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', current_period_end: null, next_charge_at: null }, plan, card: null, payments: [] }
        : params.has('paidlast')
        ? {
            // PAID-UP-TO: paid at 3pm on their last free day (10 January); the month runs to the 10 February lock, 11pm.
            subscription: { id: 'sub-1', status: 'active', trial_ends_at: null, current_period_end: '2027-02-10T22:00:00Z', next_charge_at: '2027-02-10T22:00:00Z' },
            plan,
            card: null,
            payments: [{ id: 'pay-1', amount_kobo: 500000, currency: 'NGN', paid_at: '2027-01-10T14:00:00Z', channel: 'bank_transfer', kind: 'membership', reference: 'wmt_sample_0001' }],
          }
        : params.has('paid')
        ? {
            subscription: { id: 'sub-1', status: 'active', trial_ends_at: null, current_period_end: inDays(30), next_charge_at: inDays(30) },
            plan,
            card: { card_brand: 'visa', last4: '4081', channel: 'card' },
            payments: [{ id: 'pay-1', amount_kobo: 500000, currency: 'NGN', paid_at: new Date().toISOString(), channel: 'card', kind: 'membership', reference: 'wmt_sample_0001' }],
          }
        : params.has('nofee')
        // NO-FEE (930000): the owner has made her membership free.
        ? { subscription: null, plan, card: null, payments: [], noFee: true }
        : { subscription: null, plan, card: null, payments: [] },
    );
    if (params.has('plans')) {
      // WMT's prices (Muheez, 18 Dec): N5,000 a month, 3 months N13,500, 6 months N26,000, 12 months N50,000.
      const option = (months: number, amount_kobo: number) => ({ id: `plan-${months}`, months, amount_kobo, currency: 'NGN' });
      const plans = [option(1, 500000), option(3, 1350000), option(6, 2600000), option(12, 5000000)];
      qc.setQueryData(planChoicesKey(SPACE.id, USER.id), { on: true, plans, mine: plans[0], next: null, first_payment: !params.has('paid') });
    }
    const ahead = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    // GOAL-WINDOW-OWNER: nothing open, or ?open for everyone and one member.
    qc.setQueryData(['goal-openings', SPACE.id], !params.has('open') ? [] : [
      { id: 'o1', user_id: null, first_name: null, opened_at: '', until: new Date(new Date().setHours(21, 0, 0, 0) + 2 * 86_400_000).toISOString() },
      { id: 'o2', user_id: 'm2', first_name: 'Halimah', opened_at: '', until: new Date(new Date().setHours(12, 0, 0, 0) + 86_400_000).toISOString() },
    ]);
    qc.setQueryData(['free-days', SPACE.id], [
      { day: ahead(-20), reason: 'Independence Day', created_at: '' },
      { day: ahead(12), reason: 'Eid al-Fitr', created_at: '' },
      { day: ahead(13), reason: 'Eid al-Fitr (second day)', created_at: '' },
    ]);
    const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    const lagos = { time_zone: 'Africa/Lagos' };
    const item = (id: string, name: string, extra: Record<string, unknown>) => ({
      id, owner_id: id, member_id: id, day: ahead(-1), kind: 'reflection_note', due_at: hoursFromNow(-2), min_seconds: 300, amount_kobo: null,
      status: 'open', note: null, submitted_at: null, bailed_at: null, confirmed_at: null, cleared_at: null, file_id: null, file: null,
      owner: { first_name: name, ...lagos }, member: { first_name: name }, pct: 52, ...extra,
    });
    const gift = { kind: 'donation', min_seconds: null, amount_kobo: 500000 };
    qc.setQueryData(['admin-missed', SPACE.id], {
      items: [
        item('h', 'Halimah', { status: 'submitted', submitted_at: hoursFromNow(-1), file_id: 'f1', file: { duration_seconds: 312, mime: 'audio/webm' } }),
        ...(params.has('whatsapp') ? [item('w', 'Maryam', { status: 'submitted', submitted_via: 'whatsapp', submitted_at: hoursFromNow(-5) })] : []),
        item('z', 'Zainab', { kind: 'buddy_note', min_seconds: 120, member_id: 'h', member: { first_name: 'Halimah' } }),
        // ?three: everything a missed day can ask for, still owed.
        ...(params.has('three') ? [item('hd', 'Halimah', { owner_id: 'h', member_id: 'h', kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: hoursFromNow(40) })] : []),
        item('t', 'Tunde', { day: ahead(-2), pct: 80, kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: hoursFromNow(6), status: 'submitted', submitted_at: hoursFromNow(-3), file_id: 'f2', file: { duration_seconds: null, mime: 'image/jpeg' } }),
        item('k', 'Kareem', { kind: 'donation', min_seconds: null, amount_kobo: 500000, status: 'bailed_out', bailed_at: hoursFromNow(-20) }),
        // MISSED-TABS: confirmed, and cleared by an admin (sent or not).
        ...(params.has('three') ? [] : [item('hc', 'Halimah', { owner_id: 'h', member_id: 'h', ...gift, status: 'confirmed', confirmed_at: hoursFromNow(-3) })]),
        item('c1', 'Aisha', { day: ahead(-3), status: 'confirmed', confirmed_at: hoursFromNow(-26) }),
        item('c2', 'Ibrahim', { day: ahead(-3), ...gift, status: 'confirmed', confirmed_at: hoursFromNow(-30) }),
        item('c3', 'Maryam', { day: ahead(-4), kind: 'buddy_note', min_seconds: 120, member_id: 'a', member: { first_name: 'Aisha' }, status: 'confirmed', confirmed_at: hoursFromNow(-51) }),
        item('v1', 'Abdullah', { day: ahead(-4), status: 'void', cleared_at: hoursFromNow(-44) }),
        item('v2', 'Sumayyah', { day: ahead(-6), ...gift, status: 'confirmed', confirmed_at: hoursFromNow(-75), cleared_at: hoursFromNow(-75) }),
      ].filter((i) => !params.has('settled') || !['open', 'submitted'].includes(i.status)), // ?settled: nothing left to do
      blocked3: [{ user_id: 'k', first_name: 'Kareem' }],
    });
    // M-64: a made-up receipt, so the open donation shows a proof. ?noproof leaves it out, as when it can't be read.
    if (!params.has('noproof')) {
      qc.setQueryData(['file-link', 'f2'], `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480"><rect width="360" height="480" fill="#f4f1ea"/><text x="32" y="64" font-family="sans-serif" font-size="22" fill="#222">Sample receipt</text><text x="32" y="120" font-family="sans-serif" font-size="32" fill="#222">₦5,000</text><text x="32" y="160" font-family="sans-serif" font-size="16" fill="#555">A charity (made up)</text></svg>')}`);
      qc.setQueryData(['file-link', 'f1'], 'data:audio/webm;base64,');
    }
    const member = (user_id: string, first_name: string, gender: 'brother' | 'sister', extra: Record<string, unknown>) => ({
      user_id, first_name, gender, email: `${first_name.toLowerCase()}@example.test`, role: 'member', membership_status: 'active',
      joined_at: '2026-05-04T09:00:00Z', time_zone: 'Africa/Lagos', family_id: 'fam-1', family_name: 'Ihsan', buddy_id: null, buddy_name: null,
      avg7: 88, missed7: 0, blocked: false, quiet_days: 0, xp: 2140, coins: 38, streak: 6, leave_left: 1,
      subscription_status: 'active', trial_ends_at: null, current_period_end: ahead(11) + 'T09:00:00Z', grace_ends_at: null,
      pardon_reviewer: false, status: 'on_track', ...extra,
    });
    // OWNER-ONLY (800000): as the database gives an admin, no emails and no membership dates (?admin).
    const asAdmin = (rows: Array<Record<string, unknown>>) => params.has('admin')
      ? rows.map((r) => ({ ...r, email: null, trial_ends_at: null, current_period_end: null, grace_ends_at: null })) : rows;
    // MEMBERS-FILTERS: made-up numbers (+234 800 000 00…), for the owner's list only, as the database gives them.
    const NUMBERS: Record<string, string | null> = { ib: '+2348000000018', su: null, h: '+2348000000011', t: '+2348000000012', k: null, z: '+2348000000014', a: '+2348000000015', ab: null, m: '+2348000000017', x: null, ru: null, n1: null, n2: null };
    const sampleMembers = asAdmin([
      member('h', 'Halimah', 'sister', { avg7: 48, missed7: 3, status: 'at_risk', buddy_id: 'z', buddy_name: 'Zainab', fee_free: params.get('nofee') === 'on' }),
      member('t', 'Tunde', 'brother', { family_id: 'fam-2', family_name: 'Falah', avg7: 41, missed7: 4, status: 'at_risk', subscription_status: 'past_due', grace_ends_at: ahead(3) + 'T09:00:00Z' }),
      member('k', 'Kareem', 'brother', { family_id: 'fam-3', family_name: 'Sabr', avg7: 55, missed7: 2, blocked: true, status: 'blocked', subscription_status: 'blocked' }),
      member('z', 'Zainab', 'sister', { avg7: null, quiet_days: 3, status: 'quiet', buddy_id: 'h', buddy_name: 'Halimah', paused_until: ahead(4) }),
      member('a', 'Aisha', 'sister', { family_id: 'fam-4', family_name: 'Noor', avg7: 86, joined_at: ahead(-3) + 'T09:00:00Z', subscription_status: 'trialing', trial_ends_at: ahead(7) + 'T09:00:00Z' }),
      member('ab', 'Abdullah', 'brother', { avg7: 91, pardon_reviewer: true }),
      ...(params.has('solo') ? [
        member('s', 'Safiya', 'sister', { avg7: 72, buddy_id: 'so', buddy_name: 'Sumayyah' }),
        member('so', 'Sumayyah', 'sister', { family_id: null, family_name: null, solo: true, avg7: 80, buddy_id: 's', buddy_name: 'Safiya' }),
      ] : []),
      member('m', 'Maryam', 'sister', { family_id: 'fam-2', family_name: 'Falah', avg7: 88, nothing_to_tick: { why: 'no_goals' } }),
      // MEMBERS-FILTERS: nothing to tick today, and why.
      member('ib', 'Ibrahim', 'brother', { family_id: 'fam-3', family_name: 'Sabr', avg7: null, joined_at: ahead(-2) + 'T09:00:00Z', nothing_to_tick: { why: 'starts', on: ahead(1) } }),
      member('su', 'Sumayyah', 'sister', { family_id: 'fam-4', family_name: 'Noor', avg7: 79, nothing_to_tick: { why: 'paused' } }),
      member('x', 'Xavier', 'brother', { family_id: null, family_name: null, membership_status: 'left', status: 'inactive', avg7: null, leave_left: null, subscription_status: 'ended' }),
      // DEACTIVATE: someone on a break; her old family has room.
      member('ru', 'Ruqayyah', 'sister', { family_id: null, family_name: null, membership_status: 'deactivated', status: 'inactive', avg7: null, leave_left: null, subscription_status: 'paused' }),
      // NEWCOMERS: ?setup, two new sign-ups who haven't finished setting up (no family, nothing counted yet).
      ...(params.has('setup') ? [
        member('n1', 'Habiba', 'sister', { family_id: null, family_name: null, avg7: null, set_up: false, joined_at: ahead(-2) + 'T09:00:00Z', subscription_status: null }),
        member('n2', 'Sodiq', 'brother', { family_id: null, family_name: null, avg7: null, set_up: false, joined_at: ahead(-1) + 'T09:00:00Z', subscription_status: null }),
      ] : []),
    ]);
    qc.setQueryData(['admin-members', SPACE.id], sampleMembers);
    qc.setQueryData(['admin-members', SPACE.id, 'numbers'], sampleMembers.map((r) => ({ ...r, whatsapp: NUMBERS[String((r as Record<string, unknown>).user_id)] ?? null })));
    if (params.has('nofee')) qc.setQueryData(['fee-status', SPACE.id, USER.id], 'no_fee');
    // NO-FEE: what the owner reads on Halimah's sheet (?nofee=on, ?nofee=paid; ?nofee alone, the ordinary sheet).
    if (params.has('nofee')) {
      const on = params.get('nofee') === 'on';
      qc.setQueryData(noFeeKey(SPACE.id, 'h'), {
        on, since: on ? ahead(-6) : null, reason: on ? 'Helps the sisters’ circle with its classes' : null,
        paid_until: params.get('nofee') === 'paid' ? ahead(19) : null, open_request: params.get('nofee') === 'paid', fee_block: false,
        starts_on: ahead(0), amount_kobo: 500000, grace_until: ahead(5),
      });
    }
    // OWNER-ONLY: a made-up number for "Show WhatsApp number" (no database in a sample).
    setSampleNumber({ whatsapp: '+234 800 000 0011', leftToday: params.has('admin') ? 19 : null });
    // HIDE-ALL: ?posted (Tunde posted a lot today), ?posted=hidden (and an admin hid it).
    for (const id of ['h', 't', 'k', 'z', 'a', 'ab', 'm', 'ib', 'su', 'x', 'ru', 's', 'so', 'n1', 'n2']) qc.setQueryData(['recent-posts', SPACE.id, id], { total: 0, sets: [] });
    if (params.has('posted')) {
      const many = { total: 59 };
      qc.setQueryData(['recent-posts', SPACE.id, 't'], params.get('posted') === 'hidden' ? { total: 0, sets: [{ id: 'set-1', hidden_at: '2026-12-31T19:05:00Z', ...many }] } : { ...many, sets: [] });
    }
    qc.setQueryData(['deactivation', SPACE.id, 'ru'], { reason: 'Asked for a break until Ramadan.', deactivated_at: ahead(-12) + 'T09:00:00Z', family_id: 'fam-1', by: { first_name: 'Muheez' } });
    const fm = (userId: string, firstName: string, gender: 'brother' | 'sister') => ({ userId, firstName, gender });
    qc.setQueryData(['families-admin', SPACE.id], {
      families: [
        { id: 'fam-1', name: 'Ihsan', members: [fm('h', 'Halimah', 'sister'), fm('z', 'Zainab', 'sister'), fm('ab', 'Abdullah', 'brother'), fm('s', 'Safiya', 'sister')], pairs: [] },
        { id: 'fam-2', name: 'Falah', members: [fm('t', 'Tunde', 'brother'), fm('m', 'Maryam', 'sister')], pairs: [] },
        { id: 'fam-3', name: 'Sabr', members: [fm('k', 'Kareem', 'brother')], pairs: [] },
        { id: 'fam-4', name: 'Noor', members: Array.from({ length: 10 }, (_, i) => fm(`n${i}`, `Member ${i + 1}`, 'sister')), pairs: [] },
      ],
      unassigned: [],
    });
    qc.setQueryData(['my-extension', 'sub-1'], null);
    const ext = (id: string, first_name: string, kind: 'donation' | 'renewal', status: 'pending' | 'approved' | 'declined' | 'expired' | 'closed', extra = {}) => ({
      id, user_id: id, kind, status, reason: kind === 'donation' ? 'My salary comes in on Friday.' : 'My card was replaced; the new one arrives next week.',
      deadline: inDays(kind === 'donation' ? 1 : 3), new_due_at: null, note: null, created_at: inDays(-0.2), decided_at: null,
      member: { first_name, time_zone: 'Africa/Lagos' }, ...extra,
    });
    qc.setQueryData(['admin-extensions', SPACE.id], [
      ext('x1', 'Halimah', 'donation', 'pending'),
      ext('x2', 'Tunde', 'renewal', 'pending'),
      ext('x3', 'Kareem', 'donation', 'approved', { new_due_at: inDays(6), note: 'Thank you for asking early.' }),
      ext('x4', 'Zainab', 'renewal', 'declined', { note: 'Please pay this week.' }),
      ext('x5', 'Safiya', 'donation', 'closed'),
    ]);
    // D-21: who used "I slept off" (/dev/you/slept-off).
    qc.setQueryData(['admin-slept-off', SPACE.id], [
      { id: 's1', user_id: 'u1', day: inDays(-2).slice(0, 10), used_at: inDays(-1), open_until: inDays(-0.6), first_name: 'Halimah', time_zone: 'Africa/Lagos', status: 'met' },
      { id: 's3', user_id: 'u3', day: inDays(-1).slice(0, 10), used_at: inDays(-0.05), open_until: inDays(0.4), first_name: 'Zainab', time_zone: 'Africa/Lagos', status: 'missed' },
      { id: 's2', user_id: 'u2', day: inDays(-9).slice(0, 10), used_at: inDays(-8.5), open_until: inDays(-8.1), first_name: 'Tunde', time_zone: 'Africa/Lagos', status: 'missed' },
    ]);
    if (window.location.pathname.endsWith('/space')) seedOwnerSettings(qc, SPACE.id, params);
    if (window.location.pathname.endsWith('/platform')) seedPlatform(qc, params);
    if (params.has('shop') || window.location.pathname.includes('/shop')) seedShop(qc, SPACE.id, USER.id, params);
    seedInvites(qc, SPACE.id, USER.id, params); // INVITE-1: /dev/you/invite and /dev/you/invites-admin
    seedHistory(qc, SPACE.id, USER.id, params); // FINISH-YOU: /dev/you/history and the coins on /dev/you/shop
    seedUndoMissed(qc, SPACE.id, params); // UNDO-MISS: /dev/you/missed-days/undo
    seedMemberDays(qc, SPACE.id); // MISSED-DAY-PAGE: "See what happened" in /dev/you/missed-days
    seedPauseRequests(qc, SPACE.id, USER.id, params); // PAUSE-REQUEST: /dev/you/pause and /dev/you/pause-requests
    // SPACES-EXIT: Settings, and /dev/you?groups, for someone in two groups.
    const two = params.has('groups') || window.location.pathname.endsWith('/settings');
    qc.setQueryData(mySpacesKey(USER.id), [SPACE, ...(two ? [{ id: 'dev-2', slug: 'ramadan', name: 'Ramadan Circle', role: 'member' }] : [])]);
    // UX-ADMIN: the admin home's "Needs you" (?calm: nothing waiting).
    const calm = params.has('calm');
    // ?unread: no count could be read (a weak connection).
    const none = { reports: null, missed: null, extensions: null, pauses: null, changes: null, problems: null, shop: null, noFamily: null, noBuddy: null };
    for (const owner of [true, false]) {
      qc.setQueryData([...adminCountsKey(SPACE.id), params.has('shop'), owner], params.has('unread') ? none : calm
        ? { reports: 0, missed: 0, extensions: owner ? 0 : null, pauses: 0, changes: 0, problems: 0, shop: params.has('shop') ? 0 : null, noFamily: 0, noBuddy: 0, noBuddyPaused: 0, noBuddyAlone: 0 }
        // ADMIN-WAITING: two who can be paired now, one on a pause and one with nobody to pair with.
        : { reports: 0, missed: 3, extensions: owner ? 2 : null, pauses: 1, changes: 1, problems: 2, shop: params.has('shop') ? 1 : null, noFamily: 0, noBuddy: 2, noBuddyPaused: 1, noBuddyAlone: 1,
            // NEWCOMERS: ?setup, two who put the welcome off.
            ...(params.has('setup') ? { notSetUp: 2 } : {}) });
    }
    // M-49: Delete my account counts what goes.
    if (window.location.pathname.endsWith('/delete')) {
      qc.setQueryData(mySpacesKey(USER.id), [SPACE]);
      qc.setQueryData(historyKey(SPACE.id, USER.id), { days: Array.from({ length: 296 }, (_, i) => ({ day: String(i), status: 'met', pct: 90 })), sleptOff: [], xp: [], coins: [], streak: 12, bestStreak: 19 } satisfies MyHistory);
    }
    return qc;
  });
  const [store] = useState(() => ({ api: makeStore(params), base: '/dev/store' }));
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={space}>
          <WithCoach client={client} user={USER.id} bar>
          <DevAdminFrame maxWidth={window.location.pathname.endsWith('/missed-days') && window.innerWidth >= 1024 ? 1100 : 600}>
            <StoreContext.Provider value={store}><Outlet /></StoreContext.Provider>
          </DevAdminFrame>
          </WithCoach>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
