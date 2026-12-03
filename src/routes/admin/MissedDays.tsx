import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { itemState, queueKey, reviewItem, useMissedQueue, type QueueItem } from '../../lib/adminMissed';
import { initials } from '../../lib/families';
import { fileLink } from '../../lib/files';
import { naira } from '../../lib/missed';
import s from './Admin.module.css';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * /admin/missed-days (A-01; 07 C5, C21; canvas "Admin console · Missed days"): every item a missed
 * day opened, with its deadline in the member's own time. Play the voice note or open the proof,
 * then Confirm or Ask again (with a note). Both go to the audit log (D-05's review_miss_item).
 */
type Filter = 'all' | 'reflection_note' | 'buddy_note' | 'donation' | 'overdue';

const KIND: Record<QueueItem['kind'], string> = { reflection_note: 'Reflection voice note', buddy_note: 'Buddy voice note', donation: 'Donation' };
const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const clock = (at: string, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz }).format(new Date(at)).replace(' ', '');
const mmss = (sec: number | null) => (sec === null ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

function badge(item: QueueItem, now: number): { text: string; tone: 'bad' | 'ok' | '' } {
  const st = itemState(item, now);
  if (st === 'overdue') return { text: 'OVERDUE', tone: 'bad' };
  if (st === 'bailed') return { text: 'BAILED OUT', tone: '' };
  if (st === 'confirmed') return { text: 'CONFIRMED', tone: 'ok' };
  if (st === 'to_confirm') return { text: item.submitted_at && item.submitted_at > item.due_at ? 'LATE' : 'ON TIME', tone: 'ok' };
  const hours = Math.max(1, Math.round((Date.parse(item.due_at) - now) / 3_600_000));
  return { text: `DUE IN ${hours}H`, tone: '' };
}

function line(item: QueueItem): string {
  const tz = item.owner.time_zone;
  if (item.status === 'bailed_out') return `Cleared with ${item.kind === 'donation' ? 50 : 100} coins · nothing to confirm`;
  if (item.status === 'confirmed') return 'Confirmed';
  if (item.status === 'open') return item.note ? `Asked again: ${item.note}` : item.kind === 'donation' ? 'No proof yet' : 'Not recorded yet';
  if (item.kind === 'donation') return `Proof uploaded · sent ${clock(item.submitted_at ?? item.due_at, tz)}`;
  return `${mmss(item.file?.duration_seconds ?? null)} recorded · sent ${clock(item.submitted_at ?? item.due_at, tz)}`;
}

export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const queue = useMissedQueue(space.id);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const now = Date.now();

  const items = useMemo(() => queue.data?.items ?? [], [queue.data]);
  const shown = items.filter((i) =>
    filter === 'all' ? true : filter === 'overdue' ? itemState(i, now) === 'overdue' : i.kind === filter,
  );
  const current = items.find((i) => i.id === selected) ?? shown.find((i) => i.status === 'submitted') ?? null;

  useEffect(() => {
    setLink(null);
    setNote('');
    if (current?.file_id && current.status === 'submitted') {
      fileLink(current.file_id).then(setLink).catch(() => setLink(null));
    }
  }, [current?.id, current?.file_id, current?.status]);

  if (space.role !== 'owner' && space.role !== 'admin') {
    return (
      <>
        <SubHeader title="Missed days" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the Space owner and admins can confirm missed-day items.
        </p>
      </>
    );
  }

  const toConfirm = items.filter((i) => i.status === 'submitted');
  const overdue = items.filter((i) => itemState(i, now) === 'overdue');
  const bailed = items.filter((i) => i.status === 'bailed_out');
  const count = (k: QueueItem['kind']) => toConfirm.filter((i) => i.kind === k).length;

  async function review(accept: boolean) {
    if (!current) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await reviewItem(current.id, accept, accept ? undefined : note);
      await queryClient.invalidateQueries({ queryKey: queueKey(space.id) });
      setNotice(accept ? `Confirmed ${current.owner.first_name ?? 'the member'}'s ${KIND[current.kind].toLowerCase()}.` : 'Asked again. They can see your note.');
      setSelected(null);
    } catch (err) {
      setError(err instanceof Error && err.message.includes('not_submitted') ? 'That item has changed. Refresh and look again.' : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const FILTERS: Array<[Filter, string]> = [
    ['all', `All ${items.length}`],
    ['reflection_note', `Voice notes ${items.filter((i) => i.kind === 'reflection_note').length}`],
    ['buddy_note', `Buddy notes ${items.filter((i) => i.kind === 'buddy_note').length}`],
    ['donation', `Donations ${items.filter((i) => i.kind === 'donation').length}`],
    ['overdue', `Overdue ${overdue.length}`],
  ];

  return (
    <>
      <SubHeader title="Missed days" subline="Every item a missed day opened, with its deadline in the member's own time" backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        <div className={s.tiles}>
          <div className={s.tile}>
            <div className={s.tileLabel}>TO CONFIRM</div>
            <div className={s.tileNum}>{toConfirm.length}</div>
            <div className={s.tileLine}>
              {plural(count('reflection_note'), 'voice note')} · {plural(count('buddy_note'), 'buddy note')} · {plural(count('donation'), 'donation')}
            </div>
          </div>
          <div className={s.tile}>
            <div className={s.tileLabel}>OVERDUE</div>
            <div className={s.tileNum}>{overdue.length}</div>
            <div className={s.tileLine}>ticking blocked for these members</div>
          </div>
          <div className={s.tile}>
            <div className={s.tileLabel}>BLOCKED 3 DAYS RUNNING</div>
            <div className={s.tileNum}>{queue.data?.blocked3.length ?? 0}</div>
            <div className={s.tileLine}>
              {(queue.data?.blocked3 ?? []).map((b) => b.first_name ?? 'A member').join(', ') || 'Nobody'}
              {(queue.data?.blocked3.length ?? 0) > 0 ? ' · contact them today (DEC-21)' : ''}
            </div>
          </div>
          <div className={s.tile}>
            <div className={s.tileLabel}>BAILED OUT THIS WEEK</div>
            <div className={s.tileNum}>{bailed.length}</div>
            <div className={s.tileLine}>100 coins for a voice note, 50 for a donation</div>
          </div>
        </div>

        <div className={s.filters} role="group" aria-label="Show">
          {FILTERS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} className={`${s.filter} ${filter === id ? s.filterOn : ''}`} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>

        {notice && (
          <p className={s.summary} role="status">
            {notice}
          </p>
        )}

        <div className={s.split}>
          <div>
            {queue.isLoading && <p className={s.empty}>Loading…</p>}
            {!queue.isLoading && shown.length === 0 && <p className={s.empty}>Nothing here. Every missed day is dealt with.</p>}
            {shown.map((i) => {
              const b = badge(i, now);
              return (
                <button key={i.id} type="button" className={`${s.item} ${current?.id === i.id ? s.itemOn : ''}`} onClick={() => setSelected(i.id)}>
                  <span className={s.ini} aria-hidden="true">
                    {initials(i.owner.first_name)}
                  </span>
                  <span className={s.itemBody}>
                    <span className={s.itemName}>{i.owner.first_name ?? 'A member'}</span>
                    <span className={s.itemLine} style={{ display: 'block' }}>
                      {i.kind === 'buddy_note' ? `Buddy voice note for ${i.member.first_name ?? 'their buddy'}` : i.kind === 'donation' ? `Donation ${naira(i.amount_kobo ?? 0)}` : KIND[i.kind]} · missed{' '}
                      {shortDay(i.day)}
                    </span>
                    <span className={s.itemLine} style={{ display: 'block' }}>
                      {line(i)}
                    </span>
                  </span>
                  <span className={`${s.badge} ${b.tone === 'bad' ? s.badgeBad : b.tone === 'ok' ? s.badgeOk : ''}`}>{b.text}</span>
                </button>
              );
            })}
          </div>

          {current && current.status === 'submitted' && (
            <section className={s.detail} aria-label="Item to confirm">
              <div className={s.detailLabel}>
                {KIND[current.kind].toUpperCase()} · {(current.owner.first_name ?? 'A MEMBER').toUpperCase()}
              </div>
              <h2 className={s.detailTitle}>
                Missed {shortDay(current.day)}
                {current.pct !== null ? ` · ${current.pct}%` : ''}
              </h2>
              <p className={s.detailLine}>
                Due {clock(current.due_at, current.owner.time_zone)} {shortDay(current.due_at.slice(0, 10))}, their time ({current.owner.time_zone}) · sent{' '}
                {clock(current.submitted_at ?? current.due_at, current.owner.time_zone)}
                {current.min_seconds ? ` · needs at least ${Math.round(current.min_seconds / 60)} minutes` : ''}
              </p>
              {current.kind !== 'donation' ? (
                link ? (
                  <audio className={s.audio} controls src={link} aria-label="The voice note" />
                ) : (
                  <p className={s.detailLine}>Loading the voice note…</p>
                )
              ) : link ? (
                current.file?.mime === 'application/pdf' ? (
                  <p className={s.detailLine}>
                    <a href={link} target="_blank" rel="noreferrer">
                      Open the proof (PDF)
                    </a>
                  </p>
                ) : (
                  <img className={s.proofImg} src={link} alt="The donation proof" />
                )
              ) : (
                <p className={s.detailLine}>Loading the proof…</p>
              )}
              {current.kind === 'donation' && (
                <p className={s.detailLine}>{naira(current.amount_kobo ?? 0)} to a charity of their choice · the proof is deleted 90 days after you confirm.</p>
              )}
              <label className={s.label} htmlFor="ask-note">
                Note to {current.owner.first_name ?? 'the member'} (shown if you ask again)
              </label>
              <textarea id="ask-note" className={s.textarea} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className={s.row2}>
                <Button disabled={busy} onClick={() => void review(true)}>
                  Confirm {current.kind === 'donation' ? 'donation' : 'voice note'}
                </Button>
                <Button variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => void review(false)}>
                  Ask again
                </Button>
              </div>
              <p className={s.detailLine}>
                Confirming clears it and unblocks ticking if nothing else is overdue. Ask again keeps it open and tells the member why. Both go to the
                audit log with your name.
              </p>
              {error && (
                <p className={s.errors} role="alert">
                  {error}
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
