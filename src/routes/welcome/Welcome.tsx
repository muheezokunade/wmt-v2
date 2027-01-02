import { dayKey } from '../../lib/dayKey';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { laterFirstDay, practiseLine } from '../../lib/firstDay';
import { useFirstCountedDay } from '../../lib/firstDayQuery';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { WatchHow } from '../../components/HowTo';
import { howTo, lengthLabel } from '../../lib/howto';
import { Button, LoadError, TextButton, skyEnd } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { buddyOf, familyName, familyTitle, initials, useMyFamily } from '../../lib/families';
import { useMyBuddy } from '../../lib/myBuddy';
import { myGoalTitles, newGoalMonth, saveGoal, startingGoalMonths } from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import {
  acceptCovenant, completeOnboarding, finishedJustNow, finishLater, freeName, markFinishedHere, type FreeName, giveFamilyConsent, onboardingKey,
  familyConsentKey, hasFamilyConsent, useFamilyConsent,
  clockLabel, onboardingMessage, rulesMessage, saveAboutMe, useSpaceRules, saveOnboarding, useOnboarding, useRulesAccepted, welcomePath, type Onboarding,
} from '../../lib/onboarding';
import { useMySpaces } from '../../lib/spaces';
import { BLOCKERS, FOCUS, STARTER_PLAN, suggestPlan } from '../../lib/starterPlan';
import { isNameTaken, NAME_TAKEN, profileKey, setMyTimeZone, timeZones, useProfile, zoneCity } from '../../lib/you';
import { deviceTimeZone } from '../../lib/deviceZone';
import { dropWelcomeStep, keepWelcome, keptWelcome, type WelcomeDraft } from '../../lib/welcomeDraft';
import { WHATSAPP } from '../../lib/support';
import { naira } from '../../lib/missed';
import { ManifestoText } from '../manifesto/ManifestoText';
import { lastStepUrl } from '../../lib/whatsappLastStep';
import { buttonClass } from '../../components/ui/buttonClass';
import { warmToday } from './warmToday';
import s from './Welcome.module.css';
import { PRAYERS_COMPULSORY, prayersApartOn } from '../../lib/prayersApart';

/**
 * The first 10 days (D-11; 07 C20; canvas First 10 days 1 to 6): six short steps after joining.
 * 1 name, Brother/Sister and 18+; 2 what you want to make progress on; 3 what gets in the way;
 * 4 a starter plan (actions start tomorrow); 5 the covenant; 6 consent for the family to see
 * your day (DEC-15), then the family reveal, then the manifesto (MAN-01, /welcome/manifesto): "I've read
 * it, Bismillah" finishes joining. "Save and finish later" saves the step if it's complete, keeps it on this phone if it
 * isn't (WELCOME-KEEPS), and opens the app; Today keeps a checklist card until it's done. Finishing is the saved choice, so a member who has finished never sees it again.
 */

const STEPS = 6;

/**
 * Who had ticked "I accept the WMT rules" when they opened the full rulebook, so the tick is there when they come back.
 * Only while the app stays open: after a reload, or for someone else, the box starts empty.
 */
let readingRulesFor: string | null = null;

function Frame({ step, children, onBack, onLater, finished = false }: { step: number; children: ReactNode; onBack?: () => void; /** Saves the step, when it's complete. */ onLater?: () => void;
  /** WHATSAPP-LAST-STEP: joining is done, so there's nothing to save for later. */ finished?: boolean }) {
  // NEWCOMERS: put off at the plan, nothing starts; said beside the button (Reviewer, #830 25 Dec).
  const laterNote = step === 4 && !finished ? 'Nothing starts until you finish.' : null;
  const auth = useAuth();
  const onboarding = useOnboarding(useSpace().id, auth.user?.id ?? null);
  const path = welcomePath(onboarding.data);
  const at = Math.max(0, path.indexOf(step)) + 1;
  const total = path.length;
  const space = useSpace();
  const groups = useMySpaces(auth.user?.id ?? null).data ?? [];
  const navigate = useNavigate();
  return (
    <div className={s.page}>
      <header className={laterNote ? `${s.head} ${s.withNote}` : s.head}>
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
        {finished ? <span className={s.later} aria-hidden="true" /> : <button
          type="button"
          className={s.later}
          onClick={() => {
            onLater?.();
            finishLater(space.id);
            navigate('/today', { replace: true });
          }}
        >
          Save and finish later
        </button>}
        {laterNote && <p className={s.laterNote}>{laterNote}</p>}
      </header>
      <main className={s.main}>
        {/* SPACES-EXIT: they tapped a group's name and expected its Today, so say which group this is for. */}
        {groups.length > 1 && <p className={s.forGroup}>Setting up {space.name}</p>}
        {children}
      </main>
    </div>
  );
}

/**
 * The step's main button, with what's still missing said above it (N-16): the button is off until then. The line keeps
 * its height when there's nothing to say, so the button never moves under a thumb.
 */
/** How long a save may take before the button says it's still going. */
const STILL_MS = 3000;

