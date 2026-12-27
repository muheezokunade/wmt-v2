import s from './PrayersRow.module.css';

export type PrayerRowTask = { id: string; key: string; title: string; when: string; done: boolean };

/**
 * PRAYERS-APART: Today's five prayers, apart from her own actions. Each is a tap target of at least 44 px, read out as
 * "Asr, 4:19pm, not ticked". On excused days they're "Remember Allaah", with no count (the server doesn't count them).
 */
export function PrayersRow({ tasks, remember, inactive, onTick }: {
  tasks: PrayerRowTask[];
  remember: boolean;
  inactive: boolean;
  onTick: (id: string, done: boolean) => void;
}) {
  const done = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return (
    <section className={`${s.group} ${s.wrap}`} aria-label={remember ? 'Remember Allaah' : 'Prayers'}>
      <div className={s.head}>
        <span className={s.title}>
          <span className={s.name}>{remember ? 'Remember Allaah' : 'Prayers'}</span>
          {!remember && <span className={s.sub}>{done} of {tasks.length} · all five, every day</span>}
        </span>
        {!remember && (
          <svg className={s.ring} width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" className={s.track} />
            <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" strokeLinecap="round" className={s.fill}
              pathLength={100} strokeDasharray={`${pct} 100`} transform="rotate(-90 20 20)" />
            {done === tasks.length && tasks.length > 0 && (
              <path d="M13 20.5l4.5 4.5L27 15.5" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={s.fill} />
            )}
          </svg>
        )}
      </div>
      <div className={s.row}>
        {tasks.map((t) => {
          const label = remember ? t.title.replace('Remember Allaah', '') || t.key : t.title;
          const time = t.when === 'Salah' ? '' : t.when;
          return (
            <button key={t.id} type="button" role="checkbox" aria-checked={t.done} data-task={t.id} className={s.prayer}
              aria-label={`${remember ? `Remember Allaah, ${t.key.charAt(0).toUpperCase()}${t.key.slice(1)} time` : t.title}${time ? `, ${time}` : ''}, ${t.done ? 'ticked' : 'not ticked'}`}
              aria-disabled={inactive || undefined}
              onClick={() => { if (!inactive) onTick(t.id, t.done); }}>
              <span className={`${s.check} ${t.done ? s.on : ''}`} aria-hidden="true">
                {t.done && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
              </span>
              <span className={s.label} aria-hidden="true">{remember ? `${t.key.charAt(0).toUpperCase()}${t.key.slice(1)}` : label}</span>
              {time && <span className={s.time} aria-hidden="true">{time}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
