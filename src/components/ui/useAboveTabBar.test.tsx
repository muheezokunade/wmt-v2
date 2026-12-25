import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAboveTabBar } from './useAboveTabBar';

// The laptop menu test (#830, 24 Dec): on a busy machine the row's own width check can turn to "laptop" before the shell has
// taken the tab bar away. The row then measured the bar that was still there, and kept that height on a laptop, where it
// stands on nothing. On a laptop it measures nothing, whatever is still in the page.
let wide = false;
const listeners = new Set<() => void>();
function screenIs(laptop: boolean) {
  wide = laptop;
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return wide; }, media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
}
const watched: Element[] = [];
afterEach(() => { vi.unstubAllGlobals(); listeners.clear(); watched.length = 0; document.querySelector('[data-tab-bar]')?.remove(); });

function Row() {
  const row = useRef<HTMLDivElement>(null);
  useAboveTabBar(row);
  return <div ref={row} data-testid="row">Publish</div>;
}

it('on a phone it stands on the tab bar; on a laptop it measures nothing, even with the bar still in the page', () => {
  vi.stubGlobal('ResizeObserver', class { constructor(private readonly run: () => void) {} observe(el: Element) { watched.push(el); this.run(); } unobserve() {} disconnect() {} });
  const bar = document.createElement('nav');
  bar.setAttribute('data-tab-bar', '');
  document.body.append(bar);
  screenIs(false);
  const view = render(<Row />);
  const row = view.getByTestId('row');
  expect(row.style.getPropertyValue('--tab-bar')).toBe('0px'); // jsdom has no layout: every height is 0
  watched.length = 0;
  // The shell hasn't removed the bar yet when the row hears that the screen is wide.
  wide = true;
  act(() => listeners.forEach((fn) => fn()));
  expect(watched).toEqual([]);
  expect(row.style.getPropertyValue('--tab-bar')).toBe('');
});
