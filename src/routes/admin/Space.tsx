import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { apartOn, usePrayersApartFrom, usePrayersCompulsory } from '../../lib/prayersApartDay';
import { isoDate } from '../../lib/goals';
import { Button, FieldError, HoldButton, ScreenSkeleton, Sheet, SubHeader, TextButton, Toggle } from '../../components/ui';
import { closeGroup, closeMessage, closedByOwnerKey } from '../../lib/closeGroup';
import { inviteUrl, LOCK_TIMES, PLEDGES, STANDARDS, TRIALS } from '../../lib/createSpace';
import { naira } from '../../lib/membership';
import {
  changeLine, changesBetween, changesRules, draftOf, unsavedLines, makeInvite, ownerSettingsKey, ownerSettingsMessage, saveOwnerSettings, stopInvite, useOwnerSettings, useOwnerSettingsOpen,
  type OwnerSettings, type SettingsDraft, type SpaceChange, type SpaceInvite,
} from '../../lib/ownerSettings';
import { useAboveTabBar } from '../../components/ui/useAboveTabBar';
import { Pills } from '../spaces/Pills';
import s from './Admin.module.css';
import p from './Space.module.css';

const day = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(at));
const when = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(at));
/** M-65: a link is named by a short part of its code, not its long web address. */
const shortCode = (code: string) => code.slice(0, 6).toUpperCase();
/** N-128: "5000" shows as "5,000"; the decimals, if any, stay as typed. */
const grouped = (digits: string) => { const [whole = '', part] = digits.split('.'); const g = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return part === undefined ? g : `${g}.${part}`; };
/** What's chosen now is always on offer, even if it isn't one of ours. */
const withNow = (list: readonly number[], now: number | null) => (now === null || list.includes(now) ? [...list] : [...list, now].sort((a, b) => a - b));

/** /admin/space (MT-02): the owner's name, rules, price, invite links, and a record of every change. */
export function Component() {
  const space = useSpace();
  const owner = space.role === 'owner';
  const open = useOwnerSettingsOpen(space.id, owner);
  const settings = useOwnerSettings(space.id, owner && open.data === true);
  const note = !owner ? 'Only the group’s owner can change its settings.' : open.data === false ? 'Group settings aren’t open yet.' : null;
  return (
    <>
      <SubHeader title="Group settings" subline={note ? undefined : 'Your name, rules, price and links'} backTo="/you" />
      <div className={s.body}>
        {note && <p className={s.empty}>{note}</p>}
        {!note && (open.isError || settings.isError) && !settings.data && (
          <div role="alert"><p className={s.empty}>We couldn’t load your settings. Check your connection and try again.</p><Button onClick={() => { void open.refetch(); void settings.refetch(); }}>Try again</Button></div>
        )}
        {!note && !open.isError && !settings.isError && !settings.data && <ScreenSkeleton label="Loading your settings" hero={false} rows={6} />}
        {!note && settings.data && <Page key={space.id} space={space.id} data={settings.data} />}
      </div>
    </>
  );
}

