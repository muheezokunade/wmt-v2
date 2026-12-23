import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useMotion } from '../../lib/motion';
import s from './Header.module.css';
import { useThemed } from './sky';

type Tab = { id: string; label: string };
/** The width of the Dawn and Dusk edge fade in Header.module.css (.tabs[data-more], .tabs[data-less]). */
const FADE = 56;
type TabsProps = {
  label: string; tabs: Tab[]; value: string; onChange: (id: string) => void;
  /** RANT-LINKEDIN: rounded filter pills (the chosen one filled) in place of the underline. */
  variant?: 'underline' | 'pills';
};

/** Underline text tabs (07 A3). Scroll sideways when they don't fit; arrow keys move between them. */
export function Tabs({ label, tabs, value, onChange, variant = 'underline' }: TabsProps) {
  const pills = variant === 'pills';
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  // UI audit finding 19: a fade at the right edge while more tabs are hidden, and the chosen tab
  // scrolled into view, so members find the last ones. UI-03: the fade is wide enough to see, and the
  // left edge fades too once the row is scrolled, so a tab hidden at either end shows.
  const [more, setMore] = useState(false);
  // UI-MOTION: one bar that slides to the chosen tab (250 ms), in place of each tab's own underline.
  const motion = useMotion();
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    if (!motion) return;
    const place = () => {
      const tab = refs.current[tabs.findIndex((t) => t.id === value)];
      setBar(tab ? { x: tab.offsetLeft, w: tab.offsetWidth } : null);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [motion, value, tabs]);
  const [less, setLess] = useState(false);
  const themed = useThemed();
  const measure = () => {
    const el = list.current;
    if (!el) return;
    setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    setLess(el.scrollLeft > 1);
  };
  useEffect(() => {
    const i = tabs.findIndex((t) => t.id === value);
    const tab = refs.current[i];
    const el = list.current;
    // In Dawn and Dusk the chosen tab lands clear of the edge fades (FADE px each side), never under one.
    const edge = themed ? FADE : 0;
    if (tab && el && (tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth - edge || tab.offsetLeft < el.scrollLeft + edge)) {
      el.scrollLeft = Math.max(0, tab.offsetLeft - (themed ? FADE + 8 : 16));
    }
    measure();
  }, [value, tabs, themed]);
  useEffect(() => {
    window.addEventListener('resize', measure);
    // The tabs' width changes when the web font arrives.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) measure(); });
    return () => { live = false; window.removeEventListener('resize', measure); };
  }, []);
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + tabs.length) % tabs.length;
    const tab = tabs[next];
    if (!tab) return;
    onChange(tab.id);
    refs.current[next]?.focus();
  };
  return (
    <div ref={list} className={pills ? `${s.tabs} ${s.pillTabs}` : s.tabs} role="tablist" aria-label={label} data-more={more || undefined} data-less={less || undefined} data-pill={(!pills && motion && bar) || undefined} onScroll={measure}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          className={s.tab}
          aria-selected={t.id === value}
          tabIndex={t.id === value ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {t.label}
        </button>
      ))}
      {!pills && motion && bar && <span className={s.pill} aria-hidden="true" style={{ transform: `translateX(${bar.x}px)`, width: bar.w }} />}
    </div>
  );
}
