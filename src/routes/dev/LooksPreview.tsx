import type { JoinDirectFailure } from '../../lib/joinDirect';
import { lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { graceKey, type Grace } from '../../lib/grace';
import { membershipKey } from '../../lib/membership';
import { seedPauseRequests } from './pauseRequestsSample';
import type { Course } from '../../lib/learn';
import { missedDonationsKey, type DonationData } from '../../lib/missedDonations';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { moveKey, moveOpenKey } from '../../lib/move';
import type { Money } from '../../lib/money';
import { prayersApartKey } from '../../lib/prayersApartDay';
import { sleptOffKey, type SleptOffState } from '../../lib/sleptOff';
import { familyConsentKey, onboardingKey, spaceRulesKey, type Onboarding, type SpaceRules } from '../../lib/onboarding';
import { coachAnswersKey, type CoachAnswerReport } from '../../lib/coachAnswers';
import { problemsKey, type ProblemReport } from '../../lib/problems';
import type { CircleDetails, HifdhLog, QuranCircle, QuranProgress } from '../../lib/quran';
import { myDayKey, type MyDay } from '../../lib/today';
import { profileKey, type Profile } from '../../lib/you';
import { AccountDeleting, LoadFailed, NotConfigured, NotThisSpace } from '../auth/Gate';
import { NoSpace } from '../auth/NoSpace';
import { AuthScreen } from '../auth/AuthScreen';
import { SortOut } from '../admin/Payments';
import { WithCoach } from './CoachPreview';
import { MoveMe } from '../you/MoveMe';
import { ReportProblem } from '../you/ReportProblem';
import you from '../you/You.module.css';

/**
 * /dev/looks/...: TH-01 previews of the screens that had no /dev route, with made-up data only and
 * no sign-in. Nothing talks to Supabase.
 *   auth/no-space, auth/not-this-space, auth/deleting, auth/load-failed, auth/not-configured, auth/joining
 *   welcome/1 to welcome/6 (?old: moved from the old app; ?family: the family reveal on step 6)
 *   grace, comeback, pause, certificates, certificates/:id, problems, missed/:id (open, again, buddy, submitted, confirmed, note, whatsapp, whatsapp-overdue, gone), donations/history
 *   grow/quran, grow/quran/revision, grow/quran/check, grow/learn, grow/learn/:course, grow/money, grow/money/:screen/:entry
 *   payments-check (the nightly check with Paystack; ?state=empty before the first run)
 *   you-sections (Move me and Report a problem)
 * ?state=loading, ?state=error and ?state=empty show those states where the screen has them;
 * ?long uses long names and text; ?role=member, admin or owner sets who is looking.
 */
const SPACE_ID = 'dev-space';
const USER = { id: 'me', email: 'member@example.test' };
const DAY = 86_400_000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const date = (days: number) => iso(days).slice(0, 10);
const LONG_NAME = 'Abdulrahmaniyyah-Oluwaseunfunmi';
const LONG_TEXT = 'A very long line that has to wrap more than once on a phone, with one unbroken part: Alhamdulillahirabbilalameenalhamdulillahirabbilalameen.';

type Load<K extends string> = () => Promise<Record<K, ComponentType>>;
const screen = (load: Load<'Component'>) => lazy(() => load().then((m) => ({ default: m.Component })));
const Welcome = screen(() => import('../welcome/Welcome'));
const GraceScreen = screen(() => import('../grace/Grace'));
const Comeback = screen(() => import('../grace/Comeback'));
const Pause = screen(() => import('../grace/Pause'));
const Certificates = screen(() => import('../certificates/Certificates'));
const CertificateScreen = screen(() => import('../certificates/Certificate'));
const Problems = screen(() => import('../admin/Problems'));
const Missed = screen(() => import('../missed/MissItem'));
const DonationHistory = screen(() => import('../donations/History'));
const Grow = screen(() => import('../tabs/Grow'));
const AddCourseScreen = screen(() => import('../learn/AddCourse'));
const CourseScreen = screen(() => import('../learn/Course'));
const MoneyScreen = screen(() => import('../money/Money'));
const Quran = lazy(() => import('../quran/Quran').then((m) => ({ default: m.Quran })));

function seed(qc: QueryClient, params: URLSearchParams) {
  const state = params.get('state');
  const long = params.has('long');
  const empty = state === 'empty';
  const name = long ? LONG_NAME : 'Halimah';

  qc.setQueryData(profileKey(USER.id), {
    id: USER.id, first_name: long ? LONG_NAME : 'Amina', gender: empty ? null : 'sister', time_zone: 'Africa/Lagos',
    family_visibility_at: null, deletion_requested_at: null, created_at: '2026-03-02T09:00:00Z',
  } satisfies Profile);
  qc.setQueryData(['inbox-unread', USER.id], 0);
  if (state === 'loading' || state === 'error') return;

  qc.setQueryData(spaceRulesKey(SPACE_ID), { standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5, notesDue: '09:00:00', buddyMinutes: 2, pledgeKobo: 500_000, pledgeHours: 72, leave: 1, pardon: true, prayersMust: false } satisfies SpaceRules);
  qc.setQueryData(['rules-accepted', SPACE_ID, USER.id], new Date().toISOString()); // RULES-FIRST
  qc.setQueryData(onboardingKey(SPACE_ID, USER.id), {
    step: 1, focus: empty ? [] : ['deen', 'health'], blockers: [], completed_at: null, from_old_app: params.has('old'),
  } satisfies Onboarding);
  qc.setQueryData(familyConsentKey(SPACE_ID, USER.id), { perSpace: true, at: params.has('family') ? iso(-1) : null });
  qc.setQueryData(['my-family', SPACE_ID, USER.id], params.has('family') && !empty ? {
    id: 'fam-1', name: long ? 'Al-Muhsinina wal-Muhsinat' : 'Ihsan',
    members: ['me', 'h', 'z', 's', 'm', 'a', 'k'].map((id, i) => ({
      userId: id, gender: 'sister' as const, firstName: [null, name, 'Zainab', 'Safiya', 'Maryam', 'Aisha', 'Khadijah'][i] ?? 'Amina',
    })),
    pairs: [{ id: 'p1', a: 'me', b: 'h', kind: 'buddy' as const }],
  } : null);

  // NEWCOMERS: ?practise, a membership whose 10 days start on 1 January (a practice tick before it), for the pause sheet.
  if (params.has('practise')) {
    qc.setQueryData(membershipKey(SPACE_ID, USER.id), {
      subscription: { id: 'sub-1', status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01', current_period_end: null, next_charge_at: null },
      plan: { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 }, card: null, payments: [],
    });
  }
  // SOLAH-WORDS: ?apart, "I slept off" is on and the prayers stand apart.
  if (new URLSearchParams(window.location.search).has('apart')) {
    qc.setQueryData(prayersApartKey(SPACE_ID), '2026-01-01');
    qc.setQueryData(sleptOffKey(SPACE_ID), { enabled: true, month: '2026-01-01', available: true, used: null } satisfies SleptOffState);
  }
  qc.setQueryData(graceKey(SPACE_ID), {
    leave: { this_month: empty ? 0 : 2, next_month: 1 },
    bookedLeave: empty || params.has('paused') ? [] : [{ day: date(4) }],
    pause: params.has('paused') ? { start_day: date(3), end_day: date(17) } : null,
    support: empty ? null : { mentor: name },
    recent: empty ? [] : [
      { day: date(-2), status: 'missed' }, { day: date(-6), status: 'pardoned' }, { day: date(-9), status: 'leave' },
    ],
    pardonable: empty ? [] : [{ member_id: 'h', first_name: name, day: date(-2) }],
    toReview: empty ? [] : [{ id: 'r1', member_name: 'Zainab', buddy_name: name, day: date(-3), yes: 1, no: 0, panel: 3, my_vote: params.has('vote') ? null : true }],
  } satisfies Grace);
  qc.setQueryData(spaceRulesKey(SPACE_ID), {
    standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5, notesDue: '09:00:00', buddyMinutes: 2,
    pledgeKobo: 500_000, pledgeHours: 72, leave: 1, pardon: true, prayersMust: false,
  } satisfies SpaceRules);

  // ?coins: enough coins to pay for a missed day's donation.
  // ?owed: a donation still open, so coins can pay for it.
  qc.setQueryData(missItemsKey(SPACE_ID, USER.id), params.has('owed') ? [{
    id: 'open', space_id: SPACE_ID, owner_id: USER.id, member_id: USER.id, day: date(-1), kind: 'donation', due_at: iso(2), min_seconds: null,
    amount_kobo: 500_000, status: 'open', note: null, submitted_at: null, member: { first_name: 'Amina', gender: 'sister' },
  } satisfies MissItem] : []);

  // PAUSE-REQUEST: her requests and her actions for the request form (?state=empty: none).
  seedPauseRequests(qc, SPACE_ID, USER.id, empty ? new URLSearchParams('none') : params);

  const task = (id: string, title: string) => ({
    id, title, anchor: 'any_time' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: false,
  });
  qc.setQueryData(myDayKey(SPACE_ID, USER.id), {
    day: date(0), now: iso(0), lock_at: iso(0.4), time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: empty ? [] : [
      task('t1', long ? LONG_TEXT : "Read 2 pages of Qur'an"), task('t2', 'Morning adhkar'), task('t3', 'Walk 6,000 steps'),
      task('t4', 'One Python lesson'),
    ],
    result: null, yesterday: null, stats: { coins: params.has('coins') ? 120 : 46, xp: 420, streak: 3, best_streak: 9 }, week: { on_track: 2, closed: 3 },
    family: null, has_goals: true, plan_month: null, bonus: [],
  } satisfies MyDay);

  qc.setQueryData(certificatesKey(USER.id), (empty ? [] : [
    { id: 'c1', kind: 'belt', title: 'Yellow belt', detail: long ? LONG_TEXT : '1,000 XP', code: 'WMT-DEV1-0001', issued_at: '2026-11-30T09:00:00Z', revoked_at: null },
    { id: 'c2', kind: 'streak', title: '30-day streak', detail: null, code: 'WMT-DEV1-0002', issued_at: '2026-10-12T09:00:00Z', revoked_at: '2026-10-20T09:00:00Z' },
  ]) satisfies Certificate[]);

  const report = (id: string, message: string, handled: boolean): ProblemReport => ({
    id, user_id: 'h', message, screen: '/today', app_version: 'local', created_at: iso(-0.1), handled_at: handled ? iso(0) : null,
    member: { first_name: name },
  });
  qc.setQueryData(problemsKey(SPACE_ID), empty ? [] : [
    report('p1', long ? LONG_TEXT : "I ticked Fajr, but it wasn't ticked after I opened the app again.", false),
    report('p2', 'The page was blank for a moment.', false), report('p3', 'Fixed already.', true),
  ]);
  // COACH-REPORT: problems?coach, for the owner.
  if (params.has('coach')) qc.setQueryData(coachAnswersKey(SPACE_ID), [
    { id: 'r1', reason: 'wrong', line: 'I said I work nights, so mornings don’t suit me.', version: 'local', day: '2026-12-30', handled: false,
      answer: 'Here’s a small start around the bus.\nGoal: Read more this month\n1. Read for 10 minutes on the bus (Weekdays, in the morning). You said the bus is quiet.' },
    { id: 'r2', reason: 'religion', line: null, answer: null, version: 'local', day: '2026-12-29', handled: false },
    { id: 'r3', reason: 'unkind', line: 'It felt cold.', answer: null, version: 'local', day: '2026-12-28', handled: true },
  ] satisfies CoachAnswerReport[]);

  const miss = (id: string, extra: Partial<MissItem>) => qc.setQueryData(['miss-item', id], {
    id, space_id: SPACE_ID, owner_id: USER.id, member_id: USER.id, day: date(-1), kind: 'donation', due_at: iso(2), min_seconds: null,
    amount_kobo: 500_000, status: 'open', note: null, submitted_at: null, member: { first_name: name, gender: 'sister' }, ...extra,
  } satisfies MissItem);
  miss('open', {});
  miss('again', { note: long ? LONG_TEXT : 'The receipt is cut off at the top.' });
  miss('buddy', { kind: 'buddy_note', member_id: 'h', min_seconds: 120, amount_kobo: null });
  miss('submitted', { status: 'submitted', submitted_at: iso(0) });
  miss('confirmed', { status: 'confirmed' });
  // D-05c: a voice note, with the WhatsApp way on; then said to be sent there, before and past its deadline.
  const note = { kind: 'reflection_note', min_seconds: 300, amount_kobo: null } as const;
  miss('note', note);
  miss('whatsapp', { ...note, status: 'submitted', submitted_via: 'whatsapp', submitted_at: iso(0) });
  miss('whatsapp-overdue', { ...note, status: 'submitted', submitted_via: 'whatsapp', submitted_at: iso(-0.5), due_at: iso(-0.2) });
  // NOTES-ON-WHATSAPP: ?nowhatsapp is a Space that doesn't take WhatsApp notes, where the recorder shows.
  qc.setQueryData(['miss-notes-whatsapp', SPACE_ID], !params.has('nowhatsapp'));
  qc.setQueryData(['miss-item', 'gone'], null);
  // D-20: asked and waiting, and given more time.
  miss('asked', {});
  miss('given', { due_at: iso(5) });
  qc.setQueryData(['my-extension', 'open'], null);
  const asked = { kind: 'donation', reason: 'My salary comes in on Friday.', deadline: iso(2), created_at: iso(-1) };
  qc.setQueryData(['my-extension', 'asked'], { ...asked, id: 'x2', status: 'pending', new_due_at: null, note: null, decided_at: null });
  qc.setQueryData(['my-extension', 'given'], { ...asked, id: 'x3', status: 'approved', new_due_at: iso(5), note: long ? LONG_TEXT : 'Thank you for asking early.', decided_at: iso(0) });
  qc.setQueryData(['my-extension', 'again'], {
    id: 'x1', kind: 'donation', status: 'declined', reason: 'My salary comes in on Friday.', deadline: iso(2), new_due_at: null,
    note: 'Please send what you can.', created_at: iso(-1), decided_at: iso(0),
  });

  const donation = (id: string, status: MissItem['status'], days: number) => ({
    id, day: date(days), due_at: iso(days + 3), amount_kobo: 500_000, status, proof_date: status === 'open' ? null : date(days + 1),
  });
  const history = empty ? [] : [donation('open', 'open', -1), donation('d2', 'submitted', -5), donation('d3', 'confirmed', -9)];
  qc.setQueryData([...missedDonationsKey, SPACE_ID, USER.id, 1], {
    time_zone: 'Africa/Lagos', today: date(0),
    periods: { today: { amount: '0', count: 0 }, month: { amount: empty ? '0' : '1000000', count: empty ? 0 : 2 }, all: { amount: empty ? '0' : '2500000', count: empty ? 0 : 5 } },
    unpaid: history[0] ?? null, awaiting: empty ? 0 : 1, history, more: !empty,
  } satisfies DonationData);

  const circle: QuranCircle = { id: 'circle', name: long ? LONG_TEXT.slice(0, 78) : 'Ihsan circle', goal: 'Read Surah Al-Kahf together before Jumu’ah.', status: 'active', role: 'facilitator' };
  qc.setQueryData(['quran', SPACE_ID, USER.id], {
    progress: {
      today: date(0), start_page: 1, page: 134, today_pages: 2, month_pages: 46, monthly_goal: 60,
      focus: empty ? '' : 'Surah Al-Mulk', unit: 'ayat', target: 30, memorised: empty ? 0 : 12, streak: empty ? 0 : 4,
    } satisfies QuranProgress,
    logs: (empty ? [] : [
      { id: 'l1', day: date(-2), portion: 'Al-Mulk 10–12', unit: 'ayat', units: 3, firmness: 3, revises: null },
      { id: 'l2', day: date(-20), portion: 'Al-Mulk 1–9', unit: 'ayat', units: 9, firmness: 4, revises: null },
    ]) satisfies HifdhLog[],
    circles: empty ? [] : [circle, { id: 'c2', name: 'Fajr circle', goal: 'One page after Fajr.' }, { id: 'c3', name: 'Weekend circle', goal: '', status: 'pending', role: 'member' }],
  });
  qc.setQueryData(['quran-circle', circle.id, USER.id], {
    members: [USER.id, 'h', 'z', 's'].map((id, i) => ({
      user_id: id, first_name: [null, name, 'Zainab', 'Safiya'][i] ?? 'Amina', member_role: i === 0 ? 'facilitator' : 'member',
      member_status: i === 3 ? 'pending' : 'active', pages: [14, 22, 0, 0][i] ?? 0, goal_done: i === 1,
    })),
    checks: [
      { id: 'k1', member_id: 'h', checker_id: USER.id, portion: 'Al-Mulk 10–12', rating: null, feedback: null, revision_due_on: null },
      { id: 'k2', member_id: 'z', checker_id: USER.id, portion: 'Al-Fatihah 2–3', rating: 3, feedback: 'Clear and steady.', revision_due_on: null },
    ],
    meetings: [{ id: 'm1', title: 'Weekly reading', starts_at: iso(-1), quran_attendance: [] }],
    notes: [{ id: 'n1', sender_id: 'h', recipient_id: USER.id, kind: 'encouragement', body: 'Your reading is getting smoother.' }],
  } as unknown as CircleDetails);

  const lesson = (n: number, done: boolean) => ({
    id: 'lesson' + n, title: long && n === 3 ? LONG_TEXT : 'Lesson ' + n, study_on: date(n * 2 - 6), position: n, completed_at: done ? iso(-1) : null,
  });
  const course: Course = {
    id: 'course', title: long ? LONG_TEXT.slice(0, 90) : 'Python for data analysis', provider: 'Sample school', starts_on: date(-6),
    learn_schedules: [{ frequency: 2, weekdays: [2, 6], target_minutes: 30, due_time: '21:00:00', effective_on: date(-6) }],
    learn_breaks: [{ starts_on: date(10), ends_on: date(14) }], learn_milestones: [{ id: 'ms', title: 'Clean a sales file', due_on: date(6) }],
    learn_lessons: [1, 2, 3, 4, 5].map((n) => lesson(n, n < 3)),
  };
  qc.setQueryData(['learn', SPACE_ID, USER.id], { enabled: true, courses: empty ? [] : [course], today: date(0) });
  qc.setQueryData(['learn-plan', SPACE_ID, course.id], [
    { day: date(-2), target_minutes: 30, minutes: 26, status: 'met' }, { day: date(1), target_minutes: 30, minutes: 0, status: 'planned' },
  ]);

  const month = date(0).slice(0, 7) + '-01';
  qc.setQueryData(['money', SPACE_ID, USER.id, null], {
    today: date(0), month, months: [month], income: empty ? '0' : '65000000', spent: empty ? '0' : '71550000', saved: empty ? '0' : '15000000',
    plan: empty ? null : { budget_kobo: 50_000_000, income_target_kobo: 64_000_000, savings_target_kobo: 15_000_000, note: 'Cook at home in the week.' },
    budget_items: empty ? [] : [{ category: long ? LONG_TEXT.slice(0, 100) : 'Food', amount_kobo: 9_000_000, spent_kobo: '5510000' }],
    recent: empty ? [] : [
      { id: 'salary', kind: 'income', amount_kobo: 65_000_000, category: 'Salary', note: '', entry_on: date(-3) },
      { id: 'food', kind: 'spent', amount_kobo: 1_840_000, category: 'Food', note: long ? LONG_TEXT : 'Food and groceries', entry_on: date(-4) },
    ],
    goals: empty ? [] : [{ id: 'fund', kind: 'saving', title: 'Emergency fund', target_kobo: 20_000_000, progress_kobo: 10_000_000, due_on: null, note: '' }],
  } satisfies Money);

  qc.setQueryData(moveOpenKey(SPACE_ID), true);
  qc.setQueryData(moveKey(SPACE_ID, USER.id), { status: params.get('move') ?? 'none', readOnlyAt: null });
}

function AuthStates() {
  const { state } = useParams();
  // #750 review: ?place shows the "save your place first" step, naming the signed-in email.
  // NO-MEMBERSHIP: ?failed=deactivated (or another reason) shows the page after Join was refused.
  if (state === 'no-space') {
    const ask = new URLSearchParams(window.location.search);
    return <NoSpace failed={ask.has('place') ? 'place_needed' : (ask.get('failed') as JoinDirectFailure | null)} />;
  }
  if (state === 'not-this-space') return <NotThisSpace elsewhere />;
  if (state === 'deleting') return <AccountDeleting />;
  if (state === 'not-configured') return <NotConfigured />;
  if (state === 'load-failed') return <LoadFailed onRetry={() => undefined} />;
  if (state === 'joining') return <AuthScreen documentTitle="Joining" title="Joining…" lead="One moment while we add you to your group." />;
  return <NotConfigured />;
}

function YouSections() {
  return <div className={you.body}>
    <MoveMe spaceId={SPACE_ID} userId={USER.id} />
    <ReportProblem spaceId={SPACE_ID} />
  </div>;
}

const line = (reference: string) => ({ reference, amount_kobo: 500_000, paid_at: iso(-1) });
const RECONCILIATION = {
  run_at: iso(0), ok: false, paystack_count: 12, wmt_count: 11, missing_in_wmt: [line('sample-reference-one')], missing_in_paystack: [],
  amount_mismatch: [{ reference: 'sample-reference-two', paystack_kobo: 500_000, wmt_kobo: 450_000 }],
  status_mismatch: [{ reference: 'sample-reference-three', paystack_status: 'success', wmt_status: 'pending' }],
} as unknown as Parameters<typeof SortOut>[0]['report'];

function PaymentsCheck() {
  return <div style={{ padding: '0 var(--page-x)' }}><SortOut report={new URLSearchParams(window.location.search).get('state') === 'empty' ? null : RECONCILIATION} /></div>;
}

export function Component() {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const [client] = useState(() => {
    const loading = params.get('state') === 'loading';
    const qc = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, refetchInterval: false, retry: loading, retryDelay: 2 ** 30 } },
    });
    seed(qc, params);
    return qc;
  });
  const asked = params.get('role');
  const role = asked === 'member' || asked === 'admin' ? asked : 'owner';
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={{ id: SPACE_ID, slug: 'wmt', name: 'We Move Tomorrow', role }}>
          <WithCoach client={client} user={USER.id} bar>
          <Suspense fallback={null}>
            <Routes>
              <Route path="auth/:state" element={<AuthStates />} />
              <Route path="welcome/:step" element={<Welcome />} />
              <Route path="*" element={<div style={{ maxWidth: 900, margin: '0 auto' }}><Screens /></div>} />
            </Routes>
          </Suspense>
          </WithCoach>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

