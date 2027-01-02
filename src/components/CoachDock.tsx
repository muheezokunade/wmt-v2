import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeUpdate, updateOffered } from '../app/appUpdate';
import { Again, quietLazy, type Late } from '../app/quietLazy';
import { useOffline } from '../app/useOffline';
import { useAuth } from '../lib/auth';
import { clearLift, keepOff } from '../lib/clearPlace';
import { useCoachButton, useCoachOffered } from '../lib/coach';
import { putAwayCoach, useCoachPanel } from '../lib/coachPanel';
import { CoachOrb } from './CoachOrb';
import { Button } from './ui';
import { useAboveTabBar } from './ui/useAboveTabBar';
import s from './CoachDock.module.css';

const CoachPanel = quietLazy(() => import('../routes/goals/CoachPanel').then((m) => m.CoachPanel), NotYet);
function NotYet({ failed, again, onClose }: Late & { onClose: () => void }) {
  if (!failed) return null;
  return <div className={s.late} role="alert"><p>We couldn’t open the coach. Check your connection.</p><div><Again again={again} /><Button variant="secondary" onClick={onClose}>Close</Button></div></div>;
}

/** Where they're filling something in, reading Qur'an or adhkaar, or running the group: a page's own bar or main button is at the foot there. */
const NOT_HERE = /^\/(?:admin|welcome|today\/.+|goals\/(?:new|wrapped|[^/]+\/(?:edit|change))|grow\/quran\/(?:read|focus|memorise|revision|check|tonight\/.+)|grow\/adhkaar\/(?!everyday\/?$).+|community\/(?:new|post|family|moderation)|you\/(?:delete|grace\/.+))(?:\/|$)/;

const MET = 'wmt.coach.met';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* this visit only */ } };

/** Everything on the page a finger may be aiming for. */
const TAPS = ':is(button, a[href], input, select, textarea, summary, label, [role="button"], [role="checkbox"], [role="switch"], [role="slider"], audio, video)';
/** Ticking is the one thing nobody may miss. */
const TICKS = ':is([role="checkbox"], [role="switch"], [role="radio"], input, label)';
/** One side for each page: the left on Today, where the ticks are on the right. */
const sideOf = (pathname: string) => (/\/today$/.test(pathname) ? 'left' : 'right');
type Place = { lift: number; named: boolean };

/** Where it can rest on the page as it is now. Its words are beside it only where they cover nothing at all. */
function findPlace(el: HTMLButtonElement, named: boolean, now: Place | null): Place | null {
  const main = document.getElementById('main');
  if (!main) return { lift: 0, named };
  const seen = (box: DOMRect) => box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
  const lifted = parseFloat(el.style.getPropertyValue('--lift')) || 0;
  const was = el.dataset.plain;
  const at = (words: boolean) => {
    if (words) delete el.dataset.plain; else el.dataset.plain = '';
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left: left - 2, right: right + 2, top: top + lifted - 2, bottom: bottom + lifted + 2 };
  };
  const taps = [...main.querySelectorAll<HTMLElement>(TAPS)].filter((t) => !t.checkVisibility || t.checkVisibility())
    .map((t) => ({ box: t.getBoundingClientRect(), tick: t.matches(TICKS) })).filter(({ box }) => seen(box));
  let found: Place | null = null;
  if (named) {
    const words: DOMRect[] = [];
    const range = document.createRange();
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (!texts.currentNode.nodeValue?.trim()) continue;
      range.selectNodeContents(texts.currentNode);
      words.push(...[...(range.getClientRects?.() ?? [])].filter(seen));
    }
    const lift = clearLift(at(true), [...taps.map(({ box }) => box), ...words], now?.named ? now.lift : null);
    if (lift !== null) found = { lift, named: true };
  }
  if (!found) {
    const lift = clearLift(at(false), keepOff(taps, main.getBoundingClientRect().width * 0.6), now && !now.named ? now.lift : null);
    if (lift !== null) found = { lift, named: false };
  }
  if (was === undefined) delete el.dataset.plain; else el.dataset.plain = was;
  return found;
}

/**
 * Mounted with the tab bar already there, so it can stand on it. While the page scrolls it's out of sight, and a tap goes to
 * the page; at rest it comes back in its own corner, clear of what they'd tap (lib/clearPlace.ts).
 */
