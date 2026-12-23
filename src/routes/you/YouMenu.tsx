import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { GearIcon } from '../../components/ui/icons';
import type { Fact } from '../../lib/youFacts';
import s from './YouMenu.module.css';

/** YOU-LOOK: the line icons on You, drawn at 20px. */
const ICONS = {
  coins: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /></>,
  card: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18M7 15h3" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  invite: <><circle cx="10" cy="9" r="3.5" /><path d="M3 20a7 7 0 0 1 14 0M19.5 7v6M16.5 10h6" /></>,
  bars: <path d="M5 20V11M12 20V4M19 20v-6" />,
  medal: <><circle cx="12" cy="15" r="5" /><path d="M8.5 3.5L12 10l3.5-6.5" /></>,
  video: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10.5l5-3v9l-5-3z" /></>,
  group: <><circle cx="8" cy="9" r="3" /><circle cx="16.5" cy="10" r="2.5" /><path d="M2.5 19a5.5 5.5 0 0 1 11 0M14.5 15.2A4.5 4.5 0 0 1 21.5 19" /></>,
  person: <><circle cx="12" cy="9" r="3.5" /><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" /></>,
  leave: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
  shield: <path d="M12 3.5l7 2.5v5.5c0 4.4-2.9 7.6-7 9-4.1-1.4-7-4.6-7-9V6z" />,
  next: <path d="M9 6l6 6-6 6" />,
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** A short group of rows under its own label. */
export function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className={s.groupTitle}>{title}</h2>
      <div className={s.card}>{children}</div>
    </section>
  );
}

/** An icon, a title, and one line that leads with the live fact ("40 coins · shop and history"). */
export function MenuRow({ icon, title, to, fact, rest, due, count }: { icon: IconName | 'gear'; title: string; to: string; count?: number } & Fact) {
  return (
    <Link to={to} className={s.row}>
      <span className={s.icon}>{icon === 'gear' ? <GearIcon width={20} height={20} /> : <Icon name={icon} />}</span>
      <span className={s.words}>
        <span className={s.title}>{title}</span>
        <span className={s.line}>{fact && <><b className={due ? s.due : undefined}>{fact}</b>{' · '}</>}{rest}</span>
      </span>
      {count ? <span className={s.count}><span aria-hidden="true">{count > 99 ? '99+' : count}</span><span className={s.said}> {count} waiting</span></span> : null}
      <span className={s.next}><Icon name="next" /></span>
    </Link>
  );
}