/** Each step's has a `key` of its own, so a quick second tap on it can't answer the next step (lib/secondTap.ts). */
function Go({ missing, error, busy, onClick, children }: { missing?: string | false; error?: ReactNode; busy?: boolean; onClick: () => void; children: ReactNode }) {
  const id = useId();
  // #27, 23 Dec: on a slow line a grey button alone looks like a tap that went nowhere. Only after her own tap: a button
  // can also be off while the page is still being read.
  const [tapped, setTapped] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy || !tapped) return undefined;
    const timer = window.setTimeout(() => setSlow(true), STILL_MS);
    return () => { window.clearTimeout(timer); setSlow(false); setTapped(false); };
  }, [busy, tapped]);
  return (
    <div className={s.go}>
      {error}
      <p id={id} className={s.missing} role="status">{missing || (slow && 'Still saving…') || null}</p>
      <Button block className={missing ? s.off : ''} disabled={busy || Boolean(missing)} aria-describedby={missing ? id : undefined} onClick={() => { setTapped(true); onClick(); }}>
        {children}
      </Button>
    </div>
  );
}

const Tick = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/** The three things the consent step says, each with its own small drawing (M-25). */
const SHARE_ICONS = {
  sees: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  why: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z',
  nobody: 'M6 11h12v9H6v-9Zm2.5 0V8a3.5 3.5 0 0 1 7 0v3',
} as const;
function ShareRow({ icon, title, children }: { icon: keyof typeof SHARE_ICONS; title: string; children: ReactNode }) {
  return (
    <li className={s.shareRow}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={SHARE_ICONS[icon]} />
      </svg>
      <span><b>{title}</b> {children}</span>
    </li>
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
  // SOLO: "my buddy" from the one source, and whether she's solo (a buddy, no family): the words below are true for her.
  const mine = useMyBuddy(space.id, userId);
  const solo = Boolean(mine.data?.solo);
  const consent = useFamilyConsent(space.id, userId);
  const rules = useSpaceRules(space.id);
  // RULES-FIRST: Day 1 is the day after they accept the rules. Someone who finishes the welcome later has already started.
  const acceptedAt = useRulesAccepted(space.id, userId, step === STEPS);

  // WELCOME-KEEPS: what they chose here before and didn't save. Only what they touch is kept, never what the page filled in.
  const [kept] = useState(() => keptWelcome(userId, space.id));
  const keep = (part: WelcomeDraft) => keepWelcome(userId, space.id, part);
  const [name, setName] = useState(kept.name ?? '');
  const [gender, setGender] = useState<'brother' | 'sister' | null>(kept.gender ?? null);
  const [adult, setAdult] = useState(kept.adult ?? false);
  const [zone, setZone] = useState(kept.zone ?? '');
  const [focus, setFocus] = useState<string[]>(kept.focus ?? []);
  const [blockers, setBlockers] = useState<string[]>(kept.blockers ?? []);
  const [plan, setPlan] = useState<string[] | null>(kept.plan ?? null);
  const [accepted, setAccepted] = useState(readingRulesFor === userId && userId !== null);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  // MAN-01: set when "I've read it, Bismillah" finishes joining here, so it goes on to the family, not to the read-again page.
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // UNIQUE-NAMES: said under the name box, not by the button, and gone once she changes the name.
  const [nameTaken, setNameTaken] = useState(false);
  // FREE-NAME: one like it that nobody has, a tap away.
  const [free, setFree] = useState<string | null>(null);
  // What was typed, and every free name offered for it. If somebody takes one first, the next offer is made from what was
  // typed: "Amina 3", not "Amina 2 2". SATURDAY (rehearsal, #830 25 Dec): two people offered
  // "Amina 3" at once: the second is refused, and if she taps Continue with "Amina 3" still in the box before the next
  // offer is on screen, it must be made from "Amina" ("Amina 4"), not from "Amina 3" ("Amina 3 2").
  const offered = useRef(new Map<string, string>());
  const remember = (found: FreeName | null) => {
    if (found?.free && found.free !== found.name) offered.current.set(found.free, offered.current.get(found.name) ?? found.name);
  };
  const nameBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (profile.data) {
      setName((n) => n || profile.data?.first_name || '');
      setGender((g) => g ?? profile.data?.gender ?? null);
    }
  }, [profile.data]);
  // Joining leaves out a name somebody has. It's what she typed on the Join page, so it's in the box, with one that's free.
  const nameless = step === 1 && Boolean(profile.data) && !profile.data?.first_name;
  useEffect(() => {
    if (!nameless) return undefined;
    let here = true;
    void freeName().then((found) => {
      if (!here || !found || nameBox.current?.value) return;
      setName(found.name);
      remember(found);
      if (found.free !== found.name) { setNameTaken(true); setFree(found.free); }
    });
    return () => { here = false; };
  }, [nameless]);
  useEffect(() => {
    // A-02: the consent belongs to this Space's membership. Once given it stays given here.
    if (consent.data && profile.data) setConsented((c) => c || hasFamilyConsent(consent.data, profile.data?.family_visibility_at));
  }, [consent.data, profile.data]);
  useEffect(() => {
    if (onboarding.data) {
      // Unticking everything is a choice too: it's in what's kept here, so the saved ones don't come back over it.
      const mine = keptWelcome(userId, space.id);
      setFocus((f) => (f.length || mine.focus ? f : onboarding.data?.focus ?? []));
      setBlockers((b) => (b.length || mine.blockers ? b : onboarding.data?.blockers ?? []));
    }
  }, [onboarding.data, userId, space.id]);

  // Step 4 needs the goals she already has (going back and on again saves none twice). Asked for while she chooses, so the
  // tap doesn't wait for it. Saving a goal, here or in "Write my own", marks every ['goals'] read as old.
  const goalMonth = newGoalMonth(profile.data?.time_zone);
  const goalMonths = startingGoalMonths(profile.data?.time_zone).join();
  const haveGoals = useMemo(() => ({
    queryKey: ['goals', 'titles', space.id, userId ?? 'none', goalMonths],
    queryFn: () => myGoalTitles(space.id, userId ?? '', goalMonths.split(',')),
    staleTime: 5 * 60_000,
  }), [space.id, userId, goalMonths]);
  const goalsRead = useQuery({ ...haveGoals, enabled: step === 4 && Boolean(userId) && Boolean(profile.data), retry: false });
  const ownGoals = goalsRead.data;

  // Step 1's box can be under the button on a small phone. When it's all that's missing, bring it into view, but never
  // while they type their name: that moves the page under them.
  const adultBox = useRef<HTMLInputElement>(null);
  const [naming, setNaming] = useState(false);
  const needsBox = step === 1 && Boolean(profile.data) && !profile.data?.adult_confirmed_at && !adult && Boolean(name.trim()) && Boolean(gender) && !nameTaken && !naming;
  useEffect(() => {
    if (!needsBox) return undefined;
    // A moment later, so a tap that left the name box lands where it was aimed.
    const timer = window.setTimeout(() => {
      if (document.activeElement?.tagName !== 'SELECT') adultBox.current?.closest('label')?.scrollIntoView?.({ block: 'nearest' }); // the box and what it says
    }, 300);
    return () => window.clearTimeout(timer);
  }, [needsBox]);

  // Today is next: its code and its day come while she reads the manifesto.
  useEffect(() => {
    if (!reading || !userId) return undefined;
    let here = true;
    void import('../tabs/Today').catch(() => undefined);
    warmToday(queryClient, space.id, userId, () => here).catch(() => undefined);
    return () => { here = false; };
  }, [reading, userId, space.id, queryClient]);

  const go = (n: number) => navigate(`/welcome/${n}`);
  const path = welcomePath(onboarding.data);
  const fromOldApp = Boolean(onboarding.data?.from_old_app);
  const dayIn = (at: Date) => dayKey(at, profile.data?.time_zone ?? 'Africa/Lagos');
  const dayOneTomorrow = !fromOldApp && Boolean(acceptedAt.data) && dayIn(new Date(acceptedAt.data!)) === dayIn(new Date());
  // PRAYERS-APART: their first counted day is tomorrow, by their own date. private.covenant_version goes by the same rule
  // (the member's date + 1, 997550), so the words shown and the rules version recorded always agree: change both together.
  const firstDay = new Date(Date.parse(`${dayIn(new Date())}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const apartFromFirstDay = prayersApartOn(firstDay);
  // NEWCOMERS: a first counted day more than a day away (the season's first day): they practise until then.
  const firstCounted = useFirstCountedDay(space.id, userId);
  const practise = fromOldApp ? null : laterFirstDay(firstCounted.data, dayIn(new Date()));
  const prev = path[path.indexOf(step) - 1];
  const back = prev ? () => go(prev) : undefined;
  const after1 = path[1] ?? 2;

  /** The step is on the server: say so here, and let go of this phone's copy of it. */
  async function saved(next: number) {
    dropWelcomeStep(userId, space.id, step);
    const key = onboardingKey(space.id, userId as string);
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData(key, (o: Onboarding | null | undefined) => ({
      completed_at: null, ...o, step: Math.max(o?.step ?? 1, next), focus, blockers,
    }));
  }

  /**
   * "Save and finish later" on a complete step. Today opens at once, and this carries on behind it. If it doesn't get
   * through, what they chose is still on this phone, on the same step, and its own button saves it.
   */
  async function saveBehind(action: () => Promise<void>, next: number) {
    try {
      await action();
      await saved(next);
      void queryClient.invalidateQueries({ queryKey: onboardingKey(space.id, userId as string) });
      void queryClient.invalidateQueries({ queryKey: profileKey(userId as string) });
    } catch {
      // Kept on this phone.
    }
  }

  async function run(action: () => Promise<void>, next?: number, named = name) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (userId) {
        const key = onboardingKey(space.id, userId);
        // FIRST-MINUTES (#27, 23 Dec): what was just saved is known here, so go on now and read it back behind her. Waiting
        // for both reads, one after the other, was most of the 3 s each step took on a 3G line.
        if (next) await saved(next);
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      }
      if (next) go(next);
    } catch (err) {
      if (isNameTaken(err)) {
        // Said together, so the page moves once. The box is far above the button she pressed, so bring it into view.
        const found = await freeName(offered.current.get(named) ?? named);
        remember(found);
        setNameTaken(true);
        setFree(found && found.free !== found.name ? found.free : null);
        nameBox.current?.scrollIntoView?.({ block: 'center' });
      }
      else setError(onboardingMessage(err));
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
  // WHATSAPP-LAST-STEP (Muheez, #830 26 Dec): after the manifesto, newcomers message WMT on WhatsApp to be added to the
  // community, as the old app's last step did. It never locks anyone out: "Later" and "I've done this" both go on into the app,
  // and the page opens the same after a reload. Someone who came from the old app, or hasn't finished, never sees it.
  if (params.step === 'whatsapp') {
    if (onboarding.isPending || profile.isPending) return <Frame step={STEPS} finished>{null}</Frame>;
    const into = family.data ? '/community/family' : '/today';
    if (fromOldApp) return <Navigate to={into} replace />;
    if (!onboarding.data?.completed_at) return <Navigate to={`/welcome/${onboarding.data?.step ?? 1}`} replace />;
    const chosen = profile.data?.first_name ?? '';
    return (
      <Frame step={STEPS} finished>
        <h1 className={s.title}>One last thing.</h1>
        <p className={s.lead}>Message us on WhatsApp so you can be added to the WMT community, where reminders and news go out. Moon, our AI assistant, answers first.</p>
        <div className={s.spacer} />
        <div className={s.lastStep}>
          <a className={buttonClass('primary', true)} href={lastStepUrl(chosen)} target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a>
          <p className={s.lastStepNote}>The message is written for you. Just press send.</p>
          <div className={s.lastStepLater}>
            <TextButton onClick={() => navigate(into, { replace: true })}>I&apos;ve done this</TextButton>
            <TextButton onClick={() => navigate(into, { replace: true })}>Later</TextButton>
          </div>
        </div>
      </Frame>
    );
  }
  if (fromOldApp && step > 1 && step < 5) return <Navigate to="/welcome/5" replace />;

  if (step === 1) {
    const me = profile.data;
    const genderLocked = Boolean(me?.gender);
    const adultDone = Boolean(me?.adult_confirmed_at);
    // Her day closes on this clock, and everyone starts on the Space's zone (Lagos), so ask here. This phone's own zone
    // is offered until she has chosen one; what she saves starts tomorrow, like her first day (DEC-19).
    const zoneSaved = me?.time_zone_next ?? me?.time_zone ?? 'Africa/Lagos';
    const zoneShown = zone || (me?.time_zone_changed_at ? zoneSaved : (deviceTimeZone() ?? zoneSaved));
    const zones = timeZones();
    const missing = name.trim().length < 1 ? 'Add your name to continue.' : !gender ? 'Choose Brother or Sister to continue.' : !adultDone && !adult && 'Tick the box to continue.';
    const saveThis = async (called: string) => {
      await saveAboutMe(userId as string, called, genderLocked ? null : gender, !adultDone && adult);
      if (zoneShown !== zoneSaved) {
        try {
          await setMyTimeZone(zoneShown);
        } catch (err) {
          // Changed less than 30 days ago: it stays as it was, and she can go on.
          setZone(zoneSaved);
          if (String((err as Error)?.message).includes('too_soon')) keep({ zone: undefined });
          throw err;
        }
        await queryClient.invalidateQueries({ queryKey: ['my-day'] });
      }
      await saveOnboarding(space.id, after1);
    };
    const save = (called: string) => run(() => saveThis(called), after1, called);
    const later = () => { if (me && !missing) void saveBehind(() => saveThis(name), after1); };
    // The name was all that stopped her: the tap saves and goes on. Otherwise it fills the box.
    const takeFree = (called: string) => {
      setName(called);
      keep({ name: called });
      setNameTaken(false);
      setFree(null);
      if (missing) nameBox.current?.focus();
      else void save(called);
    };
    return (
      <Frame step={1} onLater={later}>
        {fromOldApp ? (
          <>
            <h1 className={s.title}>Welcome back to WMT.</h1>
            <p className={s.lead}>Your goals, days, coins and belt are here. Check a few things first.</p>
          </>
        ) : (
          <>
            <h1 className={s.title}>Before we start disturbing your life, let’s get to know you a little.</h1>
            <p className={s.lead}>First, your name.</p>
          </>
        )}
        <label className={s.label} htmlFor="onb-name">
          What should we call you?
        </label>
        <input id="onb-name" ref={nameBox} className={s.input} maxLength={40} autoComplete="given-name" value={name} onChange={(e) => { setName(e.target.value); keep({ name: e.target.value }); setNameTaken(false); setFree(null); }}
          onFocus={() => setNaming(true)} onBlur={() => setNaming(false)} aria-invalid={nameTaken ? true : undefined} aria-describedby={nameTaken ? 'onb-name-taken' : undefined} />
        {nameTaken && (
          <p id="onb-name-taken" className={s.error} role="alert">
            {NAME_TAKEN}
          </p>
        )}
        {nameTaken && free && (
          <button type="button" className={s.freeName} disabled={busy} onClick={() => takeFree(free)}>
            Use “{free}”
          </button>
        )}
        {genderLocked ? (
          <p className={s.joining}>
            {fromOldApp ? 'We have you as a ' : 'You’re joining as a '}<b>{me?.gender === 'brother' ? 'Brother' : 'Sister'}</b>.
            {!fromOldApp && ` Your buddy will be a ${me?.gender} too.`} Not right? Tell an admin.
          </p>
        ) : (
          <>
            <span className={s.label}>Are you a brother or a sister?</span>
            <div className={s.pills} role="radiogroup" aria-label="Brother or sister">
              {(['brother', 'sister'] as const).map((g) => (
                <button key={g} type="button" role="radio" aria-checked={gender === g} className={`${s.pill} ${gender === g ? s.pillOn : ''}`} onClick={() => { setGender(g); keep({ gender: g }); }}>
                  {g === 'brother' ? 'Brother' : 'Sister'}
                </button>
              ))}
            </div>
            <p className={s.note}>{gender ? `Your buddy will be a ${gender} too.` : 'Your buddy will be the same as you.'}</p>
          </>
        )}
        <label className={s.label} htmlFor="onb-zone">
          Your time zone
        </label>
        <select id="onb-zone" className={s.zone} value={zoneShown} aria-describedby="onb-zone-help" onChange={(e) => { setZone(e.target.value); keep({ zone: e.target.value }); }}>
          {(zones.includes(zoneShown) ? zones : [zoneShown, ...zones]).map((z) => (
            <option key={z} value={z}>
              {zoneCity(z)}
            </option>
          ))}
        </select>
        <p id="onb-zone-help" className={s.note}>
          Your day closes at {rules.data ? clockLabel(rules.data.lockTime) : 'the same hour each night'} on this clock. You can change it once in 30 days.
        </p>
        {!adultDone && (
          <label className={s.check}>
            <input ref={adultBox} type="checkbox" checked={adult} onChange={(e) => { setAdult(e.target.checked); keep({ adult: e.target.checked }); }} />
            <span>
              I’m 18 or over.
              <span className={s.checkHelp}>WMT is for members aged 18 and over.</span>
            </span>
          </label>
        )}
        <div className={s.spacer} />
        <Go key="1"
          error={errorLine}
          busy={busy || !me}
          missing={missing}
          onClick={() => void save(name)}
        >
          Continue
        </Go>
      </Frame>
    );
  }

  if (step === 2) {
    const save = () => saveOnboarding(space.id, 3, focus);
    return (
      <Frame step={2} onBack={back} onLater={() => { if (focus.length) void saveBehind(save, 3); }}>
        <h1 className={s.title}>What would you really like to make progress on right now?</h1>
        <p className={s.lead}>Tap everything that’s true. This is the big picture; we’ll make it small and daily next.</p>
        <div className={s.chips}>
          {FOCUS.map((f) => (
            <button key={f.id} type="button" aria-pressed={focus.includes(f.id)} className={`${s.pill} ${focus.includes(f.id) ? s.pillOn : ''}`} onClick={() => { const now = toggle(focus, f.id); setFocus(now); keep({ focus: now }); }}>
              {f.label}
            </button>
          ))}
        </div>
        <div className={s.spacer} />
        <Go key="2" error={errorLine} busy={busy} missing={focus.length === 0 && 'Pick at least one to continue.'} onClick={() => void run(save, 3)}>
          That’s me
        </Go>
      </Frame>
    );
  }

  if (step === 3) {
    const save = () => saveOnboarding(space.id, 4, undefined, blockers);
    return (
      // With nothing chosen they haven't said "None of these" yet, so the step is still to do.
      <Frame step={3} onBack={back} onLater={() => { if (blockers.length) void saveBehind(save, 4); }}>
        <h1 className={s.title}>What usually happens between “I’m going to do this” and… not doing it?</h1>
        <p className={s.lead}>Pick any that fit, and be honest. Only you and your group’s admins can see this.</p>
        <div className={s.choices}>
          {BLOCKERS.map((b) => (
            <button key={b.id} type="button" aria-pressed={blockers.includes(b.id)} className={`${s.choice} ${blockers.includes(b.id) ? s.on : ''}`} onClick={() => { const now = toggle(blockers, b.id); setBlockers(now); keep({ blockers: now }); }}>
              <span className={s.planText}>{b.label}</span>
              <span className={`${s.box} ${blockers.includes(b.id) ? s.boxOn : ''}`} aria-hidden="true">{blockers.includes(b.id) && <Tick />}</span>
            </button>
          ))}
        </div>
        <div className={s.spacer} />
        <Go key="3" error={errorLine} busy={busy} onClick={() => void run(save, 4)}>
          {blockers.length ? 'Continue' : 'None of these'}
        </Go>
      </Frame>
    );
  }

  if (step === 4) {
    // WELCOME-CHOICE: once they've been past here, or have saved one of these, what's ticked is what they chose: here, or in
    // the goals they saved, on any phone. Never our suggestion, which "Looks good" would then save.
    const mine = STARTER_PLAN.filter((a) => ownGoals?.includes(a.goal.title.trim())).map((a) => a.key);
    const past = (onboarding.data?.step ?? 1) > 4;
    if (!plan && (onboarding.isPending || (past && !ownGoals))) {
      const reads = [onboarding, profile, goalsRead];
      return <Frame step={4} onBack={back}>{reads.some(notLoaded) ? <LoadError what="your goals" reads={reads} /> : null}</Frame>;
    }
    const chosen = plan ?? (past || mine.length ? mine : suggestPlan(focus));
    // Goals they already have that aren't ticked above: their own, so they can go on with only those.
    const ticked = STARTER_PLAN.filter((a) => chosen.includes(a.key)).map((a) => a.goal.title.trim());
    const own = (ownGoals ?? []).filter((title) => !ticked.includes(title)).length;
    const all = chosen.length + own;
    // "Save and finish later" makes no goals: the ticks are only a suggestion until they tap "Looks good". They're kept.
    return (
      <Frame step={4} onBack={back}>
        <h1 className={s.title}>Start with a plan you can actually keep.</h1>
        <p className={s.lead}>Most people start with 3 to 5. Small and daily beats big and weekly. You can add more any day.</p>
        {/* D-14 (Dec-36): the five prayers are built in, so they're not in the starter plan. */}
        {/* PRAYERS-APART: their first counted day is tomorrow, so the new words come the day before the start date. */}
        <p className={s.note}>{apartFromFirstDay
          ? rules.data?.prayersMust ?? PRAYERS_COMPULSORY ? 'Your five prayers come first, and all five must be ticked. These are extra: 80% of them counts the day.'
            : 'Your five prayers come first: tick each one after you pray it. These are extra: 80% of them counts the day.'
          : 'Your five prayers count from your first day too. These are extra.'}</p>
        <div className={s.plan}>
          {STARTER_PLAN.map((a) => {
            const on = chosen.includes(a.key);
            return (
              <button key={a.key} type="button" aria-pressed={on} className={s.planRow} onClick={() => { const now = toggle(chosen, a.key); setPlan(now); keep({ plan: now }); }}>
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
                  {on && <Tick />}
                </span>
              </button>
            );
          })}
        </div>
        <div className={s.planFoot}>
          <span>{own === 0 ? `${chosen.length} chosen.` : chosen.length ? `${chosen.length} chosen, and ${own} of your own.` : `${own} of your own.`}{all >= 3 && all <= 5 ? ' Nice.' : ''}</span>
          <Link className={s.link} to="/goals/new?from=welcome">
            Write my own
          </Link>
        </div>
        <div className={s.spacer} />
        <Go key="4"
          error={errorLine}
          busy={busy}
          missing={all === 0 && 'Choose at least one to continue.'}
          onClick={() => {
            // Tapped, so it's their choice now, ticked by them or not: if only some of it saves, the rest stays ticked.
            setPlan(chosen);
            keep({ plan: chosen });
            void run(async () => {
              // Audit (6 Dec): going back and pressing this again must not save the starter goals twice.
              const have = new Set(await queryClient.fetchQuery(haveGoals));
              try {
                for (const key of chosen) {
                  const a = STARTER_PLAN.find((p) => p.key === key);
                  if (!a || have.has(a.goal.title.trim())) continue;
                  await saveGoal(space.id, { ...a.goal, month: goalMonth });
                  // Known here at once, for whoever comes straight back.
                  queryClient.setQueryData(haveGoals.queryKey, (titles: string[] | undefined) => [...(titles ?? []), a.goal.title.trim()]);
                }
              } finally {
                // Pressed again after one failed: ask what was saved. Its answer may have been lost, not the goal.
                await queryClient.invalidateQueries({ queryKey: haveGoals.queryKey, refetchType: 'none' });
              }
              await saveOnboarding(space.id, 5);
              // Marked old, not read again here: the next page to need them asks, and this tap doesn't wait.
              await queryClient.invalidateQueries({ queryKey: ['goals'], refetchType: 'none' });
              await queryClient.invalidateQueries({ queryKey: ['my-day'] });
              // QA-1a: Tomorrow's plan too (it keeps for 5 minutes), so Today shows the new actions at once.
              await queryClient.invalidateQueries({ queryKey: ['my-tomorrow'] });
              await queryClient.invalidateQueries({ queryKey: ['tomorrow-actions'] });
            }, 5);
          }}
        >
          Looks good
        </Go>
      </Frame>
    );
  }

  if (step === 5) {
    // The rules as this group has them today (space_settings), so what she accepts is what's applied.
    const r = rules.data;
    if (!r && rules.isError) {
      return (
        <Frame step={5} onBack={back}>
          <h1 className={s.title}>We couldn’t load the rules.</h1>
          <p className={s.lead}>{rulesMessage(rules.error)}</p>
          <div className={s.spacer} />
          <Go key="5a" busy={rules.isFetching} onClick={() => void rules.refetch()}>
            Try again
          </Go>
        </Frame>
      );
    }
    if (!r) return <Frame step={5} onBack={back}>{null}</Frame>;
    const lock = clockLabel(r.lockTime);
    const owed = [
      // FEE-WORDS (Reviewer, 25 Dec 12:42): what they do, not what they owe, and where the money goes.
      r.reflectionMinutes > 0 && <>record <b>a {r.reflectionMinutes}-minute voice note</b> by {clockLabel(r.notesDue)} the next morning</>,
      r.pledgeKobo > 0 && <>give <b>{naira(r.pledgeKobo)}</b> to a charity you choose, with proof within {r.pledgeHours} hours</>,
    ].filter(Boolean);
    // PRAYERS-APART (SAYS-OTHERWISE 9, Reviewer c692): from the start date, by their first day (tomorrow, their own date), the
    // day also needs all five prayers. Before it, the two lines read as they do now.
    const apart = apartFromFirstDay;
    const list: Array<[string, ReactNode]> = [
      [apart && !r.prayersMust ? `${r.standard}% of your actions by ${lock}? You’re good.` : apart ? `All five prayers and ${r.standard}% of your actions by ${lock}? You’re good.` : `${r.standard}% by ${lock}? You’re good.`,
        <>{apart && !r.prayersMust ? 'Tick your five prayers too, after you pray each one. They aren’t part of the 80%, and leaving one unticked doesn’t make the day missed. 100% of your actions is a perfect day.' : '100% is a perfect day.'}{r.mustFails && ' Miss a MUST action and the day is missed, however much you ticked.'}</>],
      [apart && r.prayersMust ? `A prayer left, or under ${r.standard}%? That’s a missed day.` : `Under ${r.standard}%? That’s a missed day.`,
        owed.length
          ? <>You {owed[0]}{owed[1] && <>, and {owed[1]}</>}.{r.pledgeKobo > 0 && ' It goes to the charity, not to WMT.'} If it’s late, you can’t tick until it’s done, and days you can’t tick are missed too.</>
          : <>It shows on your record, and tomorrow is a new day.</>],
      [solo ? 'Your buddy sees your day.' : 'Your family and your buddy see your day.',
        <>They see your daily %, never your goals or actions. You and your buddy check on each other every day.{r.buddyMinutes > 0 && ` When one of you misses a day, the other sends them a ${r.buddyMinutes}-minute voice note.`}</>],
      ['Life happens.',
        <>{r.leave > 0 && `You get ${r.leave === 1 ? 'one leave day' : `${r.leave} leave days`} a month, booked ahead. `}{r.pardon && 'If you miss a day for a good reason, your buddy can ask for it to be forgiven. '}For a hard stretch, ask an admin for a pause.</>],
    ];
    return (
      <Frame step={5} onBack={back}>
        <h1 className={s.title}>WMT works because we don’t just say “I’ll try.”</h1>
        <p className={s.lead}>We agree on what counts as showing up. Here it is, straight.</p>
        <div className={s.rules}>
          {list.map(([title, text]) => (
            <div key={title} className={s.rule}>
              <div className={s.ruleTitle}>{title}</div>
              <div className={s.ruleText}>{text}</div>
            </div>
          ))}
        </div>
        {!fromOldApp && <p className={s.note}>{practise ? practiseLine(practise) : 'Your first day starts the day after you accept. Until then, nothing counts against you.'}</p>}
        <label className={s.check}>
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>I’ve read the commitment and accept the WMT rules.</span>
        </label>
        {/* Reviewer, 28 Dec 05:40: the rulebook goes by their first day, the day private.covenant_version records. */}
        <Link className={s.rulebook} to={`/terms?day=${firstDay}`} onClick={() => { readingRulesFor = accepted ? userId : null; }}>
          Read the full rulebook
        </Link>
        <div className={s.spacer} />
        <Go key="5"
          error={errorLine}
          busy={busy}
          missing={!accepted && 'Tick the box to continue.'}
          onClick={() =>
            void run(async () => {
              // SHOWN: the version of the words on this screen, from the same `apart` that chose them, not the date again.
              await acceptCovenant(space.id, apart ? '2027-01' : '2026-12');
              readingRulesFor = null;
              await saveOnboarding(space.id, 6);
            }, 6)
          }
        >
          I commit, bi’idhnillah
        </Go>
      </Frame>
    );
  }

  // MAN-01: the manifesto comes last, after the consent and the family.
  if (reading) {
    if (onboarding.isPending || consent.isPending || profile.isPending) return <Frame step={6}>{null}</Frame>;
    if (onboarding.data?.completed_at && !finished) {
      // Opened afresh just after finishing on this page (SATURDAY): she goes on to Today, not to the read-again page.
      return <Navigate to={finishedJustNow(space.id, userId) ? (family.data ? '/community/family' : '/today') : '/you/manifesto'} replace />;
    }
    const at = onboarding.data?.step ?? 1;
    if (at < 6) return <Navigate to={`/welcome/${at}`} replace />;
    if (!consented && !hasFamilyConsent(consent.data, profile.data?.family_visibility_at)) return <Navigate to="/welcome/6" replace />;
    return (
      <Frame step={6} onBack={() => go(6)}>
        <ManifestoText level={1} heroRef={skyEnd}>
          <div className={s.read}>
            {errorLine}
            <p className={s.last}>Last step.{practise ? ` Your first day is ${practise}.` : dayOneTomorrow && ' Your first day starts tomorrow at Fajr.'}</p>
            <Button
              block
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const doneAt = await completeOnboarding(space.id);
                  if (userId) markFinishedHere(space.id, userId);
                  // An early read still on its way would put back the day from before she finished.
                  await queryClient.cancelQueries({ queryKey: ['my-tomorrow'] });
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
                  // WHATSAPP-LAST-STEP: newcomers have one more page, Message us on WhatsApp. Moved members don't.
                  navigate(fromOldApp ? (family.data ? '/community/family' : '/today') : '/welcome/whatsapp', { replace: true });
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
  const members = family.data?.members ?? [];
  const familyCard = family.data ? (
    <section className={s.family} aria-label={familyTitle(family.data.name)}>
      <div className={s.familyLabel}>YOUR FAMILY</div>
      <div className={s.familyName}>{familyName(family.data.name)}</div>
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
  ) : null;
  if (!consented) {
    return (
      <Frame step={6} onBack={back}>
        <h1 className={s.title}>{solo ? 'Your buddy will see your day.' : 'Your family and your buddy will see your day.'}</h1>
        <ul className={s.share}>
          <ShareRow icon="sees" title={solo ? 'Your buddy sees:' : 'Your family and buddy see:'}>your daily %, how many MUST actions you have left, and if you’re paused or go quiet.</ShareRow>
          <ShareRow icon="why" title="Why:">so they notice when you go quiet.</ShareRow>
          <ShareRow icon="nobody" title="They don’t see:">your goals or actions. The owner and admins see your days, and your actions on a day you missed.</ShareRow>
          <ShareRow icon="sees" title="The leaderboard:">once a day has closed, everyone in your group sees your name with your % for it, your streak and your missed days. You can hide your name from members in Settings. The owner and admins still see it.</ShareRow>
        </ul>
        {familyCard}
        <div className={s.spacer} />
        <Go key="6a"
          error={errorLine}
          busy={busy}
          onClick={() =>
            void run(async () => {
              await giveFamilyConsent(space.id);
              setConsented(true);
              if (userId) void queryClient.invalidateQueries({ queryKey: familyConsentKey(space.id, userId) });
            })
          }
        >
          {solo ? 'I agree, my buddy can see my day' : 'I agree, my family and buddy can see my day'}
        </Go>
        {/* The WMT line (lib/support.ts) answers for WMT; it opens beside the app, so she doesn't lose her place. */}
        <TextButton className={s.ask} onClick={() => window.open(WHATSAPP, '_blank', 'noopener')}>
          I have a question
        </TextButton>
      </Frame>
    );
  }

  // Until my_buddy answers (or on a database before it), the family's own pair, as before.
  const buddy = mine.data ? mine.data.buddy ?? undefined : family.data && userId ? buddyOf(family.data, userId) ?? undefined : undefined;
  return (
    <Frame step={6} onBack={back}>
      <h1 className={s.title}>One final connection.</h1>
      {/* Nobody to meet yet: "What happens next" says when. */}
      <p className={s.lead}>{solo ? (buddy ? 'Meet your buddy: the one who’ll notice when you go quiet.' : 'Soon you’ll meet your buddy: the one who’ll notice when you go quiet.')
        : family.data ? 'Meet the people who’ll notice when you go quiet.' : 'Soon you’ll meet the people who’ll notice when you go quiet.'}</p>
      {familyCard}
      {buddy && (
        <p className={s.lead} style={{ color: 'var(--ink)' }}>
          <b>{buddy.firstName ?? 'Your buddy'}</b> is your buddy. You’ll check on each other every day.
        </p>
      )}
      {/* QA-1f: what happens next, and the short video on Today. */}
      <section className={s.next} aria-labelledby="welcome-next">
        <h2 id="welcome-next" className={s.familyLabel}>WHAT HAPPENS NEXT</h2>
        {(!family.data || dayOneTomorrow || practise) && (
          <ul className={s.nextList}>
            {!family.data && <li><b>{practise ? 'Before your first day:' : 'Within 24 hours:'}</b> we match you with a family.</li>}
            {practise ? <li><b>{practise}:</b> your first day. Until then, practise: nothing counts against you.</li>
              : dayOneTomorrow && <li><b>Tomorrow at Fajr:</b> your first day starts. Nothing is counted against you today.</li>}
          </ul>
        )}
        <WatchHow id="07-your-day-on-today" label={`Watch: your day on Today (${lengthLabel(howTo('07-your-day-on-today')?.seconds ?? 0)})`} />
      </section>
      <div className={s.spacer} />
      <Go key="6b" error={errorLine} onClick={() => navigate('/welcome/manifesto')}>
        Continue to the manifesto
      </Go>
    </Frame>
  );
}
