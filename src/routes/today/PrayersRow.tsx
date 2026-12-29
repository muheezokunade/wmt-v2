import { useEffect, useRef, useState } from 'react';
import s from './PrayersRow.module.css';

export type PrayerRowTask = { id: string; key: string; title: string; spoken: string; when: string; done: boolean };

/** How long after the fifth tick the group folds, so a second tap never lands on what moved up (Today's own guard). */
const FOLD_AFTER_MS = 1500;
const cap = (key: string) => `${key.charAt(0).toUpperCase()}${key.slice(1)}`;

/**
 * PRAYERS-APART: Today's five prayers, apart from her own actions. Each tile is a tap target of at least 44 px, read out
 * as "Asr, 4:19pm, not ticked" (on a Friday the tile says "Jumu'ah" and is read as "Jumu'ah or Dhuhr"). On excused days
 * they're "Remember Allaah", with no count. With all five ticked the group folds to one line, like the done row.
 * PAUSED-TODAY: while ticking is paused they stay, as today's prayer times: a plain list, nothing to tick and no count.
 */
export function PrayersRow({ tasks, remember, inactive, paused, onTick }: {
  tasks: PrayerRowTask[];
  remember: boolean;
  inactive: boolean;
  paused?: boolean;
  onTick: (id: string, done: boolean) => void;
}) {
  const done = tasks.filter((t) => t.done).length;
  const allDone = tasks.length > 0 && done === tasks.length;
  const [folded, setFolded] = useState(allDone);
  const [shown, setShown] = useState(false);
  const wasDone = useRef(allDone);
  useEffect(() => {
    if (allDone === wasDone.current) return;
    wasDone.current = allDone;
    if (!allDone) { setFolded(false); setShown(false); return; }
    const timer = window.setTimeout(() => setFolded(true), FOLD_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [allDone]);
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const label = remember ? 'Remember Allaah' : 'Prayers';

  const tiles = (
    <div className={s.row}>
      {tasks.map((t) => {
        const time = t.when === 'Salah' ? '' : t.when;
        const name = remember ? `Remember Allaah, ${cap(t.key)} time` : t.spoken;
        return (
          <button key={t.id} type="button" role="checkbox" aria-checked={t.done} data-task={t.id} className={s.prayer}
            aria-label={`${name}${time ? `, ${time}` : ''}, ${t.done ? 'ticked' : 'not ticked'}`}
            aria-disabled={inactive || undefined}
            onClick={() => { if (!inactive) onTick(t.id, t.done); }}>
            <span className={`${s.check} ${t.done ? s.on : ''}`} aria-hidden="true">
              {t.done && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
            </span>
            <span className={s.label} aria-hidden="true">{remember ? cap(t.key) : t.title}</span>
            {time && <span className={s.time} aria-hidden="true">{time}</span>}
          </button>
        );
      })}
    </div>
  );

  if (paused) {
    return (
      <section className={`${s.group} ${s.wrap}`} aria-label={label}>
        <div className={s.head}>
          <span className={s.title}>
            <span className={s.name}>{label}</span>
            <span className={s.sub}>{tasks.some((t) => t.when !== 'Salah') ? 'Today’s times' : 'All five, every day'}</span>
          </span>
        </div>
        <ul className={s.row}>
          {tasks.map((t) => (
            <li key={t.id} className={`${s.prayer} ${s.timeOnly}`}>
              <span className={s.label}>{remember ? cap(t.key) : t.title}</span>
              {t.when !== 'Salah' && <span className={s.time}>{t.when}</span>}
              {t.done && <span className={s.wasTicked}>ticked</span>}
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (folded && allDone) {
    return (
      <section className={`${s.group} ${s.foldedGroup}`} aria-label={label}>
        <button type="button" className={s.fold} aria-expanded={shown} onClick={() => setShown((v) => !v)}>
          <span className={s.foldMark} aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <span className={s.foldText}><b>{tasks.length} prayers done</b></span>
          <span className={s.foldShow}>{shown ? 'Hide' : 'Show'}
            <svg className={`${s.chev} ${shown ? s.chevOpen : ''}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </span>
        </button>
        {shown && <div className={s.foldTiles}>{tiles}</div>}
      </section>
    );
  }

  return (
    <section className={`${s.group} ${s.wrap}`} aria-label={label}>
      <div className={s.head}>
        <span className={s.title}>
          <span className={s.name}>{label}</span>
          {!remember && <span className={s.sub}>{done} of {tasks.length} · all five, every day</span>}
        </span>
        {!remember && (
          <svg className={s.ring} width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" className={s.track} />
            <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" strokeLinecap="round" className={s.fill}
              pathLength={100} strokeDasharray={`${pct} 100`} transform="rotate(-90 20 20)" />
            {allDone && <path d="M13 20.5l4.5 4.5L27 15.5" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={s.fill} />}
          </svg>
        )}
      </div>
      {tiles}
    </section>
  );
}
