import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Bell, BottomNav, GoalRing, Row, StoryCircle, TabHeader, Tabs, Toggle, formatDuration } from '.';
import { PostCard } from './PostCard';

const wrap = (ui: React.ReactNode, path = '/') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

describe('tokens', () => {
  it('tokens.css is byte-identical to the 07 App Design Package', () => {
    const sha = createHash('sha256').update(readFileSync('src/styles/tokens.css')).digest('hex');
    expect(sha).toBe('aa3b579d8dce4b225f4aa0781311d51bbdc7f48d67b555637770ad8b5d8e8fc0');
  });
});

describe('Bell', () => {
  it('puts the unread count in its label and hides the badge at zero', () => {
    const { rerender } = wrap(<Bell unread={3} />);
    expect(screen.getByRole('link', { name: 'Notifications, 3 new' })).toBeTruthy();
    rerender(
      <MemoryRouter>
        <Bell unread={0} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Notifications' }).textContent).toBe('');
  });
});

describe('TabHeader', () => {
  it('P-26: with no avatar the bell is the last thing in the header, with no empty place after it', () => {
    wrap(<TabHeader title="Seasons" unread={0} />);
    expect(screen.getByRole('link', { name: 'Notifications' }).parentElement!.lastElementChild).toBe(screen.getByRole('link', { name: 'Notifications' }));
  });
  it('and with one, the avatar comes after it', () => {
    wrap(<TabHeader title="Today" unread={0} initials="AM" />);
    expect(screen.getByRole('link', { name: 'Notifications' }).nextElementSibling).toBe(screen.getByRole('link', { name: 'AM · Your profile' }));
  });
});

describe('Toggle', () => {
  it('is a labelled switch that flips aria-checked', async () => {
    function T() {
      const [on, setOn] = useState(false);
      return <Toggle title="Share my reflection" checked={on} onChange={setOn} />;
    }
    wrap(<T />);
    const sw = screen.getByRole('switch', { name: 'Share my reflection' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).toBe('true');
  });
});

describe('Tabs', () => {
  it('selects on click and with the arrow keys', async () => {
    function T() {
      const [v, setV] = useState('month');
      return <Tabs label="Goal views" value={v} onChange={setV} tabs={[{ id: 'month', label: 'This month' }, { id: 'year', label: 'Year' }, { id: 'archive', label: 'Archive' }]} />;
    }
    wrap(<T />);
    await userEvent.click(screen.getByRole('tab', { name: 'Year' }));
    expect(screen.getByRole('tab', { name: 'Year' }).getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Archive' }).getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'This month' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('UI-03c: the Community tab row fades at the edge that hides tabs', () => {
  const sections = ['Rant', "Du'a", 'Seasons', 'Wins', 'Good deeds', 'Family', 'Voice notes'].map((label) => ({ id: label, label }));
  const size = (el: HTMLElement, scrollLeft: number) => {
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 390 });
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 640 });
    el.scrollLeft = scrollLeft;
  };
  it('fades the right while tabs are hidden past it, and the left once the row is scrolled', () => {
    wrap(<Tabs label="Community sections" value="Rant" onChange={() => undefined} tabs={sections} />);
    const row = screen.getByRole('tablist', { name: 'Community sections' });
    size(row, 0);
    fireEvent.scroll(row);
    expect(row.hasAttribute('data-more')).toBe(true);
    expect(row.hasAttribute('data-less')).toBe(false);
    size(row, 120);
    fireEvent.scroll(row);
    expect(row.hasAttribute('data-more')).toBe(true);
    expect(row.hasAttribute('data-less')).toBe(true);
    size(row, 250);
    fireEvent.scroll(row);
    expect(row.hasAttribute('data-more')).toBe(false);
    expect(row.hasAttribute('data-less')).toBe(true);
  });
  it('makes the fade wide enough to see (at least 48 px) on both edges in Dawn and Dusk', () => {
    const css = readFileSync('src/components/ui/Header.module.css', 'utf8');
    for (const edge of ['more', 'less']) {
      const rule = new RegExp(`\\[data-look="dusk"\\]\\)\\) \\.tabs\\[data-${edge}\\] \\{[^}]*mask-image: linear-gradient\\([^;]*calc\\(100% - (\\d+)px\\)`).exec(css);
      expect(rule, `.tabs[data-${edge}] has a fade`).not.toBeNull();
      expect(Number(rule![1]), `.tabs[data-${edge}] fade width`).toBeGreaterThanOrEqual(48);
    }
  });
});

describe('GoalRing', () => {
  it('names the goal and percentage, clamped to 0 to 100', () => {
    wrap(<GoalRing pillar="health" percent={140} label="Walk 150,000 steps" />);
    expect(screen.getByRole('img', { name: 'Walk 150,000 steps: 100%' })).toBeTruthy();
  });
});

describe('Row and tags', () => {
  it('writes the tag as a word', () => {
    wrap(<Row title="Launch my portfolio site" subline="3 of 10 pages built" tag="missed" />);
    expect(screen.getByText('Missed')).toBeTruthy();
  });
});

describe('StoryCircle', () => {
  it('says the status in words, not only with the ring colour', () => {
    wrap(<StoryCircle name="Halimah" face="HA" status="missed" />);
    expect(screen.getByRole('img', { name: 'Halimah, missed' })).toBeTruthy();
  });
  it('with a word of its own (Today shows the %), it still says the status, and says "No ticks" once', () => {
    wrap(<><StoryCircle name="Halimah" face="HA" status="onTrack" word="90%" to="/x" /><StoryCircle name="Zainab" face="ZA" status="none" word="No ticks" /></>);
    expect(screen.getByRole('link', { name: 'Halimah, on track, 90%' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Zainab, No ticks' })).toBeTruthy();
  });
});

describe('PostCard', () => {
  it("adds the member's reaction to the count and swaps the verb", async () => {
    function T() {
      const [r, setR] = useState(false);
      return <PostCard kind="dua" author={null} meta={["3h"]} text="Please make du'a." reacted={r} othersCount={23} onReact={() => setR(!r)} />;
    }
    wrap(<T />);
    expect(screen.getByText('Anonymous member')).toBeTruthy();
    expect(screen.getByText('23 people said Ameen')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ameen' }));
    expect(screen.getByRole('button', { name: 'Ameen' }).getAttribute('aria-pressed')).toBe('true');
    // RANT-LINKEDIN: once she has reacted, the line names her first.
    expect(screen.getByText('You and 23 others said Ameen')).toBeTruthy();
  });

  it('UI-NIGHT-01: one reaction reads "1 person felt this", not "1 people felt this"', async () => {
    function T() {
      const [r, setR] = useState(false);
      return <PostCard kind="rant" author={null} meta={["3h"]} text="Testing" reacted={r} othersCount={0} onReact={() => setR(!r)} />;
    }
    wrap(<T />);
    expect(screen.queryByText('0 people felt this')).toBeNull(); // N-14: no count until someone reacts
    await userEvent.click(screen.getByRole('button', { name: 'Felt this' }));
    expect(screen.getByRole('button', { name: 'Felt this' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('You felt this')).toBeTruthy(); // the counts line
    cleanup();
    wrap(<PostCard kind="rant" author={null} meta={["3h"]} text="Testing" reacted={false} othersCount={1} onReact={() => {}} />);
    expect(screen.getByText('1 person felt this')).toBeTruthy();
    expect(screen.queryByText('1 people felt this')).toBeNull();
  });
});

describe('BottomNav', () => {
  it('has the five tabs, tab 4 is Grow, and marks the current one', () => {
    wrap(<BottomNav />, '/grow');
    const links = screen.getAllByRole('link').map((a) => a.textContent);
    expect(links).toEqual(['Today', 'Goals', 'Community', 'Grow', 'You']);
    expect(screen.getByRole('link', { name: 'Grow' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('formatDuration', () => {
  it('formats seconds as m:ss', () => {
    expect(formatDuration(48)).toBe('0:48');
    expect(formatDuration(312)).toBe('5:12');
  });
});

describe('storyStatus (UI audit finding 17)', () => {
  it('says on track, not yet, quiet, no ticks yet or missed by one rule', async () => {
    const { storyStatus } = await import('./storyStatus');
    expect(storyStatus({ pct: 80, target: 80 })).toBe('onTrack');
    expect(storyStatus({ pct: 40, target: 80 })).toBe('behind');
    expect(storyStatus({ pct: 90, target: 80, mustLeft: 1 })).toBe('behind'); // FAMILY-MUST: one open misses the day
    expect(storyStatus({ pct: 90, target: 80, quietDays: 2 })).toBe('quiet');
    expect(storyStatus({ pct: null, target: 80 })).toBe('none');
    expect(storyStatus({ pct: 90, target: 80, missed: true })).toBe('missed');
  });
});

describe('BuildBadge (#27, 12 Dec)', () => {
  it('shows Staging on any build that is not production', async () => {
    const { BuildBadge } = await import('./BuildBadge');
    wrap(<BuildBadge />);
    expect(screen.getByText('Staging')).toBeTruthy();
  });
  it('shows nothing on the production build', async () => {
    vi.stubEnv('VITE_WMT_BUILD', 'production');
    vi.resetModules();
    const { BuildBadge } = await import('./BuildBadge');
    const { container } = wrap(<BuildBadge />);
    expect(container.textContent).toBe('');
    vi.unstubAllEnvs();
  });
});