function Page({ space, data }: { space: string; data: OwnerSettings }) {
  // SAYS-OTHERWISE 10: from the prayers' start date the standard is of a member's own actions.
  const apart = apartOn(usePrayersApartFrom(space).data, isoDate(new Date()));
  const compulsory = usePrayersCompulsory(space);
  const id = useId();
  const queryClient = useQueryClient();
  const [was, setWas] = useState(() => draftOf(data));
  const [now, setNow] = useState(was);
  const [price, setPrice] = useState(() => (was.membership_fee_kobo ? String(was.membership_fee_kobo / 100) : ''));
  const [paid, setPaid] = useState(was.membership_fee_kobo > 0);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const saveBar = useRef<HTMLDivElement>(null);
  useAboveTabBar(saveBar);
  const set = (next: Partial<SettingsDraft>) => { setSaved(false); setNow({ ...now, ...next }); };
  const fee = paid ? Math.round(Number(price) * 100) : 0;
  const changes = changesBetween(was, { ...now, name: now.name.trim().replace(/\s+/g, ' '), membership_fee_kobo: fee });
  const count = Object.keys(changes).length;

  // Leaving the page by closing the tab with something unsaved asks first.
  useEffect(() => {
    if (!count) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [count]);

  function took(next: OwnerSettings) {
    queryClient.setQueryData(ownerSettingsKey(space), next);
  }
  async function save() {
    setProblem(null); setError(null); setSaved(false);
    if (paid && !(fee >= 10_000 && fee <= 100_000_000)) { setChecking(false); setProblem('Add a price of ₦100 or more.'); document.getElementById(`${id}-price`)?.focus(); return; }
    setBusy(true);
    try {
      const next = await saveOwnerSettings(space, changes);
      took(next);
      const draft = draftOf(next);
      setWas(draft); setNow(draft); setSaved(true); setChecking(false);
      // The name in the header, and every screen that follows these rules.
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'owner-settings' && q.queryKey[0] !== 'owner-settings-open' });
    } catch (err) { setError(ownerSettingsMessage(err)); setChecking(false); }
    setBusy(false);
  }

  const lines = unsavedLines(was, changes);
  return (
    <>
      {/* N-128: the rules in cards, two columns on a laptop (the rules on the left, price and saving on the right). */}
      <div className={p.layout}>
      <div className={p.columns}>
        <div className={p.column}>
          <section className={p.card} aria-labelledby={`${id}-who`}>
            <h2 id={`${id}-who`}>The group</h2>
            <label className={s.label} htmlFor={`${id}-name`}>Name</label>
            <input id={`${id}-name`} className={s.input} value={now.name} maxLength={60} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
          </section>

          <section className={p.card} aria-labelledby={`${id}-day`}>
            <h2 id={`${id}-day`}>The day</h2>
            <p className={s.muted}>Changes count from today, for everyone.</p>
            <Pills label={apart ? `A day counts at this much of a member’s own actions${compulsory ? ', with all five prayers' : ''}` : "A day counts when this much is done"} value={now.daily_standard_pct} options={withNow(STANDARDS, was.daily_standard_pct).map((n) => [n, `${n}%`])} onPick={(v) => set({ daily_standard_pct: v })} />
            <Pills label="The day closes at" value={now.lock_time} options={[...LOCK_TIMES, ...(LOCK_TIMES.some(([t]) => t === was.lock_time) ? [] : [[was.lock_time, was.lock_time] as const])]} onPick={(v) => set({ lock_time: v })} />
            <Pills label="Leave days each month" value={now.leave_credits_per_month} options={withNow([0, 1, 2], was.leave_credits_per_month).map((n) => [n, String(n)])} onPick={(v) => set({ leave_credits_per_month: v })} />
          </section>

          <section className={p.card} aria-labelledby={`${id}-miss`}>
            <h2 id={`${id}-miss`}>After a missed day</h2>
            <p className={s.muted}>What’s already owed stays as it is.{!data.takes_donations && ' A free group can’t ask for donations.'}</p>
            <Toggle title="A voice note" checked={now.miss_reflection_note} onChange={(v) => set({ miss_reflection_note: v })} />
            <Toggle title="A note from their buddy" checked={now.miss_buddy_note} onChange={(v) => set({ miss_buddy_note: v })} />
            {data.takes_donations && <Toggle title="A donation" subline="To a charity they choose" checked={now.miss_pledge_kobo !== null} onChange={(v) => set({ miss_pledge_kobo: v ? (was.miss_pledge_kobo ?? 200_000) : null })} />}
            {data.takes_donations && now.miss_pledge_kobo !== null && <Pills label="How much" value={now.miss_pledge_kobo} options={withNow(PLEDGES, was.miss_pledge_kobo).map((n) => [n, naira(n)])} onPick={(v) => set({ miss_pledge_kobo: v })} />}
            <Toggle title="I slept off" subline="Once a month, reopen a missed day to tick" checked={now.slept_off} onChange={(v) => set({ slept_off: v })} />
            <Toggle title="Voice notes on WhatsApp" subline="They send it in your WhatsApp group, and an admin confirms" checked={now.miss_notes_whatsapp} onChange={(v) => set({ miss_notes_whatsapp: v })} />
          </section>

          <section className={p.card} aria-labelledby={`${id}-grow`}>
            <h2 id={`${id}-grow`}>What’s in Grow</h2>
            <Toggle title="Qur’an" checked={now.module_quran} onChange={(v) => set({ module_quran: v })} />
            <Toggle title="Learn" checked={now.module_courses} onChange={(v) => set({ module_courses: v })} />
            <Toggle title="Money" checked={now.module_money} onChange={(v) => set({ module_money: v })} />
          </section>
        </div>

        <div className={p.column}>
          <section className={p.card} aria-labelledby={`${id}-cost`}>
            <h2 id={`${id}-cost`}>Price</h2>
            <p className={s.muted}>
              {data.charging === 'allowed' ? (data.settings.membership_fee_kobo ? 'For new members. Anyone already paying keeps the price they started on.' : 'If you set a price, new members pay it. The people already here get notice and time to choose, and nobody is charged unless they pay.')
                : data.charging === 'waiting' ? `You’ve asked for ${naira(data.asked_fee_kobo ?? 0)} a month. Your group is free until WMT approves it. The people already here then get notice and time to choose.`
                : 'Your group is free. If you ask for a price, it stays free until WMT approves it.'}
            </p>
            <Pills label="Membership" value={paid} options={[[false, 'Free'], [true, 'Paid']]} onPick={(v) => { setPaid(v); setSaved(false); setProblem(null); }} />
            {paid && (
              <>
                <label className={s.label} htmlFor={`${id}-price`}>Price a month (₦)</label>
                {/* N-128: shown as 5,000; only the digits are kept. */}
                <input id={`${id}-price`} className={s.input} inputMode="decimal" autoComplete="off" value={grouped(price)} aria-invalid={Boolean(problem)} aria-describedby={problem ? `${id}-price-e` : undefined}
                  onChange={(e) => { setPrice(e.target.value.replace(/[^\d.]/g, '')); setSaved(false); }} />
                <FieldError id={`${id}-price-e`}>{problem}</FieldError>
                <Pills label="Free trial" value={now.trial_days} options={withNow(TRIALS, was.trial_days).map((n) => [n, n ? `${n} days` : 'None'])} onPick={(v) => set({ trial_days: v })} />
              </>
            )}
          </section>
        </div>
      </div>
      </div>

      {/* N-128: one way of saving. Once something differs from what's saved, the bar stays at the bottom of the
          screen, says how many changes, and lists them in plain words before they're saved. */}
      <div ref={saveBar} className={`${p.save} ${count ? p.saveOn : ''}`}>
        {error && <p className={s.errors} role="alert">{error}</p>}
        {checking && count > 0 && (
          <div className={p.check} role="group" aria-labelledby={`${id}-check`}>
            <p id={`${id}-check`} className={p.checkHead}>Save {count === 1 ? 'this change' : `these ${count} changes`}?</p>
            <ul className={p.checkList}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
            {changesRules(changes) && <p className={s.muted}>The rules count from today, for everyone in the group.</p>}
          </div>
        )}
        <p role="status" className={s.muted}>{saved && !count ? 'Saved.' : count && !checking ? `${count} unsaved ${count === 1 ? 'change' : 'changes'}` : ''}</p>
        <div className={p.saveActs}>
          {checking && count > 0 ? (
            <>
              <Button disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : `Save ${count} ${count === 1 ? 'change' : 'changes'}`}</Button>
              <TextButton onClick={() => setChecking(false)}>Keep editing</TextButton>
            </>
          ) : (
            <Button variant={count ? 'primary' : 'secondary'} disabled={busy || !count} onClick={() => setChecking(true)}>
              {count ? `Save ${count} ${count === 1 ? 'change' : 'changes'}` : 'Nothing to save'}
            </Button>
          )}
        </div>
      </div>

      {/* N-128: invite links and the record of changes act on their own, below a clear divider. */}
      <div className={p.divider}>
        <Invites space={space} invites={data.invites} took={took} />
        <Changes changes={data.changes} />
        {/* SPACES-EXIT (Claude 8): closing a group is the last thing on the page. The save bar only sticks while its
            own place is below the screen, so at the bottom of the page it sits above the divider and never covers this. */}
        {data.slug !== 'wmt' && <Close space={space} name={was.name} />}
      </div>
    </>
  );
}

