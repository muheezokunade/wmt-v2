import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { WatchHow } from '../../components/HowTo';
import { howTo, lengthLabel } from '../../lib/howto';
import { Button, skyEnd } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { buddyOf, familyTitle, initials, useMyFamily } from '../../lib/families';
import { myGoalTitles, saveGoal } from '../../lib/goals';
import {
  BLOCKERS, FOCUS, STARTER_PLAN, acceptCovenant, completeOnboarding, finishLater, giveFamilyConsent, onboardingKey,
  familyConsentKey, hasFamilyConsent, useFamilyConsent,
  onboardingMessage, saveAboutMe, saveOnboarding, suggestPlan, useOnboarding, welcomePath, type Onboarding,
} from '../../lib/onboarding';
import { profileKey, useProfile } from '../../lib/you';
import { ManifestoText } from '../manifesto/ManifestoText';
import s from './Welcome.module.css';

/**
 * The first 10 days (D-11; 07 C20; canvas First 10 days 1 to 6): six short steps after joining.
 * 1 name, Brother/Sister and 18+; 2 what you want to make progress on; 3 what gets in the way;
 * 4 a starter plan (actions start tomorrow); 5 the covenant; 6 consent for the family to see
 * your day (DEC-15), then the family reveal, then the manifesto (MAN-01, /welcome/manifesto): "I've read
 * it, Bismillah" finishes joining. "Save and finish later" opens the app; Today keeps a checklist card
 * until it's done. Finishing is the saved choice, so a member who has finished never sees it again.
 */

const STEPS = 6;

function Frame({ step, children, onBack }: { step: number; children: ReactNode; onBack?: () => void }) {
  const auth = useAuth();
  const onboarding = useOnboarding(useSpace().id, auth.user?.id ?? null);
  const path = welcomePath(onboarding.data);
  const at = Math.max(0, path.indexOf(step)) + 1;
  const total = path.length;
  const space = useSpace();
  const navigate = useNavigate();
  return (
    <div className={s.page}>
      <header className={s.head}>
        <button type="button" className={s.back} aria-label="Back" disabled={!onBack} onClick={onBack}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <div className={s.dots} role="img" aria-label={`Step ${at} of ${total}`}>
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`${s.dot} ${i + 1 < at ? s.dotDone : ''} ${i + 1 === at ? s.dotNow : ''}`} />
          ))}
        </div>
        <button
          type="button"
          className={s.later}
          onClick={() => {
            finishLater(space.id);
            navigate('/today', { replace: true });
          }}
        >
          Save and finish later
        </button>
      </header>
      <main className={s.main}>{children}</main>
    </div>
  );
}

