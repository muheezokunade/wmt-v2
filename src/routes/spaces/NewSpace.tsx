import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Logo } from '../../components/Logo';
import { Button, FieldError, FieldHelp, Toggle, skyEnd, useThemed } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { naira } from '../../lib/membership';
import { rememberSpace, useMySpaces } from '../../lib/spaces';
import { Pills } from './Pills';
import { createSpace, createSpaceMessage, inviteUrl, LOCK_TIMES, STANDARDS, STARTING_RULES, TRIALS, useCanCreateSpace, type MadeSpace, type SpaceRules } from '../../lib/createSpace';
import { NotConfigured, Reconnecting, SendToSignIn, Waiting } from '../auth/Gate';
import s from './NewSpace.module.css';

/** /spaces/new (MT-01): signed in, with or without a Space already. */
export function Component() {
  const auth = useAuth();
  const open = useCanCreateSpace(auth.status === 'signed-in');
  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'loading') return <Waiting />;
  if (auth.status === 'reconnecting') return <Reconnecting />;
  if (auth.status === 'signed-out') return <SendToSignIn from="/spaces/new" />;
  if (open.isPending) return <Waiting />;
  return open.data ? <Wizard make={createSpace} /> : <Closed failed={open.isError} again={() => void open.refetch()} />;
}

function Closed({ failed, again }: { failed: boolean; again: () => void }) {
  const navigate = useNavigate();
  return (
    <div className={s.page}><main className={s.main}>
      <h1 className={s.title}>{failed ? 'We couldn’t load this' : 'You can’t start a group yet'}</h1>
      <p className={s.lead}>{failed ? 'Check your connection and try again.' : 'We’re opening this up soon.'}</p>
      <div className={s.spacer} />
      {failed && <Button block onClick={again}>Try again</Button>}
      <Button block variant="secondary" onClick={() => navigate('/today')}>Back to WMT</Button>
    </main></div>
  );
}

const STEPS = ['Name', 'Rules', 'Price', 'Invite'] as const;
const SIZES = [10, 30, 100];