function TheButton({ hidden, named, news, label, onOpen }: { hidden: boolean; named: boolean; news: boolean; label: string; onOpen: () => void }) {
  const { pathname } = useLocation();
  const update = useSyncExternalStore(subscribeUpdate, updateOffered, () => false);
  const button = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useAboveTabBar(button);
  useEffect(() => {
    if (hidden) return;
    let rest = 0;
    let frame = 0;
    let scrolling = false;
    const settle = (fresh: boolean) => setPlace((now) => {
      const next = button.current ? findPlace(button.current, named, fresh ? null : now) : null;
      return next && now && next.lift === now.lift && next.named === now.named ? now : next;
    });
    const onScroll = () => {
      scrolling = true;
      if (document.activeElement !== button.current) setPlace(null);
      window.clearTimeout(rest);
      rest = window.setTimeout(() => { scrolling = false; settle(true); }, 280);
    };
    // The page changed under it: a tick moved, a list opened, something came in.
    const onChange = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (!scrolling) settle(false); }); };
    settle(true);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onChange);
    const main = document.getElementById('main');
    const size = main && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onChange) : null;
    const parts = main ? new MutationObserver(onChange) : null;
    // The tab bar's height comes a moment after the button does.
    const bar = document.querySelector('[data-tab-bar]');
    if (bar) size?.observe(bar);
    if (main) { size?.observe(main); parts?.observe(main, { childList: true, subtree: true }); }
    return () => {
      window.clearTimeout(rest);
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onChange);
      size?.disconnect();
      parts?.disconnect();
    };
  }, [hidden, named, pathname, update]);
  return (
    <button ref={button} type="button" className={s.button} data-coach-button="" data-side={sideOf(pathname)} data-raised={update || undefined}
      data-away={!place || undefined} data-plain={place?.named ? undefined : ''} style={{ '--lift': `${place?.lift ?? 0}px` } as CSSProperties}
      hidden={hidden} aria-label={label} aria-haspopup="dialog" onClick={onOpen}>
      <CoachOrb size={46} />
      {named && <span className={s.name}>Plan with me</span>}
      {news && <span className={s.news} />}
    </button>
  );
}

/**
 * COACH-BUTTON (Muheez, 28 Dec): the coach is one tap away on every page. Its button stands at the foot of the screen, out
 * of the way of what they tap. Nothing at all while the coach is off, full, unread or broken, or once they've turned the
 * button off in Settings: then the coach still opens here, from Goals.
 */
export function CoachDock() {
  const userId = useAuth().user?.id;
  // Each person has their own, from the start: another account on this screen finds nothing of the last one's.
  return userId ? <Dock key={userId} userId={userId} /> : null;
}

function Dock({ userId }: { userId: string }) {
  // Gone with them when they sign out. (A moment later: React runs an effect twice while developing, and that's no sign-out.)
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; const putAway = putAwayCoach(); window.setTimeout(() => { if (!here.current) putAway(); }); };
  }, []);
  const coach = useCoachOffered(userId);
  const { off } = useCoachButton(userId, coach.offered);
  // With no connection the offline bar has that place, and the coach couldn't answer.
  const offline = useOffline();
  const { ask, open, close } = useCoachPanel();
  const { pathname } = useLocation();
  // Its words are beside it until they've opened it twice, where there's room.
  const [met, setMet] = useState(() => Number(read(MET)) || 0);
  // Once opened it stays, put away, so an answer on its way still arrives.
  const [used, setUsed] = useState(false);
  const [news, setNews] = useState(false);
  const shown = Boolean(ask);

  if (shown && !used) setUsed(true);
  if (shown && news) setNews(false);
  useEffect(() => { if (shown) setMet((times) => { keep(MET, String(times + 1)); return times + 1; }); }, [shown]);

  const offered = coach.offered && !off && !offline && !NOT_HERE.test(pathname);
  const name = coach.started ? 'Carry on with the coach' : 'Plan with me';
  return (
    <>
      {offered && (
        <TheButton hidden={shown} named={met < 2} news={news} label={news ? 'The coach has answered' : name} onOpen={() => open()} />
      )}
      {used && (
        <CoachPanel ask={ask} onClose={close} onAnswer={() => setNews(true)} />
      )}
    </>
  );
}
