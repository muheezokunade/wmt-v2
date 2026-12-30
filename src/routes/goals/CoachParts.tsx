import { createContext, useContext, useState, type ReactNode, type Ref } from 'react';
import { CoachOrb } from '../../components/CoachOrb';
import { BackIcon, ChevronIcon } from '../../components/ui/icons';
import type { Action } from '../../lib/goals';
import { dayPart } from '../../lib/coachPlan';
import s from './Coach.module.css';

/** COACH-BUTTON: the sheet or window the coach is in. */
export const CoachFrame = createContext<{ shown: boolean; close: () => void; answered: () => void }>({ shown: true, close: () => undefined, answered: () => undefined });

/** The pieces its screens share. They load only when the coach is opened. */
const PATHS = {
  spark: <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 16.5v4M16.5 18.5h4" />,
  out: <path d="M4 12h12M11 7l5 5-5 5M20 4v16" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  pen: <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />,
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  about: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11.2v4.6M12 8v.2" /></>,
  goal: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /></>,
  past: <path d="M4.6 9a8 8 0 1 1-.6 4M4 4.5V9h4.5M12 8v4.5l3 2" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></>,
  dusk: <path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M5.5 9.5l1.6 1.6M18.5 9.5l-1.6 1.6M7 21h10" />,
  moon: <path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" />,
  salah: <path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M5.5 9.5l1.6 1.6M18.5 9.5l-1.6 1.6M7 21h10" />,
  quran: <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13" />,
  fitness: <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />,
  study: <path d="M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5" />,
  career: <><rect x="3.5" y="8" width="17" height="11.5" rx="2.5" /><path d="M9 8V5.5h6V8M3.5 13h17" /></>,
  business: <path d="M4 10v9.5h16V10M3 10l2-5.5h14L21 10M9.5 19.5V14h5v5.5M3 10h18" />,
  finances: <><circle cx="12" cy="12" r="8" /><path d="M12 8v8M9.5 10h5M9.5 14h5" /></>,
  family: <path d="M4 11l8-6.5 8 6.5v8.5H4zM10 19.5V14h4v5.5" />,
  sleep: <path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" />,
  character: <path d="M12 19.5S4 14.5 4 9.2A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 8 1.7c0 5.3-8 10.3-8 10.3z" />,
};
export type CoachIconName = keyof typeof PATHS;

export const CoachIcon = ({ name }: { name: CoachIconName }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{PATHS[name]}</svg>
);
export const areaIcon = (id: string): CoachIconName => (id in PATHS ? (id as CoachIconName) : 'goal');
export const partIcon = (action: Pick<Action, 'anchor' | 'at_time'>): CoachIconName => ({ day: 'sun', evening: 'dusk', night: 'moon', any: 'goal' } as const)[dayPart(action)];

/**
 * One screen of the coach: a header that stays, what scrolls, and a foot that stays. With `sky`, the photo stands behind the
 * header and the first words, and the header gets its own background once they scroll under it.
 */
export function Page({ title, onBack, onAbout, sky, foot, footRef, footClass, children }: {
  title: string; onBack?: () => void; onAbout?: () => void; sky?: ReactNode; foot?: ReactNode; footRef?: Ref<HTMLDivElement>; footClass?: string; children: ReactNode;
}) {
  const { close } = useContext(CoachFrame);
  const [moved, setMoved] = useState(false);
  return (
    <div className={`${s.look} ${s.page}`}>
      <header className={s.head} data-clear={(sky && !moved) || undefined}>
        {onBack ? <button type="button" className={s.round} aria-label="Back" onClick={onBack}><BackIcon /></button> : <CoachOrb size={36} />}
        <div className={s.headWords}><h1>{title}</h1><p>An AI, not a person. It can be wrong.</p></div>
        {onAbout && <button type="button" className={`${s.round} ${s.about}`} aria-label="About" onClick={onAbout}><CoachIcon name="about" /></button>}
        <button type="button" className={`${s.round} ${s.down}`} aria-label="Close the coach" onClick={close}><ChevronIcon size={20} /></button>
      </header>
      <div className={s.scroll} onScroll={(e) => setMoved(e.currentTarget.scrollTop > 12)}>
        {sky && <div className={s.sky}><div className={s.words}>{sky}</div></div>}
        <div className={s.body}>{children}</div>
      </div>
      {foot && <div ref={footRef} className={`${s.foot}${footClass ? ` ${footClass}` : ''}`} data-save-bar="">{foot}</div>}
    </div>
  );
}

export function Fact({ icon, title, children }: { icon: CoachIconName; title: string; children: ReactNode }) {
  return (
    <li className={s.fact}>
      <span className={s.icon}><CoachIcon name={icon} /></span>
      <div><strong>{title}</strong><span>{children}</span></div>
    </li>
  );
}

/** What the coach says: plain words on the page. Its face is beside them only while it's thinking. */
export function Bubble({ children, thinking = false }: { children: ReactNode; thinking?: boolean }) {
  return (
    <div className={s.reply}>
      {thinking && <CoachOrb size={30} rising />}
      <div className={s.bubble}><span className={s.hidden}>Coach: </span>{children}</div>
    </div>
  );
}
