import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeUpdate, updateOffered } from '../app/appUpdate';
import { Again, quietLazy, type Late } from '../app/quietLazy';
import { useOffline } from '../app/useOffline';
import { useAuth } from '../lib/auth';
import { clearPlace, type Spot } from '../lib/clearPlace';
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
const WORDS_FOR = 8_000;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* this visit only */ } };

/** Everything on the page a finger may be aiming for. */
const TAPS = ':is(button, a[href], input, select, textarea, summary, label, [role="button"], [role="checkbox"], [role="switch"], [role="slider"], audio, video)';
type Place = Spot & { named: boolean };

/** Where it can rest on the page as it is now, with its words if there's room for them. */
function findPlace(el: HTMLButtonElement, named: boolean, now: Place | null): Place | null {
  const main = document.getElementById('main');
  if (!main) return { side: 'right', lift: 0, named };
  const lifted = parseFloat(el.style.getPropertyValue('--lift')) || 0;
  const was = { side: el.dataset.side, plain: el.dataset.plain };
  const taps = [...main.querySelectorAll<HTMLElement>(TAPS)].filter((t) => !t.checkVisibility || t.checkVisibility()).map((t) => t.getBoundingClientRect()).filter((r) => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight);
  const lines: DOMRect[] = [];
  const range = document.createRange();
  const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    if (!texts.currentNode.nodeValue?.trim()) continue;
    range.selectNodeContents(texts.currentNode);
    for (const line of range.getClientRects?.() ?? []) if (line.width > 0 && line.bottom > 0 && line.top < window.innerHeight) lines.push(line);
  }
  let found: Place | null = null;
  for (const words of named ? [true, false] : [false]) {
    if (words) delete el.dataset.plain; else el.dataset.plain = '';
    const at = (side: Spot['side']) => {
      el.dataset.side = side;
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { left: left - 2, right: right + 2, top: top + lifted - 2, bottom: bottom + lifted + 2 };
    };
    const spot = clearPlace({ left: at('left'), right: at('right') }, taps, main.getBoundingClientRect().width * 0.6, now?.named === words ? now : null, lines);
    if (spot) { found = { ...spot, named: words }; break; }
  }
  if (was.side) el.dataset.side = was.side; else delete el.dataset.side;
  if (was.plain === undefined) delete el.dataset.plain; else el.dataset.plain = was.plain;
  return found;
}

/**
 * Mounted with the tab bar already there, so it can stand on it. While the page scrolls it's out of sight, and a tap goes to
 * the page; at rest it comes back where it covers nothing they'd tap (lib/clearPlace.ts).
 */
function TheButton({ hidden, named, news, label, onOpen }: { hidden: boolean; named: boolean; news: boolean; label: string; onOpen: () => void }) {
  const { pathname } = useLocation();
  const update = useSyncExternalStore(subscribeUpdate, updateOffered, () => false);
  const button = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (!named || hidden || said) return;
    const wait = window.setTimeout(() => setSaid(true), WORDS_FOR);
    return () => window.clearTimeout(wait);
  }, [named, hidden, said]);
  const [place, setPlace] = useState<Place | null>(null);
  useAboveTabBar(button);
  useEffect(() => {
    if (hidden) return;
    let rest = 0;
    let frame = 0;
    let scrolling = false;
    const settle = (fresh: boolean) => setPlace((now) => {
      const next = button.current ? findPlace(button.current, named && !said && window.scrollY < 60, fresh ? null : now) : null;
      return next && now && next.side === now.side && next.lift === now.lift && next.named === now.named ? now : next;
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
  }, [hidden, named, said, pathname, update]);
  return (
    <button ref={button} type="button" className={s.button} data-coach-button="" data-side={place?.side ?? 'right'} data-raised={update || undefined}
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
 * of the way of what they tap. Nothing at all while the coach is off, full, unread or broken.
 */
export function CoachDock() {
  const coach = useCoachOffered(useAuth().user?.id ?? null);
  // With no connection the offline bar has that place, and the coach couldn't answer.
  const offline = useOffline();
  const { ask, open, close } = useCoachPanel();
  const { pathname } = useLocation();
  // Its words are beside it until they've opened it twice: for the first seconds of a visit, or until they scroll.
  const [met, setMet] = useState(() => Number(read(MET)) || 0);
  // Once opened it stays, put away, so an answer on its way still arrives.
  const [used, setUsed] = useState(false);
  const [news, setNews] = useState(false);
  const shown = Boolean(ask);

  if (shown && !used) setUsed(true);
  if (shown && news) setNews(false);
  useEffect(() => { if (shown) setMet((times) => { keep(MET, String(times + 1)); return times + 1; }); }, [shown]);

  const offered = coach.offered && !offline && !NOT_HERE.test(pathname);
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
