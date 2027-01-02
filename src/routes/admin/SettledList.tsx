import { Button, TextButton } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import type { Settled, SettledHow } from '../../lib/adminMissed';
import { initials } from '../../lib/families';
import { formatDateTimeIn } from '../../lib/time';
import { useProfile } from '../../lib/you';
import { shortDay, whatOwed } from './missedWords';
import s from './Admin.module.css';

const PAGE = 20;
const HOW: Record<SettledHow, string> = { confirmed: 'Confirmed', cleared: 'Cleared by an admin', undone: 'Day undone', coins: 'Paid with coins' };

/** MISSED-TABS (Muheez, 2 Jan): what's confirmed, or cleared, newest first: who, which day, what, how and when. Only to read. */
export function SettledList({ lines, pages, onMore, empty, broken }: {
  lines: Settled[]; pages: number; onMore: () => void; /** Null while part of it is still being read. */ empty: string | null;
  /** The days undone couldn't be read: reads them again. */ broken?: (() => void) | undefined;
}) {
  // When an admin did it is on the admin's own clock.
  const zone = useProfile(useAuth().user?.id ?? null).data?.time_zone ?? 'Africa/Lagos';
  const shown = lines.slice(0, pages * PAGE);
  const left = lines.length - shown.length;
  return (
    <div className={s.settled}>
      {broken && <p className={s.errors} role="alert">The days undone couldn’t load. <TextButton onClick={broken}>Try again</TextButton></p>}
      {lines.length === 0 && !broken && empty && <p className={s.empty}>{empty}</p>}
      {shown.length > 0 && (
        <ul className={`${s.plainList} ${s.lookGroup}`}>
          {shown.map((l) => {
            // A buddy's note is for the member's missed day, and the note is from the buddy.
            const name = (l.item ? l.item.member.first_name : l.name) ?? 'A member';
            return (
              <li key={l.key} className={`${s.item} ${s.itemStill}`}>
                <span className={s.ini} aria-hidden="true">{initials(name)}</span>
                <span className={s.itemBody}>
                  <span className={s.itemName}>{name}</span>
                  <span className={`${s.settledLine} ${s.dotted}`}>{l.item && <><span>{whatOwed(l.item)}</span>{' '}</>}<span>{l.item ? 'missed ' : ''}{shortDay(l.day)}</span></span>
                  <span className={`${s.itemLine} ${s.settledWhen}`}>{HOW[l.how]} {formatDateTimeIn(new Date(l.at), zone)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {left > 0 && <Button variant="secondary" block onClick={onMore}>Show {Math.min(PAGE, left)} more of {left}</Button>}
    </div>
  );
}
