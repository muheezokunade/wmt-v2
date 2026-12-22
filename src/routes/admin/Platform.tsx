import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { Button, FieldError, ScreenSkeleton, SubHeader, TextButton } from '../../components/ui';
import { naira } from '../../lib/membership';
import { act, platformKey, platformMessage, runsWmt, usePlatformConsoleOpen, usePlatformSpaces, type PlatformAction, type PlatformSpace } from '../../lib/platform';
import s from './Admin.module.css';
import p from './Platform.module.css';

const day = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(at));
const people = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'member' : 'members'}`;

/** /admin/platform (MT-05): every Space on WMT. Counts only; nothing anyone wrote. */
export function Component() {
  const space = useSpace();
  const mine = runsWmt(space);
  const open = usePlatformConsoleOpen(space);
  const spaces = usePlatformSpaces(mine && open.data === true);
  const queryClient = useQueryClient();
  const note = !mine ? 'Only WMT’s owner can see this.' : open.data === false ? 'The platform console isn’t open yet.' : null;
  const list = spaces.data ?? [];
  const asking = list.filter((x) => x.charging === 'waiting').length;
  return (
    <>
      <SubHeader title="All groups" subline={note ? undefined : 'Counts only, never what people write'} backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        {note && <p className={s.empty}>{note}</p>}
        {!note && !spaces.data && (open.isError || spaces.isError) && (
          <div role="alert"><p className={s.empty}>Couldn’t load the groups. Check your connection.</p><Button onClick={() => { void open.refetch(); void spaces.refetch(); }}>Try again</Button></div>
        )}
        {!note && !spaces.data && !open.isError && !spaces.isError && <ScreenSkeleton label="Loading the groups" hero={false} rows={5} />}
        {spaces.data && !note && (
          <>
            <p className={s.summary}>
              {list.length} {list.length === 1 ? 'group' : 'groups'}, {people(list.reduce((n, x) => n + x.members, 0))}{asking ? `. ${asking} asking for a price` : ''}.
            </p>
            {/* N-129 (UX Auditor): on a laptop the groups are rows of one table, with the headings once at the top. */}
            <div className={p.table}>
              <div className={p.head} aria-hidden="true">
                <span>Group</span><span>Members</span><span>Ticked this week</span><span>Started</span><span>Plan with WMT</span><span>Price</span>
              </div>
              <ul className={p.list}>
                {list.map((x) => <Item key={x.id} x={x} took={(next) => queryClient.setQueryData(platformKey, next)} />)}
              </ul>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** What each does, said before it's done. */
function says(action: PlatformAction, x: PlatformSpace): { go: string; what: string } {
  return {
    pause: { go: 'Pause it', what: 'Its members see that it’s paused. Nothing is ticked, missed or charged, and nobody can join.' },
    open: { go: 'Open it', what: 'The days it was paused won’t count for anyone, and paid time, trials and deadlines move on by as long as it was closed.' },
    allow: { go: 'Approve the price', what: `It will cost ${naira(x.asked_fee_kobo ?? 0)} a month for anyone who joins${x.asked_trial_days ? `, after a ${x.asked_trial_days}-day trial` : ''}, paid into WMT’s account. The people already in it have ${x.notice_days ?? 30} days to choose, and stay free until then. Nobody is charged unless they pay.` },
    refuse: x.charging === 'waiting' ? { go: 'Say no', what: 'It stays free. The owner can ask again.' } : { go: 'Make it free', what: 'It can’t charge until it asks again and you approve it.' },
  }[action];
}
const LAST: Record<string, string> = { 'platform.paused': 'Paused', 'platform.opened': 'Opened again', 'platform.charging_allowed': 'Price approved', 'platform.charging_refused': 'Price not approved' };

function Item({ x, took }: { x: PlatformSpace; took: (next: PlatformSpace[]) => void }) {
  const id = useId();
  const [doing, setDoing] = useState<PlatformAction | null>(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const start = (action: PlatformAction) => { setDoing(action); setReason(''); setProblem(null); setError(null); };
  async function go(e: FormEvent) {
    e.preventDefault();
    if (!doing) return;
    setError(null); setProblem(null);
    if (reason.trim().length < 3) { setProblem('Say why, in a few words.'); document.getElementById(`${id}-why`)?.focus(); return; }
    setBusy(true);
    try { took(await act(doing, x.id, reason)); setDoing(null); } catch (err) { setError(platformMessage(err)); }
    setBusy(false);
  }
  const price = x.charging === 'waiting' ? `Free. Asking for ${naira(x.asked_fee_kobo ?? 0)} a month${x.asked_trial_days ? `, ${x.asked_trial_days}-day trial` : ''}`
    : x.fee_kobo ? `${naira(x.fee_kobo)} a month, ${x.paying} paying${x.deciding ? `, ${x.deciding} still choosing` : ''}` : 'Free';
  return (
    <li className={p.item} aria-labelledby={`${id}-n`}>
      <div className={p.top}>
        <h2 id={`${id}-n`}>{x.name}</h2>
        {x.status !== 'active' && <span className={`${s.badge} ${s.badgeBad}`}>{x.status === 'suspended' ? 'PAUSED' : 'CLOSED'}</span>}
        {x.charging === 'waiting' && <span className={s.badge}>ASKING FOR A PRICE</span>}
      </div>
      <p className={`${s.itemLine} ${p.who}`}>{x.is_wmt ? 'WMT itself' : x.owner ? `${x.owner.first_name ?? 'No name yet'} · ${x.owner.email}` : 'No owner'}</p>
      <dl className={p.facts}>
        <div><dt>Members</dt><dd className={p.members}>{x.members.toLocaleString('en-GB')}</dd></div>
        <div><dt>Ticked this week</dt><dd className={p.ticked}>{x.active_week.toLocaleString('en-GB')}</dd></div>
        <div><dt>Started</dt><dd className={p.started}>{day(x.created_at)}</dd></div>
        {x.plan && <div><dt>Plan with WMT</dt><dd className={p.plan}>{x.plan}</dd></div>}
      </dl>
      <p className={`${s.itemLine} ${p.price}`}>{price}</p>
      {x.last && <p className={`${s.itemLine} ${p.last}`}>{LAST[x.last.action] ?? 'Changed'} {day(x.last.at)}: {x.last.reason}</p>}
      {!x.is_wmt && !doing && x.status !== 'archived' && (
        <div className={p.acts}>
          {x.charging === 'waiting' && <Button aria-label={`Approve the price: ${x.name}`} onClick={() => start('allow')}>Approve the price</Button>}
          {x.charging === 'waiting' && <TextButton aria-label={`Say no: ${x.name}`} onClick={() => start('refuse')}>Say no</TextButton>}
          {x.charging === 'allowed' && x.paying === 0 && <TextButton aria-label={`Make it free: ${x.name}`} onClick={() => start('refuse')}>Make it free</TextButton>}
          {x.status === 'active'
            ? <TextButton className={p.apart} aria-label={`Pause: ${x.name}`} onClick={() => start('pause')}>Pause</TextButton>
            : <Button variant="secondary" aria-label={`Open it again: ${x.name}`} onClick={() => start('open')}>Open it again</Button>}
        </div>
      )}
      {doing && (
        <form className={p.form} aria-label={`${says(doing, x).go}: ${x.name}`} onSubmit={(e) => void go(e)} noValidate>
          <p className={p.what}>{says(doing, x).what}</p>
          <label className={s.label} htmlFor={`${id}-why`}>Reason (the group’s owner sees it)</label>
          <input id={`${id}-why`} className={s.input} value={reason} maxLength={300} autoComplete="off" aria-invalid={Boolean(problem)} aria-describedby={problem ? `${id}-why-e` : undefined} onChange={(e) => setReason(e.target.value)} />
          <FieldError id={`${id}-why-e`}>{problem}</FieldError>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <div className={p.acts}>
            <Button type="submit" disabled={busy}>{busy ? 'Working…' : says(doing, x).go}</Button>
            <TextButton disabled={busy} onClick={() => setDoing(null)}>Not now</TextButton>
          </div>
        </form>
      )}
    </li>
  );
}