export function Component() {
  const params = useParams();
  const reading = params.step === 'manifesto';
  const step = reading ? STEPS : Math.max(1, Math.min(STEPS, Number(params.step) || 1));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const profile = useProfile(userId);
  const onboarding = useOnboarding(space.id, userId);
  const family = useMyFamily(space.id, userId);
  const consent = useFamilyConsent(space.id, userId);

  const [name, setName] = useState('');
  const [gender, setGender] = useState<'brother' | 'sister' | null>(null);
  const [adult, setAdult] = useState(false);
  const [focus, setFocus] = useState<string[]>([]);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [plan, setPlan] = useState<string[] | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  // MAN-01: set when "I've read it, Bismillah" finishes joining here, so it goes on to the family, not to the read-again page.
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile.data) {
      setName((n) => n || profile.data?.first_name || '');
      setGender((g) => g ?? profile.data?.gender ?? null);
    }
  }, [profile.data]);
  useEffect(() => {
    // A-02: the consent belongs to this Space's membership. Once given it stays given here.
    if (consent.data && profile.data) setConsented((c) => c || hasFamilyConsent(consent.data, profile.data?.family_visibility_at));
  }, [consent.data, profile.data]);
  useEffect(() => {
    if (onboarding.data) {
      setFocus((f) => (f.length ? f : onboarding.data?.focus ?? []));
      setBlockers((b) => (b.length ? b : onboarding.data?.blockers ?? []));
    }
  }, [onboarding.data]);

  const go = (n: number) => navigate(`/welcome/${n}`);
  const path = welcomePath(onboarding.data);
  const fromOldApp = Boolean(onboarding.data?.from_old_app);
  const prev = path[path.indexOf(step) - 1];
  const back = prev ? () => go(prev) : undefined;
  const after1 = path[1] ?? 2;

  async function run(action: () => Promise<void>, next?: number) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (userId) {
        await queryClient.invalidateQueries({ queryKey: onboardingKey(space.id, userId) });
        await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      }
      if (next) go(next);
    } catch (err) {
      setError(onboardingMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const errorLine = error && (
    <p className={s.error} role="alert">
      {error}
    </p>
  );

  // Moved from the old app: no focus, blockers or starter plan (their goals came with them).
  if (fromOldApp && step > 1 && step < 5) return <Navigate to="/welcome/5" replace />;

  if (step === 1) {
    const genderLocked = Boolean(profile.data?.gender);
    const adultDone = Boolean(profile.data?.adult_confirmed_at);
    return (
      <Frame step={1}>
        {fromOldApp ? (
          <>
            <h1 className={s.title}>Welcome to the new WMT.</h1>
            <p className={s.lead}>Your goals, days, coins and belt came with you. Check a few things first.</p>
          </>
        ) : (
          <>
            <h1 className={s.title}>Before we start disturbing your life, let&apos;s get to know you a little.</h1>
            <p className={s.lead}>I can&apos;t not know your name.</p>
          </>
        )}
        <label className={s.label} htmlFor="onb-name">
          What should I call you?
        </label>
        <input id="onb-name" className={s.input} maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
        <span className={s.label}>And how should we identify you?</span>
        <div className={s.pills} role="radiogroup" aria-label="Brother or sister">
          {(['brother', 'sister'] as const).map((g) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={gender === g}
              disabled={genderLocked}
              className={`${s.pill} ${gender === g ? s.pillOn : ''}`}
              onClick={() => setGender(g)}
            >
              {g === 'brother' ? 'Brother' : 'Sister'}
            </button>
          ))}
        </div>
        <p className={s.note}>
          This helps us make safer accountability matches.{' '}
          {gender ? `Your buddy will always be a ${gender} too. ` : ''}
          {genderLocked ? 'Ask an admin if this is wrong. ' : ''}WMT is for members aged 18 and over.
        </p>
        {!adultDone && (
          <label className={s.check}>
            <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            I&apos;m 18 or over.
          </label>
        )}
        <div className={s.spacer} />
        {errorLine}
        <Button
          block
          disabled={busy || name.trim().length < 1 || !gender || (!adultDone && !adult)}
          onClick={() =>
            void run(async () => {
              await saveAboutMe(userId as string, name, genderLocked ? null : gender, !adultDone && adult);
              await saveOnboarding(space.id, after1);
            }, after1)
          }
        >
          Continue
        </Button>
      </Frame>
    );
  }

  if (step === 2) {
    return (
      <Frame step={2} onBack={back}>
        <h1 className={s.title}>What would you really like to make progress on right now?</h1>
        <p className={s.lead}>Tap everything that&apos;s true. This is the big picture; we&apos;ll make it small and daily next.</p>
        <div className={s.chips}>
          {FOCUS.map((f) => (
            <button key={f.id} type="button" aria-pressed={focus.includes(f.id)} className={`${s.pill} ${focus.includes(f.id) ? s.pillOn : ''}`} onClick={() => setFocus(toggle(focus, f.id))}>
              {f.label}
            </button>
          ))}
        </div>
        <div className={s.spacer} />
        {errorLine}
        <Button block disabled={busy || focus.length === 0} onClick={() => void run(() => saveOnboarding(space.id, 3, focus), 3)}>
          That&apos;s me
        </Button>
      </Frame>
    );
  }

  if (step === 3) {
    return (
      <Frame step={3} onBack={back}>
        <h1 className={s.title}>What usually happens between &ldquo;I&apos;m going to do this&rdquo; and… not doing it?</h1>
        <p className={s.lead}>Be honest. Nobody else sees this. It helps us remind you at the right moments.</p>
        <div className={s.choices}>
          {BLOCKERS.map((b) => (
            <button key={b.id} type="button" aria-pressed={blockers.includes(b.id)} className={`${s.choice} ${blockers.includes(b.id) ? s.on : ''}`} onClick={() => setBlockers(toggle(blockers, b.id))}>
              {b.label}
            </button>
          ))}
        </div>
        <div className={s.spacer} />
        {errorLine}
        <Button block disabled={busy} onClick={() => void run(() => saveOnboarding(space.id, 4, undefined, blockers), 4)}>
          Continue
        </Button>
      </Frame>
    );
  }

  if (step === 4) {
    const chosen = plan ?? suggestPlan(focus);
    // Actions start tomorrow (DEC-29): the goal belongs to tomorrow's month.
    // Audit (6 Dec): tomorrow in the member's own time zone, not UTC.
    const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: profile.data?.time_zone ?? 'Africa/Lagos' }).format(new Date(Date.now() + 86_400_000));
    const month = `${tomorrow.slice(0, 7)}-01`;
    return (
      <Frame step={4} onBack={back}>
        <h1 className={s.title}>Start with a plan you can actually keep.</h1>
        <p className={s.lead}>Most people start with 3 to 5. Small and daily beats big and weekly. You can add more after day 10.</p>
        {/* D-14 (Dec-36): the five prayers are built in, so they're not in the starter plan. */}
        <p className={s.note}>Fajr, Dhuhr, Asr, Maghrib and Isha are already on your Today. These are on top.</p>
        <div className={s.plan}>
          {STARTER_PLAN.map((a) => {
            const on = chosen.includes(a.key);
            return (
              <button key={a.key} type="button" aria-pressed={on} className={s.planRow} onClick={() => setPlan(toggle(chosen, a.key))}>
                <span className={s.planText}>
                  <span className={s.planTitle}>{a.label}</span>
                  <span className={s.planMeta}>
                    <span className={s.pillar} style={{ '--pillar': `var(--${a.pillar})` } as CSSProperties}>
                      {a.pillar.toUpperCase()}
                    </span>{' '}
                    · {a.when}
                  </span>
                </span>
                <span className={`${s.box} ${on ? s.boxOn : ''}`} aria-hidden="true">
                  {on && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className={s.planFoot}>
          <span>{chosen.length === 0 ? 'Choose at least one.' : `${chosen.length} chosen.${chosen.length >= 3 && chosen.length <= 5 ? ' Nice.' : ''}`}</span>
          <Link className={s.link} to="/goals/new">
            Write my own
          </Link>
        </div>
        <div className={s.spacer} />
        {errorLine}
        <Button
          block
          disabled={busy || chosen.length === 0}
          onClick={() =>
            void run(async () => {
              // Audit (6 Dec): going back and pressing this again must not save the starter goals twice.
              const have = new Set(await myGoalTitles(space.id, userId ?? '', month));
              for (const key of chosen) {
                const a = STARTER_PLAN.find((p) => p.key === key);
                if (a && !have.has(a.goal.title.trim())) await saveGoal(space.id, { ...a.goal, month });
              }
              await saveOnboarding(space.id, 5);
              await queryClient.invalidateQueries({ queryKey: ['goals'] });
              await queryClient.invalidateQueries({ queryKey: ['my-day'] });
              // QA-1a: Tomorrow's plan too (it keeps for 5 minutes), so Today shows the new actions at once.
              await queryClient.invalidateQueries({ queryKey: ['my-tomorrow'] });
              await queryClient.invalidateQueries({ queryKey: ['tomorrow-actions'] });
            }, 5)
          }
        >
          Looks good
        </Button>
      </Frame>
    );
  }

  if (step === 5) {
    const rules = [
      ["80% by 11pm? You're good.", "100% is a perfect day. Every task counts on the day it's due."],
      ["Less than 80%? That's a missed day.", 'A 5-minute voice note by 9am, and ₦5,000 to a charity you choose, with proof within 72 hours.'],
      ['Your family sees your day.', 'Your family of ten can see your goals and daily tasks. Your buddy checks on you daily; if they miss, you send a 2-minute note.'],
      ['Life happens.', 'One leave day a month, booked ahead. Your buddy can stand in for a pardon.'],
    ];
    return (
      <Frame step={5} onBack={back}>
        <h1 className={s.title}>WMT works because we don&apos;t just say &ldquo;I&apos;ll try.&rdquo;</h1>
        <p className={s.lead}>We agree on what counts as showing up. Here it is, straight.</p>
        <div className={s.rules}>
          {rules.map(([title, text]) => (
            <div key={title} className={s.rule}>
              <div className={s.ruleTitle}>{title}</div>
              <div className={s.ruleText}>{text}</div>
            </div>
          ))}
        </div>
        <label className={s.check}>
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          I&apos;ve read the commitment and accept the WMT rules.
        </label>
        <div className={s.spacer} />
        <Link className={s.link} to="/terms">
          Read the full rulebook
        </Link>
        {errorLine}
        <Button
          block
          disabled={busy || !accepted}
          onClick={() =>
            void run(async () => {
              await acceptCovenant(space.id);
              await saveOnboarding(space.id, 6);
            }, 6)
          }
        >
          I commit, bi&apos;idhnillah
        </Button>
      </Frame>
    );
  }

  // MAN-01: the manifesto comes last, after the consent and the family.
  if (reading) {
    if (onboarding.isPending || consent.isPending || profile.isPending) return <Frame step={6}>{null}</Frame>;
    if (onboarding.data?.completed_at && !finished) return <Navigate to="/you/manifesto" replace />;
    const at = onboarding.data?.step ?? 1;
    if (at < 6) return <Navigate to={`/welcome/${at}`} replace />;
    if (!consented && !hasFamilyConsent(consent.data, profile.data?.family_visibility_at)) return <Navigate to="/welcome/6" replace />;
    return (
      <Frame step={6} onBack={() => go(6)}>
        <ManifestoText level={1} heroRef={skyEnd}>
          <div className={s.read}>
            {errorLine}
            <Button
              block
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const doneAt = await completeOnboarding(space.id);
                  setFinished(true);
                  // Mark it done here first, so the gate doesn't send the member back before the refetch.
                  queryClient.setQueryData(onboardingKey(space.id, userId as string), (o: Onboarding | null | undefined) => ({
                    step: 6, focus: o?.focus ?? [], blockers: o?.blockers ?? [], completed_at: doneAt ?? new Date().toISOString(),
                  }));
                  // QA-1a (#27, 19 Dec): Today showed only the 5 salah until a reload. Its day, Tomorrow's plan and the
                  // goals are read afresh once the welcome steps finish.
                  for (const queryKey of [['my-day'], ['my-tomorrow'], ['tomorrow-actions'], ['goals']]) {
                    void queryClient.invalidateQueries({ queryKey });
                  }
                  navigate(family.data ? '/community/family' : '/today', { replace: true });
                })
              }
            >
              I&apos;ve read it, Bismillah
            </Button>
          </div>
        </ManifestoText>
      </Frame>
    );
  }

  // Step 6: first the separate consent (DEC-15), then the family.
  if (!consented) {
    return (
      <Frame step={6} onBack={back}>
        <h1 className={s.title}>Your family will see your day.</h1>
        <p className={s.lead}>
          Your family always sees your daily %. Sharing lets them see your actions too: your goals, your daily actions and whether
          each day was on track. That&apos;s how they notice when you go quiet. Nobody outside your family sees them.
        </p>
        <p className={s.note}>You can ask an admin about it any time.</p>
        <div className={s.spacer} />
        {errorLine}
        <Button
          block
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await giveFamilyConsent(space.id);
              setConsented(true);
              if (userId) void queryClient.invalidateQueries({ queryKey: familyConsentKey(space.id, userId) });
            })
          }
        >
          I agree
        </Button>
      </Frame>
    );
  }

  const members = family.data?.members ?? [];
  const buddy = family.data && userId ? buddyOf(family.data, userId) : undefined;
  return (
    <Frame step={6} onBack={back}>
      <h1 className={s.title}>One final connection.</h1>
      <p className={s.lead}>Meet the ten people who&apos;ll notice when you go quiet.</p>
      {family.data ? (
        <section className={s.family} aria-label={familyTitle(family.data.name)}>
          <div className={s.familyLabel}>YOUR FAMILY</div>
          <div className={s.familyName}>{family.data.name}</div>
          <div className={s.grid}>
            {members.map((m) => (
              <div key={m.userId} className={s.person}>
                <span className={`${s.ring} ${m.userId === userId ? s.me : ''}`} aria-hidden="true">
                  <span className={s.face}>{initials(m.firstName)}</span>
                </span>
                {m.userId === userId ? 'You' : (m.firstName ?? '—')}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {buddy && (
        <p className={s.lead} style={{ color: 'var(--ink)' }}>
          <b>{buddy.firstName ?? 'Your buddy'}</b> is your buddy. You&apos;ll check on each other every day.
        </p>
      )}
      {/* QA-1f: what happens next, and the short video on Today. */}
      <section className={s.next} aria-labelledby="welcome-next">
        <h2 id="welcome-next" className={s.familyLabel}>WHAT HAPPENS NEXT</h2>
        <ul className={s.nextList}>
          {!family.data && <li><b>Within 24 hours:</b> we match you with a Buddy Family.</li>}
          <li><b>Tomorrow at Fajr:</b> your first day starts. Nothing is counted against you today.</li>
        </ul>
        <WatchHow id="02-today" label={`Watch: your day on Today (${lengthLabel(howTo('02-today')?.seconds ?? 0)})`} />
      </section>
      <div className={s.spacer} />
      {errorLine}
      <Button block onClick={() => navigate('/welcome/manifesto')}>
        Continue
      </Button>
    </Frame>
  );
}
