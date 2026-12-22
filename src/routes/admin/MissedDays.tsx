import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, LoadError, Row, ScreenSkeleton, Skeleton, SubHeader, VoiceNotePlayer } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { groupQueue, isOwnItem, itemState, namesOnce, queueKey, reviewErrorMessage, reviewItem, useMissedQueue, type QueueItem } from '../../lib/adminMissed';
import { initials } from '../../lib/families';
import { fileLink } from '../../lib/files';
import { naira } from '../../lib/missed';
import s from './Admin.module.css';
import { formatDateTimeIn, formatTimeIn, zoneName } from '../../lib/time';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * /admin/missed-days (A-01; 07 C5, C21; canvas "Admin console · Missed days"): every item a missed
 * day opened, with its deadline in the member's own time. Play the voice note or open the proof,
 * then Confirm or Ask again (with a note). Both go to the audit log (D-05's review_miss_item).
 */
type Filter = 'to_confirm' | 'all' | 'reflection_note' | 'buddy_note' | 'donation' | 'overdue';

// #27, 12 Dec (Reviewer): grouped by member and missed day, most urgent first, 20 groups a page.
const PAGE = 20;

const KIND: Record<QueueItem['kind'], string> = { reflection_note: 'Reflection voice note', buddy_note: 'Buddy voice note', donation: 'Donation' };
const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const clock = (at: string, tz: string) => formatTimeIn(new Date(at), tz);
const mmss = (sec: number | null) => (sec === null ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

function badge(item: QueueItem, now: number): { text: string; tone: 'bad' | 'ok' | '' } {
  const st = itemState(item, now);
  if (st === 'overdue') return { text: 'OVERDUE', tone: 'bad' };
  if (st === 'bailed') return { text: 'BAILED OUT', tone: '' };
  if (st === 'confirmed') return { text: 'CONFIRMED', tone: 'ok' };
  if (st === 'to_confirm') return { text: item.submitted_at && Date.parse(item.submitted_at) > Date.parse(item.due_at) ? 'LATE' : 'ON TIME', tone: 'ok' };
  const hours = Math.max(1, Math.round((Date.parse(item.due_at) - now) / 3_600_000));
  return { text: `DUE IN ${hours}H`, tone: '' };
}

function line(item: QueueItem): string {
  const tz = item.owner.time_zone;
  if (item.status === 'bailed_out') return `Cleared with ${item.kind === 'donation' ? 50 : 100} coins · nothing to confirm`;
  if (item.status === 'confirmed') return 'Confirmed';
  if (item.status === 'open') return item.note ? `Asked again: ${item.note}` : item.kind === 'donation' ? 'No proof yet' : 'Not recorded yet';
  if (item.kind === 'donation') return `Proof uploaded · sent ${clock(item.submitted_at ?? item.due_at, tz)}`;
  if (item.submitted_via === 'whatsapp') return `Sent on WhatsApp: check the group · ${clock(item.submitted_at ?? item.due_at, tz)}`;
  // The member can delete her note, and an admin can remove it, from Community → Voice notes.
  if (!item.file_id) return `Voice note deleted · sent ${clock(item.submitted_at ?? item.due_at, tz)}`;
  return `${mmss(item.file?.duration_seconds ?? null)} recorded · sent ${clock(item.submitted_at ?? item.due_at, tz)}`;
}

export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const queue = useMissedQueue(space.id);
  const [chosen, setChosen] = useState<Filter | null>(null);
  const [pages, setPages] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const now = Date.now();

  const items = useMemo(() => queue.data?.items ?? [], [queue.data]);
  const filter: Filter = chosen ?? (items.some((i) => i.status === 'submitted') ? 'to_confirm' : 'all');
  const shown = items.filter((i) =>
    filter === 'all' ? true : filter === 'to_confirm' ? i.status === 'submitted' : filter === 'overdue' ? itemState(i, now) === 'overdue' : i.kind === filter,
  );
  const groups = groupQueue(shown, now);
  const visible = groups.slice(0, pages * PAGE);
  const current = items.find((i) => i.id === selected) ?? visible.flatMap((g) => g.items).find((i) => i.status === 'submitted') ?? null;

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
          Only the group owner and admins can confirm missed-day items.
        </p>
      </>
    );
  }

  // Never "0 to confirm" and "Every missed day is dealt with" when the queue couldn't be read.
  if (notLoaded(queue)) {
    return (
      <>
        <SubHeader title="Missed days" backTo="/you" />
        <div className={s.body}><LoadError what="the missed days" reads={[queue]} /></div>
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
      setNotice(accept ? `Confirmed ${current.owner.first_name ?? 'the member'}'s ${KIND[current.kind].toLowerCase()}.` : 'Asked again.');
      setSelected(null);
    } catch (err) {
      setError(reviewErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const FILTERS: Array<[Filter, string]> = [
    ['to_confirm', `To confirm ${toConfirm.length}`],
    ['overdue', `Overdue ${overdue.length}`],
    ['all', `All ${items.length}`],
    ['reflection_note', `Voice notes ${items.filter((i) => i.kind === 'reflection_note').length}`],
    ['buddy_note', `Buddy notes ${items.filter((i) => i.kind === 'buddy_note').length}`],
    ['donation', `Donations ${items.filter((i) => i.kind === 'donation').length}`],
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
              {namesOnce((queue.data?.blocked3 ?? []).map((b) => b.first_name)) || 'Nobody'}
              {(queue.data?.blocked3.length ?? 0) > 0 ? ' · contact them today' : ''}
            </div>
          </div>
          <div className={s.tile}>
            <div className={s.tileLabel}>BAILED OUT THIS WEEK</div>
            <div className={s.tileNum}>{bailed.length}</div>
            <div className={s.tileLine}>100 coins for a voice note, 50 for a donation</div>
          </div>
        </div>

        {/* UNDO-MISS: a day that wrongly counted, whatever its items say. */}
        <div style={{ marginTop: 16 }}><div className={s.lookGroup}><Row title="Undo a missed day" subline="For a day that wrongly counted, such as ticks that didn't save" to="/admin/missed-days/undo" /></div></div>

        <div className={s.filters} role="group" aria-label="Show">
          {FILTERS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} className={`${s.filter} ${filter === id ? s.filterOn : ''}`} onClick={() => { setChosen(id); setPages(1); }}>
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
          <div className={s.lookList}>
            {queue.isLoading && <ScreenSkeleton label="Loading the queue" hero={false} rows={6} />}
            {!queue.isLoading && shown.length === 0 && <p className={s.empty}>Nothing here. Every missed day is dealt with.</p>}
            {visible.map((g) => (
              <section key={g.key} className={s.group} aria-label={`${g.name}, missed ${shortDay(g.day)}`}>
                <h2 className={s.groupHead}>
                  <span className={s.ini} aria-hidden="true">
                    {initials(g.name)}
                  </span>
                  <span className={s.itemBody}>
                    <span className={s.itemName}>{g.name}</span>
                    <span className={s.itemLine} style={{ display: 'block' }}>
                      Missed {shortDay(g.day)}
                      {g.pct !== null ? ` · ${g.pct}%` : ''} · {plural(g.items.length, 'item')}
                    </span>
                  </span>
                </h2>
                {g.items.map((i) => {
                  const b = badge(i, now);
                  return (
                    <button key={i.id} type="button" className={`${s.item} ${s.groupItem} ${current?.id === i.id ? s.itemOn : ''}`} onClick={() => setSelected(i.id)}>
                      <span className={s.itemBody}>
                        <span className={s.itemName}>
                          {i.kind === 'buddy_note' ? `Buddy voice note from ${i.owner.first_name ?? 'their buddy'}` : i.kind === 'donation' ? `Donation ${naira(i.amount_kobo ?? 0)}` : KIND[i.kind]}
                        </span>
                        <span className={s.itemLine} style={{ display: 'block' }}>
                          {line(i)}
                        </span>
                      </span>
                      <span className={`${s.badge} ${b.tone === 'bad' ? s.badgeBad : b.tone === 'ok' ? s.badgeOk : ''}`}>{b.text}</span>
                    </button>
                  );
                })}
              </section>
            ))}
            {groups.length > visible.length && (
              <Button variant="secondary" block onClick={() => setPages((n) => n + 1)}>
                Show {Math.min(PAGE, groups.length - visible.length)} more of {groups.length - visible.length}
              </Button>
            )}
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
                Due {formatDateTimeIn(new Date(current.due_at), current.owner.time_zone)}, {zoneName(current.owner.time_zone)} · sent{' '}
                {clock(current.submitted_at ?? current.due_at, current.owner.time_zone)}
                {current.min_seconds ? ` · needs at least ${Math.round(current.min_seconds / 60)} minutes` : ''}
              </p>
              {current.submitted_via === 'whatsapp' ? (
                <p className={s.detailLine}>
                  <strong>Sent on WhatsApp: check the group.</strong> {current.owner.first_name ?? 'The member'} can&apos;t tick past the deadline until you confirm it. Confirm
                  before 11pm: a confirmation after a day has locked doesn&apos;t change that day.
                </p>
              ) : current.kind !== 'donation' ? (
                link ? (
                  <VoiceNotePlayer src={link} label="the voice note" />
                ) : (
                  <Skeleton width={220} height={56} />
                )
              ) : link ? (
                current.file?.mime === 'application/pdf' ? (
                  <p className={s.detailLine}>
                    <a className={s.link} href={link} target="_blank" rel="noreferrer">
                      Open the proof (PDF)
                    </a>
                  </p>
                ) : (
                  <img className={s.proofImg} src={link} alt="The donation proof" />
                )
              ) : (
                <Skeleton width="100%" height={240} />
              )}
              {current.kind === 'donation' && (
                <p className={s.detailLine}>{naira(current.amount_kobo ?? 0)} to a charity of their choice · the proof is deleted 90 days after you confirm.</p>
              )}
              {isOwnItem(current, userId) ? (
                // QA-1i: nobody confirms their own item (review_miss_item refuses it), so no buttons that can't work.
                <p className={s.detailLine} role="note">
                  <strong>This one is yours.</strong> Another admin confirms your own {current.kind === 'donation' ? 'donations' : current.kind === 'buddy_note' ? 'buddy notes' : 'voice notes'}.
                </p>
              ) : (
                <>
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
                </>
              )}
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
