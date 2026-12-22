import { SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { sleptOffDayName, sleptOffOutcome, useSleptOffUses, type SleptOffUse } from '../../lib/sleptOff';
import { formatDateTimeIn, formatTimeIn } from '../../lib/time';
import s from './Admin.module.css';

const sameDay = (a: string, b: string, timeZone: string) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone });
  return day.format(new Date(a)) === day.format(new Date(b));
};
const OUTCOME = {
  on_track: { text: 'Now on track', tone: s.chipGood },
  open: { text: 'Still open', tone: s.chipWarn },
  missed: { text: 'Still missed', tone: s.chipQuiet },
} as const;

/** P-45: one use: who, which day, when, and what came of it, on the member's own clock. */
function Use({ use }: { use: SleptOffUse }) {
  const outcome = sleptOffOutcome(use);
  const until = new Date(use.open_until);
  return (
    <li className={`${s.item} ${s.itemStill}`}>
      <span className={s.itemBody}>
        <span className={s.itemName}>{use.first_name ?? 'A member'} reopened <span style={{ whiteSpace: 'nowrap' }}>{sleptOffDayName(use.day)}</span></span>
        <span className={`${s.itemLine} ${s.dotted}`}>
          <span>Used {formatDateTimeIn(new Date(use.used_at), use.time_zone)}</span>{' '}
          <span>Open until {sameDay(use.used_at, use.open_until, use.time_zone) ? formatTimeIn(until, use.time_zone) : formatDateTimeIn(until, use.time_zone)}</span>
        </span>
      </span>
      {outcome && <span className={`${s.status} ${OUTCOME[outcome].tone}`}>{OUTCOME[outcome].text}</span>}
    </li>
  );
}

/**
 * /admin/slept-off (D-21): every "I slept off" in the Space, newest first: who, the missed day it
 * reopened, when they used it and what came of it. Each use is also in the audit log. Members get one a month.
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const uses = useSleptOffUses(space.id, allowed);

  if (!allowed) {
    return (
      <>
        <SubHeader title="Slept-off days" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the Space owner and admins can see who used I slept off.
        </p>
      </>
    );
  }

  const list = uses.data ?? [];
  return (
    <>
      <SubHeader title="Slept-off days" subline="Once a month a member can reopen a missed day they slept through." backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        {uses.isPending && <p className={s.empty}>Loading…</p>}
        {uses.isError && <p className={s.empty}>Couldn&apos;t load the list. Check your connection.</p>}
        {!uses.isPending && !uses.isError && list.length === 0 && <p className={s.empty}>Nobody has used it yet. When a member does, you&apos;ll see who, which day and when here. Nothing for you to approve.</p>}
        {list.length > 0 && <ul className={`${s.lookList} ${s.plainList}`}>{list.map((u) => <Use key={u.id} use={u} />)}</ul>}
      </div>
    </>
  );
}
