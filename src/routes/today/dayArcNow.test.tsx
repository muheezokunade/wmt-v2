import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DayArc } from './DayArc';

const prayers = [
  { label: 'Fajr', hour: 5.75, time: '05:45' }, { label: 'Dhuhr', hour: 12.93, time: '12:56' }, { label: 'Asr', hour: 16.18, time: '16:11' },
  { label: 'Maghrib', hour: 18.67, time: '18:40' }, { label: 'Isha', hour: 19.87, time: '19:52' },
];
const arc = (nowHour: number | null) => render(
  <DayArc prayers={prayers} startHour={5} endHour={23} nowHour={nowHour} tasks={[]} figure={53} unit="%" subline="of today" closes="11:00pm" />,
);

describe('P-11: the dial says "Now" by the orange dot', () => {
  it('on a running day, with the word clear of every prayer name and "Lock"', () => {
    for (const hour of [6.2, 9, 12.5, 15, 17.5, 22.5]) {
      const { container, unmount } = arc(hour);
      const now = container.querySelector('[data-now]');
      expect(now?.textContent, `at ${hour}`).toBe('Now');
      unmount();
    }
  });
  it('not after the lock, where the dot rests on "Lock"', () => {
    const { container } = arc(23.3);
    expect(container.querySelector('[data-now]')).toBeNull();
  });
  it('never on tomorrow\'s preview, where no day is running', () => {
    const { container } = arc(null);
    expect(container.querySelector('[data-now]')).toBeNull();
  });
});
