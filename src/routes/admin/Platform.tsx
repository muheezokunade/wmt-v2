import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { Button, FieldError, ScreenSkeleton, SubHeader, TextButton } from '../../components/ui';
import { naira } from '../../lib/membership';
import { act, planWords, platformKey, platformMessage, runsWmt, usePlatformConsoleOpen, usePlatformSpaces, type PlatformAction, type PlatformSpace } from '../../lib/platform';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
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
  const note = !mine ? 'Only WMT’s owner can see this.' : open.data === false ? 'All groups isn’t switched on yet.' : null;
  // N-129: the groups that need a decision (asking for a price) first, then those with nobody in charge.
  const list = [...(spaces.data ?? [])].sort((a, b) => Number(b.charging === 'waiting') - Number(a.charging === 'waiting')
    || Number(!b.owner && !b.is_wmt) - Number(!a.owner && !a.is_wmt));
  const firstAsking = list.find((x) => x.charging === 'waiting');
  const asking = list.filter((x) => x.charging === 'waiting').length;
  return (
    <>
      <SubHeader title="All groups" subline={note ? undefined : 'Counts only, never what people write'} backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        {note && <p className={s.empty}>{note}</p>}
        {!note && !spaces.data && (open.isError || spaces.isError) && (
          <div role="alert"><p className={s.empty}>We couldn’t load the groups. Check your connection and try again.</p><Button onClick={() => { void open.refetch(); void spaces.refetch(); }}>Try again</Button></div>
        )}
        {!note && !spaces.data && !open.isError && !spaces.isError && <ScreenSkeleton label="Loading the groups" hero={false} rows={5} />}
        {spaces.data && !note && (
          <>
            <p className={s.summary}>
              {list.length} {list.length === 1 ? 'group' : 'groups'}, {people(list.reduce((n, x) => n + x.members, 0))}
              {asking > 0 && firstAsking ? <>. <a href={`#group-${firstAsking.id}`} className={p.jump}>{asking} asking for a price</a></> : null}.
            </p>
            <ul className={p.list}>
              {list.map((x) => <Item key={x.id} x={x} took={(next) => queryClient.setQueryData(platformKey, next)} />)}
            </ul>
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
    : x.fee_kobo ? `${naira(x.fee_kobo)} a month, ${x.paying} paying${x.deciding ? `, ${x.deciding} here before the price and still choosing` : ''}` : 'Free to join';
  return (
    <li className={`${p.item} ${x.charging === 'waiting' ? p.itemAsking : ''}`} id={`group-${x.id}`} aria-labelledby={`${id}-n`}>
      <div className={p.top}>
        <h2 id={`${id}-n`}>{x.name}</h2>
        {x.status !== 'active' && <span className={`${p.chip} ${p.chipBad}`}>{x.status === 'suspended' ? 'Paused' : 'Closed'}</span>}
        {x.charging === 'waiting' && <span className={`${p.chip} ${p.chipWarn}`}>Asking for a price</span>}
      </div>
      {x.is_wmt || x.owner
        ? <p className={s.itemLine}>{x.is_wmt ? 'WMT itself' : `${x.owner!.first_name ?? 'No name yet'} · ${x.owner!.email}`}</p>
        : <p className={p.noOwner}>No owner: nobody is in charge of this group</p>}
      <dl className={p.facts}>
        <div><dt>Members</dt><dd>{x.members.toLocaleString('en-GB')}</dd></div>
        <div><dt>Ticked this week</dt><dd>{x.active_week.toLocaleString('en-GB')}</dd></div>
        <div><dt>Started</dt><dd>{day(x.created_at)}</dd></div>
        {x.plan && <div><dt>Plan with WMT</dt><dd>{planWords(x.plan)}</dd></div>}
      </dl>
      <p className={s.itemLine}>{price}</p>
      {/* N-129: why it's paused or closed on its own line, in red; other changes stay quiet. */}
      {x.last && <p className={x.status !== 'active' ? p.why : s.itemLine}><Fold>{LAST[x.last.action] ?? 'Changed'} {day(x.last.at)}: {x.last.reason}</Fold></p>}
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
          <LongText grow id={`${id}-why`} className={s.input} value={reason} autoComplete="off" aria-invalid={Boolean(problem)} aria-describedby={problem ? `${id}-why-e` : undefined} onChange={(e) => setReason(e.target.value)} />
          <FieldError id={`${id}-why-e`}>{problem}</FieldError>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <div className={p.acts}>
            <Button type="submit" disabled={busy || overLong(reason) > 0}>{busy ? 'Working…' : says(doing, x).go}</Button>
            <TextButton disabled={busy} onClick={() => setDoing(null)}>Not now</TextButton>
          </div>
        </form>
      )}
    </li>
  );
}
