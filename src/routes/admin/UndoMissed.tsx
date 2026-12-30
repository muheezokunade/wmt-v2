import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Row, ScreenSkeleton, Sheet, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { queueKey } from '../../lib/adminMissed';
import { MIN_UNDO_REASON, shortDay, undoMessage, undoMissedDay, undoMissedKey, undoneWords, useMissedDays, whyMissed, type MissedDay } from '../../lib/undoMissed';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './Admin.module.css';
import u from './UndoMissed.module.css';

const PAGE = 20;

function UndoSheet({ item, onClose, onDone }: { item: MissedDay; onClose: () => void; onDone: (words: string) => void }) {
  const space = useSpace();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = item.member.first_name ?? 'The member';
  const left = MIN_UNDO_REASON - reason.trim().length;

  async function undo() {
    setBusy(true);
    setError(null);
    try {
      const result = await undoMissedDay(space.id, item.member.id, item.day, reason);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: undoMissedKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: queueKey(space.id) }),
      ]);
      onDone(undoneWords(result));
    } catch (err) {
      setError(undoMessage(err));
      setBusy(false);
    }
  }

  return (
    <Sheet title="Undo this missed day?" onClose={onClose} closeLabel="Keep it as missed">
      <p className={u.who}>{name} · {shortDay(item.day)}</p>
      <p className={s.itemLine}>{whyMissed(item)}</p>
      {item.blocked && (
        <p className={u.hint}>If the mistake was an earlier missed day, undo that one instead. This day is then undone with it.</p>
      )}
      <ul className={u.list}>
        <li>The day stops counting as missed, and the streak is kept.</li>
        <li>The voice notes and donation it asked for are cancelled, the buddy&apos;s too. Coins spent to clear them come back.</li>
        <li>Later days missed only because of this one are undone as well.</li>
        <li>It earns no coins or XP. {name} is told, and this can&apos;t be put back.</li>
      </ul>
      <label className={s.label} htmlFor="undo-reason">Why was it wrong?</label>
      <LongText id="undo-reason" className={s.textarea} value={reason} aria-describedby="undo-reason-help" onChange={(e) => setReason(e.target.value)} />
      <p id="undo-reason-help" className={s.itemLine}>
        Only admins see it, and it goes in the audit log{reason.trim() && left > 0 ? ` (${left} more ${left === 1 ? 'character' : 'characters'})` : ''}.
      </p>
      <div className={s.sheetFoot} data-foot>
        {error && <p className={s.errors} role="alert">{error}</p>}
        <Button block disabled={busy || left > 0 || overLong(reason) > 0} onClick={() => void undo()}>{busy ? 'Undoing…' : 'Undo the missed day'}</Button>
      </div>
    </Sheet>
  );
}

/**
 * /admin/missed-days/undo (UNDO-MISS): the missed days of the last 31 days. An admin picks one that was wrong, says why,
 * and it stops counting, with any later day it alone had blocked. Your own is another admin's to undo.
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const days = useMissedDays(space.id, allowed);
  const [search, setSearch] = useState('');
  const [pages, setPages] = useState(1);
  const [chosen, setChosen] = useState<MissedDay | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!allowed) {
    return (
      <>
        <SubHeader title="Undo a missed day" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the group&apos;s owner and admins can undo a missed day.</p>
      </>
    );
  }

  const find = search.trim().toLowerCase();
  const missed = (days.data?.missed ?? []).filter((d) => (d.member.first_name ?? '').toLowerCase().includes(find));
  const undone = days.data?.undone ?? [];
  const shown = missed.slice(0, pages * PAGE);

  return (
    <>
      <SubHeader title="Undo a missed day" subline="For a day that wrongly counted as missed" backTo="/admin/missed-days" />
      <div className={s.body}>
        <p className={s.itemLine}>For a mistake, such as ticks that didn&apos;t save. For a day that was really missed, the buddy asks for a pardon.</p>
        {notice && <p className={s.summary} role="status">{notice}</p>}
        {days.isLoading ? <ScreenSkeleton label="Loading missed days" hero={false} rows={6} /> : days.isError ? (
          <>
            <p className={s.errors} role="alert">We couldn&apos;t load the missed days. Check your connection and try again.</p>
            <Button variant="secondary" onClick={() => void days.refetch()}>Try again</Button>
          </>
        ) : (
          <>
            <label className={s.label} htmlFor="undo-find">Find a member</label>
            <input id="undo-find" className={s.input} value={search} autoComplete="off" onChange={(e) => { setSearch(e.target.value); setPages(1); }} />
            <div className={s.sectionHead}><h2>Missed in the last 31 days ({missed.length})</h2></div>
            {missed.length === 0 && <p className={s.empty}>{find ? 'No missed days for that name.' : 'No missed days in the last 31 days.'}</p>}
            {shown.length > 0 && <div className={s.lookGroup}>{shown.map((d) => {
              const key = `${d.member.id}:${d.day}`;
              const title = `${d.member.first_name ?? 'A member'} · ${shortDay(d.day)}`;
              if (d.own) return <Row key={key} title={title} subline={`${whyMissed(d)} · yours: another admin can undo it`} />;
              if (d.pardon_open) return <Row key={key} title={title} subline={`${whyMissed(d)} · the pardon panel is voting on it`} />;
              return <Row key={key} title={title} subline={whyMissed(d)} onClick={() => { setNotice(null); setChosen(d); }} />;
            })}</div>}
            {missed.length > shown.length && (
              <Button variant="secondary" block onClick={() => setPages((n) => n + 1)}>Show {Math.min(PAGE, missed.length - shown.length)} more of {missed.length - shown.length}</Button>
            )}
            {undone.length > 0 && (
              <>
                <div className={s.sectionHead}><h2>Undone lately</h2></div>
                <div className={s.lookGroup}>{undone.map((d) => (
                  <Row key={`${d.member.id}:${d.day}`} title={`${d.member.first_name ?? 'A member'} · ${shortDay(d.day)}`}
                    subline={<Fold>{`${d.followed ? 'Followed from another day · ' : ''}“${d.reason}” · ${d.by ?? 'an admin'}`}</Fold>} />
                ))}</div>
              </>
            )}
          </>
        )}
      </div>
      {chosen && <UndoSheet item={chosen} onClose={() => setChosen(null)} onDone={(words) => { setChosen(null); setNotice(words); window.scrollTo?.({ top: 0 }); }} />}
    </>
  );
}
