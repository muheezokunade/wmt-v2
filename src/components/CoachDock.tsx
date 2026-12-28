import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeUpdate, updateOffered } from '../app/appUpdate';
import { Again, quietLazy, type Late } from '../app/quietLazy';
import { useOffline } from '../app/useOffline';
import { useAuth } from '../lib/auth';
import { useCoachOffered } from '../lib/coach';
import { useCoachPanel } from '../lib/coachPanel';
import { CoachOrb } from './CoachOrb';
import { Button } from './ui';
import { useAboveTabBar } from './ui/useAboveTabBar';
import s from './CoachDock.module.css';

const CoachPanel = quietLazy(() => import('../routes/goals/CoachPanel').then((m) => m.CoachPanel), NotYet);
function NotYet({ failed, again, onClose }: Late & { onClose: () => void }) {
  if (!failed) return null;
  return <div className={s.late} role="alert"><p>We couldn’t open the coach. Check your connection.</p><div><Again again={again} /><Button variant="secondary" onClick={onClose}>Close</Button></div></div>;
}

/** Where they're filling something in, reading Qur'an or running the group: a page's own bar or main button is at the foot there. */
const NOT_HERE = /^\/(?:admin|welcome|today\/.+|goals\/(?:new|wrapped|[^/]+\/(?:edit|change))|grow\/quran\/(?:read|focus|memorise|revision|check)|community\/(?:new|post|family|moderation)|you\/(?:delete|grace\/.+))(?:\/|$)/;

const MET = 'wmt.coach.met';
const SIDE = 'wmt.coach.side';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* this visit only */ } };

/** Mounted with the tab bar already there, so it can stand on it. */
function TheButton({ side, hidden, named, news, label, onOpen }: { side: 'left' | 'right'; hidden: boolean; named: boolean; news: boolean; label: string; onOpen: () => void }) {
  const { pathname } = useLocation();
  const [tucked, setTucked] = useState(false);
  const update = useSyncExternalStore(subscribeUpdate, updateOffered, () => false);
  const button = useRef<HTMLButtonElement>(null);
  useAboveTabBar(button);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const now = window.scrollY;
      if (Math.abs(now - last) < 8) return;
      setTucked(now > last && now > 60);
      last = now;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => setTucked(false), [pathname]);
  return (
    <button ref={button} type="button" className={s.button} data-coach-button="" data-side={side} data-raised={update || undefined} data-tucked={(tucked && !news) || undefined} hidden={hidden}
      aria-label={label} aria-haspopup="dialog" onClick={onOpen}>
      <CoachOrb size={46} />
      {named && <span className={s.name}>Plan with me</span>}
      {news && <span className={s.news} />}
    </button>
  );
}

/**
 * COACH-BUTTON (Muheez, 28 Dec): the coach is one tap away on every page. Its button stands at the foot of the screen and
 * tucks itself in while they scroll down. Nothing at all while the coach is off, full, unread or broken.
 */
export function CoachDock() {
  const coach = useCoachOffered(useAuth().user?.id ?? null);
  // With no connection the offline bar has that place, and the coach couldn't answer.
  const offline = useOffline();
  const { ask, open, close } = useCoachPanel();
  const { pathname } = useLocation();
  const [met, setMet] = useState(() => read(MET) !== null);
  const [side, setSide] = useState<'left' | 'right'>(() => (read(SIDE) === 'left' ? 'left' : 'right'));
  // Once opened it stays, put away, so an answer on its way still arrives.
  const [used, setUsed] = useState(false);
  const [news, setNews] = useState(false);
  const shown = Boolean(ask);

  if (shown && !used) setUsed(true);
  if (shown && news) setNews(false);
  useEffect(() => { if (shown) { setMet(true); keep(MET, '1'); } }, [shown]);

  const offered = coach.offered && !offline && !NOT_HERE.test(pathname);
  const name = coach.started ? 'Carry on with the coach' : 'Plan with me';
  return (
    <>
      {offered && (
        <TheButton side={side} hidden={shown} named={!met} news={news} label={news ? 'The coach has answered' : name} onOpen={() => open()} />
      )}
      {used && (
        <CoachPanel ask={ask} onClose={close} onAnswer={() => setNews(true)}
          side={side} onSide={() => { const other = side === 'right' ? 'left' : 'right'; setSide(other); keep(SIDE, other); }} />
      )}
    </>
  );
}