/** Name, rules, price, invite; then it's made and the link is ready. Going back keeps every answer. */
export function Wizard({ make }: { make: typeof createSpace }) {
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [rules, setRules] = useState<SpaceRules>(STARTING_RULES);
  const [paid, setPaid] = useState(false);
  const [price, setPrice] = useState('');
  const [trial, setTrial] = useState(7);
  const [uses, setUses] = useState(30);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<MadeSpace | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dusk = useThemed() === 'dusk';
  const first = useRef(true);
  useEffect(() => {
    document.title = made ? 'Your group is ready · WMT' : `Start a group: ${STEPS[step]} · WMT`;
    // A new step is a new page to someone who can't see it change.
    if (first.current) first.current = false; else { heading.current?.focus(); window.scrollTo?.(0, 0); }
  }, [step, made]);

  const tidy = name.trim().replace(/\s+/g, ' ');
  const fee = Math.round(Number(price) * 100);
  const set = (next: Partial<SpaceRules>) => setRules({ ...rules, ...next });

  async function next() {
    setProblem(null); setError(null);
    if (step === 0 && (tidy.length < 3 || tidy.length > 60)) { setProblem('Give it a name of 3 to 60 letters.'); document.getElementById(`${id}-name`)?.focus(); return; }
    if (step === 2 && paid && !(fee >= 10_000 && fee <= 100_000_000)) { setProblem('Add a price of ₦100 or more.'); document.getElementById(`${id}-price`)?.focus(); return; }
    if (step < STEPS.length - 1) { setStep(step + 1); return; }
    setBusy(true);
    try {
      const space = await make({ name: tidy, rules, fee_kobo: paid ? fee : 0, trial_days: trial, invite_uses: uses });
      rememberSpace(space.space_id);
      setMade(space);
      await queryClient.invalidateQueries({ queryKey: ['my-spaces'] });
    } catch (err) { setError(createSpaceMessage(err)); }
    setBusy(false);
  }

  if (made) return <Ready made={made} name={tidy} heading={heading} onOpen={() => navigate('/today', { replace: true })} />;

  const titled = (title: string, lead: ReactNode) => (<div data-sky-end="" ref={skyEnd}><h1 ref={heading} tabIndex={-1} className={s.title}>{title}</h1><p className={s.lead}>{lead}</p></div>);
  return (
    <div className={s.page}>
      <header className={s.head}>
        <button type="button" className={s.back} aria-label={step ? 'Back' : 'Close'} disabled={busy}
          onClick={() => { setProblem(null); setError(null); if (step) setStep(step - 1); else if (window.history.length > 1) navigate(-1); else navigate('/today'); }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={step ? 'M15 5l-7 7 7 7' : 'M6 6l12 12M18 6L6 18'} />
          </svg>
        </button>
        <p className={s.count}>Step {step + 1} of {STEPS.length}</p>
        <Logo variant={dusk ? 'coloured' : 'coloured-on-light'} height={32} />
      </header>
      <main className={s.main}>
        {step === 0 && (
          <>
            {titled('Name your group', 'It’s yours to run: your people, your rules. You can change the name later.')}
            <div className={s.helpRow}>
              <FieldHelp label={<label className={`${s.label} ${s.inHelp}`} htmlFor={`${id}-name`}>Group name</label>}
                help="What your members see for your group. Up to 60 letters. You can change it later." />
            </div>
            <p id={`${id}-name-h`} className={s.hint}>For example, Abuja Sisters</p>
            <input id={`${id}-name`} className={s.input} value={name} maxLength={60} autoComplete="off" aria-invalid={Boolean(problem)} aria-describedby={problem ? `${id}-name-h ${id}-name-e` : `${id}-name-h`}
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void next(); }} />
            <FieldError id={`${id}-name-e`}>{problem}</FieldError>
          </>
        )}
        {step === 1 && (
          <>
            {titled('Set the rules', 'These are how WMT runs. Change what doesn’t suit you.')}
            <Pills label="A day counts when this much is done" value={rules.daily_standard_pct} options={STANDARDS.map((n) => [n, `${n}%`])} onPick={(v) => set({ daily_standard_pct: v })}
              help="A member's day is on track when at least this share of their day is ticked before it closes. Below it, the day is missed." />
            <Pills label="The day closes at" value={rules.lock_time} options={LOCK_TIMES} onPick={(v) => set({ lock_time: v })}
              help="After this time, a day can't be ticked any more, and it counts as it stands." />
            <div className={s.group}>
              <FieldHelp label={<h2 className={s.inHelp}>After a missed day</h2>}
                help="What a member owes after a missed day, by 9am: their own 5-minute voice note on what happened, and a 2-minute note from their buddy. Turn off what you don't want." />
              <Toggle title="A voice note" subline="5 minutes on what happened, by 9am" checked={rules.miss_reflection_note} onChange={(v) => set({ miss_reflection_note: v })} />
              <Toggle title="A note from their buddy" subline="2 minutes, by 9am" checked={rules.miss_buddy_note} onChange={(v) => set({ miss_buddy_note: v })} />
            </div>
            <Pills label="Leave days each month" value={rules.leave_credits_per_month} options={[0, 1, 2].map((n) => [n, String(n)])} onPick={(v) => set({ leave_credits_per_month: v })}
              help="Days a member can book off each month, before the day. On a leave day their tasks pause and their streak is safe." />
          </>
        )}
        {step === 2 && (
          <>
            {titled('Set the price', 'What each member pays a month.')}
            <Pills label="Membership" value={paid} options={[[false, 'Free'], [true, 'Paid']]} onPick={(v) => { setPaid(v); setProblem(null); }}
              help="Free, or a price each member pays a month in naira. A paid group stays free until WMT approves the price, so nobody is charged by surprise." />
            {paid && (
              <>
                <label className={s.label} htmlFor={`${id}-price`}>Price a month (₦)</label>
                <input id={`${id}-price`} className={s.input} inputMode="decimal" autoComplete="off" value={price} aria-invalid={Boolean(problem)}
                  aria-describedby={`${id}-price-n${problem ? ` ${id}-price-e` : ''}`} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))} />
                <FieldError id={`${id}-price-e`}>{problem}</FieldError>
                <Pills label="Free trial" value={trial} options={TRIALS.map((n) => [n, n ? `${n} days` : 'None'])} onPick={setTrial} />
                <p id={`${id}-price-n`} className={s.note}>Your group is free until WMT approves the price, so nobody is charged by surprise.</p>
              </>
            )}
          </>
        )}
        {step === 3 && (
          <>
            {titled('Invite your people', 'You’ll get a link to share as soon as your group is made.')}
            <Pills label="How many people can use the link" value={uses} options={SIZES.map((n) => [n, String(n)])} onPick={setUses}
              help="Your first invite link works for this many people. Once they've joined, it stops working." />
            <dl className={s.sums}>
              <div><dt>Name</dt><dd>{tidy}</dd></div>
              <div><dt>A day counts at</dt><dd>{rules.daily_standard_pct}%, by {LOCK_TIMES.find(([t]) => t === rules.lock_time)?.[1].toLowerCase()}</dd></div>
              <div><dt>After a missed day</dt><dd>{[rules.miss_reflection_note && 'voice note', rules.miss_buddy_note && 'buddy’s note'].filter(Boolean).join(', ') || 'nothing owed'}</dd></div>
              <div><dt>Price</dt><dd>{paid ? `${naira(fee)} a month, once approved` : 'Free'}</dd></div>
            </dl>
          </>
        )}
        <div className={s.spacer} />
        {error && <p className={s.error} role="alert">{error}</p>}
        <Button block disabled={busy || (step === 0 && !tidy)} onClick={() => void next()}>{busy ? 'Making your group…' : step < STEPS.length - 1 ? 'Next' : 'Make my group'}</Button>
      </main>
    </div>
  );
}

