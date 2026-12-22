import { SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { sleptOffDayName, useSleptOffUses } from '../../lib/sleptOff';
import s from './Admin.module.css';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }).format(new Date(iso));

/**
 * /admin/slept-off (D-21): every "I slept off" in the Space, newest first: who, the missed day it
 * reopened and when they used it. Each use is also in the audit log. Members get one a month.
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const uses = useSleptOffUses(space.id, allowed);

  if (!allowed) {
    return (
      <>
        <SubHeader title="I slept off" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the group owner and admins can see who used I slept off.
        </p>
      </>
    );
  }

  const list = uses.data ?? [];
  return (
    <>
      <SubHeader title="I slept off" subline="One a month: a missed day reopened to tick" backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        {uses.isPending && <p className={s.empty}>Loading…</p>}
        {uses.isError && <p className={s.empty}>Couldn&apos;t load the list. Check your connection.</p>}
        {!uses.isPending && !uses.isError && list.length === 0 && <p className={s.empty}>Nobody has used I slept off yet.</p>}
        <ul className={s.stack} style={{ listStyle: 'none', padding: 0 }}>
          {list.map((u) => (
            <li key={u.id} className={s.tile}>
              <p className={s.itemName}>
                {u.first_name ?? 'A member'} · {sleptOffDayName(u.day)}
              </p>
              <p className={s.itemLine}>Used {when(u.used_at)} · open until {when(u.open_until)}</p>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
