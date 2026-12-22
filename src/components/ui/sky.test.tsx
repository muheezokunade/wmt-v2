import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DayArc } from '../../routes/today/DayArc';
import { TabHeader } from './TabHeader';
import { Hero } from './Hero';
import { skyEnd } from './sky';
import { updateDocumentLook } from '../../lib/looks';

// The skies only exist while looks are on, so the test turns them on itself instead of relying on the machine's setting.
vi.hoisted(() => { vi.stubEnv('VITE_LOOKS', 'true'); });

const root = document.documentElement;
const box = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 390, width: 390, height: bottom - top, x: 0, y: top, toJSON: () => null });
afterEach(() => { cleanup(); delete root.dataset.look; vi.restoreAllMocks(); });

const arc = (
  <DayArc startHour={5} endHour={23} nowHour={10} pct={53} subline="of today" lockLabel="11:00pm"
    prayers={[{ label: 'Fajr', hour: 5.5, time: '05:34' }, { label: 'Dhuhr', hour: 12.7, time: '12:42' }, { label: 'Isha', hour: 19.8, time: '19:46' }]}
    tasks={[{ hour: 5.5, done: true }, { hour: 9, done: true }, { hour: 17, done: false }]} />
);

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

describe('TH-01: what differs from Plain in more than style', () => {
  it('draws the pictures’ arc in Dawn and Dusk, and today’s in Plain, also when the look changes while it shows', async () => {
    const { container } = render(arc);
    const dots = () => container.querySelectorAll('circle').length;
    const plain = container.innerHTML;
    await act(async () => { root.dataset.look = 'dusk'; await Promise.resolve(); });
    // Three prayers, the lock and the point they're at; two actions, since Fajr's has its prayer's dot.
    expect(dots()).toBe(7);
    expect(container.textContent).toContain('Isha7:46pm'); // 21 Dec: outside the arc, name over time
    expect(container.textContent).toContain('Lock11:00pm');
    await act(async () => { root.dataset.look = 'plain'; await Promise.resolve(); });
    expect(container.innerHTML).toBe(plain);
  });

  it('keeps late prayers out of the middle of the arc: no label just before the lock, nothing after it', () => {
    root.dataset.look = 'dawn';
    const { container } = render(<DayArc startHour={5} endHour={23} nowHour={10} pct={100} subline="of today" lockLabel="11:00pm" tasks={[]}
      prayers={[{ label: 'Fajr', hour: 5, time: '05:00' }, { label: 'Maghrib', hour: 21.4, time: '21:24' }, { label: 'Isha', hour: 23.2, time: '23:12' }]} />);
    expect(container.textContent).toContain('Lock11:00pm');
    expect(container.textContent).not.toMatch(/Maghrib|Isha/);
    // Fajr, Maghrib's dot, the lock and now.
    expect(container.querySelectorAll('circle')).toHaveLength(4);
  });

  it('shows the logo on Today only, and not in Plain', async () => {
    const { container } = render(<MemoryRouter><TabHeader logo title="Today" unread={0} /><TabHeader title="Goals" unread={0} /></MemoryRouter>);
    expect(container.querySelector('img')).toBeNull();
    await act(async () => { root.dataset.look = 'dawn'; await Promise.resolve(); });
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent?.replace(/Staging.*/i, ''))).toEqual(['Today', 'Goals']);
  });
});