/** The way back to where they were (Muheez, 21 Dec): WMT if they're in it, or another of their groups. */
function BackTo({ made }: { made: string }) {
  const navigate = useNavigate();
  const others = (useMySpaces(useAuth().user?.id ?? null).data ?? []).filter((x) => x.id !== made && (!x.status || x.status === 'active'));
  const back = others.find((x) => x.slug === 'wmt') ?? others[0];
  if (!back) return null;
  return <Button block variant="secondary" onClick={() => { rememberSpace(back.id); navigate('/today', { replace: true }); }}>Back to {back.slug === 'wmt' ? 'WMT' : back.name}</Button>;
}

function Ready({ made, name, heading, onOpen }: { made: MadeSpace; name: string; heading: React.RefObject<HTMLHeadingElement>; onOpen: () => void }) {
  const link = inviteUrl(made.code);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  async function share() {
    try {
      if (navigator.share) { await navigator.share({ title: name, text: `Join ${name} on WMT`, url: link }); return; }
      await navigator.clipboard.writeText(link);
      setCopied('yes');
    } catch (err) {
      // Closing the share sheet isn't a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setCopied('no');
    }
  }
  return (
    <div className={s.page}><main className={s.main}>
      <div data-sky-end="" ref={skyEnd}>
        <h1 ref={heading} tabIndex={-1} className={s.title}>{name} is ready</h1>
        <p className={s.lead}>Send this link to the people you want in it. You can make more links later.</p>
      </div>
      <label className={s.label} htmlFor="invite-link">Invite link</label>
      <input id="invite-link" className={s.input} readOnly value={link} onFocus={(e) => e.target.select()} />
      <div className={s.share}><Button block variant="secondary" onClick={() => void share()}>{'share' in navigator ? 'Share the link' : 'Copy the link'}</Button></div>
      <p role="status" className={s.note}>{copied === 'yes' ? 'Copied.' : copied === 'no' ? 'We couldn’t copy it. Press and hold the link to copy it yourself.' : ''}</p>
      {made.charging === 'waiting' && <p className={s.note}>We’ve got the price you asked for. Your group is free until we approve it.</p>}
      <div className={s.spacer} />
      <Button block onClick={onOpen}>Open {name}</Button>
      <BackTo made={made.space_id} />
    </main></div>
  );
}