function Invites({ space, invites, took }: { space: string; invites: SpaceInvite[]; took: (next: OwnerSettings) => void }) {
  const id = useId();
  const [uses, setUses] = useState(30);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  async function run(work: () => Promise<OwnerSettings>, done: string) {
    setBusy(true); setError(null); setSaid(null);
    try { took(await work()); setSaid(done); setStopping(null); } catch (err) { setError(ownerSettingsMessage(err)); }
    setBusy(false);
  }
  async function copy(code: string) {
    setError(null);
    setShown(null);
    try { await navigator.clipboard.writeText(inviteUrl(code)); setSaid('Copied.'); } catch { setSaid(null); setShown(inviteUrl(code)); setError('We couldn’t copy it. Select the link below and copy it yourself.'); }
  }
  // M-65: a link that makes someone an admin has its own block and colour, apart from the member links.
  const members = invites.filter((i) => i.role === 'member');
  const others = invites.filter((i) => i.role !== 'member');
  const row = (i: SpaceInvite, admin: boolean) => (
    <li key={i.id} className={admin ? p.adminLink : undefined}>
      <p className={p.linkName}>{admin ? `New ${i.role} link` : 'Member link'} <span className={p.code}>· {shortCode(i.code)}</span></p>
      <p className={s.itemLine}>
        {admin ? `Gives full ${i.role} access · ` : ''}{i.max_uses === null ? `${i.use_count} joined` : `${i.use_count} of ${i.max_uses} joined`}{i.expires_at ? ` · until ${day(i.expires_at)}` : ' · no end date'}
      </p>
      {stopping === i.id ? (
        <div className={p.acts}>
          <p className={p.stopWarn}>Stop this link? Anyone who opens it after this can’t join with it.</p>
          <Button variant="secondary" disabled={busy} onClick={() => void run(() => stopInvite(space, i.id), 'Stopped. That link doesn’t work any more.')}>Stop this link</Button>
          <TextButton onClick={() => setStopping(null)}>Keep it</TextButton>
        </div>
      ) : (
        <div className={p.acts}>
          <Button variant="secondary" aria-label={`Copy link: ${admin ? `new ${i.role}` : 'member'} ${shortCode(i.code)}`} onClick={() => void copy(i.code)}>Copy link</Button>
          <button type="button" className={p.stop} aria-label={`Stop link: ${admin ? `new ${i.role}` : 'member'} ${shortCode(i.code)}`} onClick={() => setStopping(i.id)}>Stop link</button>
        </div>
      )}
    </li>
  );
  return (
    <section className={p.section} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Invite links</h2>
      {invites.length === 0 && <p className={s.empty}>No links are working right now. Make one to let people in.</p>}
      {members.length > 0 && <ul className={p.list} aria-label="Member links">{members.map((i) => row(i, false))}</ul>}
      {others.length > 0 && (
        <>
          <h3 className={p.adminHead}>Admin invite</h3>
          <p className={s.muted}>Whoever opens one of these joins as an admin, with full access. Send it to one person, never a group chat.</p>
          <ul className={`${p.list} ${p.adminList}`} aria-label="Admin links">{others.map((i) => row(i, true))}</ul>
        </>
      )}
      <h3 className={p.adminHead}>A new member link</h3>
      <Pills label="How many people" value={uses} options={[10, 30, 100].map((n) => [n, String(n)])} onPick={setUses} />
      <Pills label="Works for" value={days} options={[[7, '7 days'], [30, '30 days'], [90, '90 days']]} onPick={setDays} />
      <div className={p.make}><Button variant="secondary" disabled={busy} onClick={() => void run(() => makeInvite(space, uses, days), 'Your new link is ready.')}>Make a link</Button></div>
      {error && <p className={s.errors} role="alert">{error}</p>}
      {shown && <p className={p.link}>{shown}</p>}
      <p role="status" className={s.summary}>{said}</p>
    </section>
  );
}