/** The app's own column (AppShell.module.css), so these screens show as wide as a member sees them. */
const Column = ({ children }: { children: ReactNode }) => <div style={{ maxWidth: 600, margin: '0 auto' }}>{children}</div>;

function Screens() {
  return (
    <Routes>
      <Route path="grace" element={<Column><GraceScreen /></Column>} />
      <Route path="comeback" element={<Column><Comeback /></Column>} />
      <Route path="pause" element={<Column><Pause /></Column>} />
      <Route path="certificates" element={<Certificates />} />
      <Route path="certificates/:id" element={<CertificateScreen />} />
      <Route path="problems" element={<Problems />} />
      <Route path="missed/:id" element={<Missed />} />
      <Route path="donations/history" element={<DonationHistory />} />
      <Route path="grow/quran/revision" element={<Quran screen="revision" />} />
      <Route path="grow/quran/check" element={<Quran screen="recitation" />} />
      <Route path="grow/learn/add" element={<AddCourseScreen />} />
      <Route path="grow/learn/:course" element={<CourseScreen />} />
      <Route path="grow/money/:screen/:entry?" element={<MoneyScreen />} />
      <Route path="grow/:section" element={<Grow />} />
      <Route path="payments-check" element={<PaymentsCheck />} />
      <Route path="you-sections" element={<YouSections />} />
      <Route path="*" element={<Navigate to="/dev/looks/grace" replace />} />
    </Routes>
  );
}
