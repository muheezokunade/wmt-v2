import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DayArc } from '../../routes/today/DayArc';
import { Hero } from './Hero';
import { skyEnd } from './sky';
import { updateDocumentLook } from '../../lib/looks';

// The skies only exist while looks are on, so the test turns them on itself instead of relying on the machine's setting.
vi.hoisted(() => { vi.stubEnv('VITE_LOOKS', 'true'); });

const root = document.documentElement;
const box = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 390, width: 390, height: bottom - top, x: 0, y: top, toJSON: () => null });
afterEach(() => { cleanup(); delete root.dataset.look; vi.restoreAllMocks(); });

describe('M-11: one sky for every screen that opens with a big number', () => {
  it('stands behind those routes, a month or a season included, and nowhere else', () => {
    const sky = (path: string) => { updateDocumentLook(path, false); return root.dataset.lookSky; };
    for (const path of ['/you/shop', '/you/grace/', '/goals/plan', '/goals/review/2026-11-01', '/community/seasons/s1']) expect(sky(path), path).toBe('page');
    for (const path of ['/you/settings', '/goals/g1/edit', '/goals/review', '/admin/members']) expect(sky(path), path).toBeUndefined();
  });
  it('ends with the hero that asks for it', () => {
    const { container, rerender } = render(<Hero label="Coins" value="5" sky />);
    expect(container.querySelector('[data-sky-end]')).not.toBeNull();
    rerender(<Hero label="Coins" value="5" />);
    expect(container.querySelector('[data-sky-end]')).toBeNull();
  });
});

describe('TH-01: the sky ends under the top section', () => {
  it('stops the sky at the section’s bottom edge, and forgets it when the section goes', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.hasAttribute('data-sky-end') ? box(80, 430) : box(-20, 900);
    });
    const { unmount } = render(<main data-wmt-app-main=""><section data-sky-end="" ref={skyEnd} /></main>);
    expect(root.style.getPropertyValue('--look-sky-height')).toBe('450px');
    unmount();
    expect(root.style.getPropertyValue('--look-sky-height')).toBe('');
  });
});

describe('TABLET: the sky inside a panel', () => {
  const screen = (style: string) => <main data-wmt-app-main=""><div data-sky-panel=""><style>{style}</style><section data-sky-end="" ref={skyEnd} /></div></main>;
  const boxes = () => vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.hasAttribute('data-sky-end')) return box(80, 430);
    return this.hasAttribute('data-sky-panel') ? { ...box(80, 430), width: 390 } : { ...box(0, 900), width: 820 };
  });
  it('measures the sky from the panel while the panel carries it', () => {
    boxes();
    render(screen('[data-sky-panel] { --look-sky-in-panel: 1; }'));
    expect(root.style.getPropertyValue('--look-sky-height')).toBe('350px');
    expect(root.style.getPropertyValue('--look-sky-drop')).toBe('54px');
  });
  it('and from the page everywhere else', () => {
    boxes();
    render(screen(''));
    expect(root.style.getPropertyValue('--look-sky-height')).toBe('430px');
    expect(root.style.getPropertyValue('--look-sky-drop')).toBe('169px');
  });
});

describe('NEW-TODAY: the day as an arc', () => {
  const PRAYERS = [
    { label: 'Fajr', hour: 5.57, time: '05:34', done: true }, { label: 'Dhuhr', hour: 12.7, time: '12:42', done: true }, { label: 'Asr', hour: 16.05, time: '16:03' },
    { label: 'Maghrib', hour: 18.57, time: '18:34' }, { label: 'Isha', hour: 19.77, time: '19:46' },
  ];
  const arc = (nowHour: number | null, prayers = PRAYERS) => render(<DayArc startHour={5.5} endHour={23} nowHour={nowHour} figure={53} unit="%" subline="7 of 13 done" closes="11:00pm" prayers={prayers} />);
  /** Every label's box, near enough: 12px letters are at most 7px wide. */
  const boxes = (el: HTMLElement) => [...el.querySelectorAll('tspan, text:not(:has(tspan))')].map((t) => {
    const at = (name: string) => Number(t.getAttribute(name));
    const wide = (t.textContent ?? '').length * 6;
    const anchor = (t.getAttribute('text-anchor') ?? t.parentElement?.getAttribute('text-anchor')) as 'start' | 'middle' | 'end';
    const left = at('x') - (anchor === 'middle' ? wide / 2 : anchor === 'end' ? wide : 0);
    return { text: t.textContent, left, right: left + wide, top: at('y') - 10, bottom: at('y') + 1 };
  });

  it('names each prayer with its time, ticks the ones prayed, and says where the day has got to', () => {
    const { container } = arc(14.5);
    for (const words of ['Fajr5:34am', 'Dhuhr12:42pm', 'Asr4:03pm', 'Maghrib6:34pm', 'Isha7:46pm', 'Closes11:00pm', 'Now']) expect(container.textContent).toContain(words);
    expect(container.querySelectorAll('g > path')).toHaveLength(2);
  });

  it('never prints one label on another, at any minute, in a short winter day or a long summer one', () => {
    const days: Array<[string, number[]]> = [['Lagos', [5.57, 12.7, 16.05, 18.57, 19.77]], ['London, December', [6.3, 12.0, 13.8, 15.9, 17.8]], ['London, June', [2.9, 13.05, 17.4, 21.4, 23.6]], ['Oslo, December', [6.9, 12.3, 13.1, 15.2, 17.6]]];
    const clashes: string[] = [];
    for (const [place, hours] of days) {
      const prayers = PRAYERS.map((p, i) => ({ ...p, hour: hours[i]!, time: `${String(Math.floor(hours[i]!)).padStart(2, '0')}:00` }));
      for (let now = 5; now <= 23; now += 0.25) {
        const { container, unmount } = arc(now, prayers);
        const all = boxes(container);
        all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) clashes.push(`${place} ${now}: ${a.text} on ${b.text}`);
        }));
        unmount();
      }
    }
    expect([...new Set(clashes)]).toEqual([]);
  });

  it("leaves out a prayer after closing, and the \"Now\" on tomorrow's arc", () => {
    const { container } = arc(null, [PRAYERS[0]!, { label: 'Isha', hour: 23.2, time: '23:12' }]);
    expect(container.textContent).not.toMatch(/Isha|Now/);
  });
});