/** SPACES-EXIT: close the group. AppGate then shows its closed page, where the owner can open it again. */
function Close({ space, name }: { space: string; name: string }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function close() {
    setBusy(true); setError(null);
    try {
      await closeGroup(space);
      queryClient.setQueryData(closedByOwnerKey(space), true);
      await queryClient.invalidateQueries({ queryKey: ['my-spaces'] });
    } catch (err) { setError(closeMessage(err)); }
    setBusy(false);
  }
  return (
    <section className={p.section} aria-labelledby={id}>
      <h2 id={id}>Close this group</h2>
      <p className={s.muted}>Nothing is deleted, and you can open it again whenever you like.</p>
      <div className={p.make}><Button variant="secondary" onClick={() => { setError(null); setAsking(true); }}>Close this group</Button></div>
      {asking && (
        <Sheet title={`Close ${name}?`} closeLabel="Keep it open" onClose={() => { if (!busy) setAsking(false); }}>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <ul className={p.what}>
            <li>Nobody can use it, join it or pay for it while it’s closed. Everyone in it is told.</li>
            <li>Nothing is missed or charged. When you open it again, each payment date moves on by the time it was closed.</li>
            <li>Everyone’s record is kept.</li>
          </ul>
          <HoldButton block disabled={busy} onConfirm={() => void close()}>{busy ? 'Closing…' : `Close ${name}`}</HoldButton>
        </Sheet>
      )}
    </section>
  );
}

function Changes({ changes }: { changes: SpaceChange[] }) {
  const id = useId();
  return (
    <section className={p.section} aria-labelledby={id}>
      <h2 id={id}>Changes</h2>
      {changes.length === 0 && <p className={s.empty}>Nothing has been changed yet.</p>}
      <ul className={p.list}>
        {changes.map((c) => <li key={c.id}><p className={s.itemName}>{changeLine(c)}</p><p className={s.itemLine}>{c.by ?? 'The WMT team'} · {when(c.at)}</p></li>)}
      </ul>
    </section>
  );
}
