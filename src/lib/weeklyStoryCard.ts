import { onTrack, type CardDay, type ShareCard, type WeekDay } from './shareCard';
import { storyWeek, type WeeklyStory } from './weeklyStory';

const date = (day: string) => new Date(day + 'T12:00:00Z');

/**
 * CARD-02: the week for sharing. `days` are her results, for the seven circles. Days off aren't counted and aren't
 * crossed out: five good days and two of leave are "5 of 5". Without her results, only the figure is shown.
 */
export function weeklyStoryCard(story: WeeklyStory, days: CardDay[] = []): ShareCard {
  const first = date(story.week_start);
  const results = days.filter((d) => d.day >= story.week_start && d.day <= story.week_end);
  const week = Array.from({ length: 7 }, (_, i): WeekDay => {
    const on = new Date(first.getTime() + i * 86_400_000);
    const status = results.find((d) => d.day === on.toISOString().slice(0, 10))?.status;
    return { letter: 'SMTWTFS'[on.getUTCDay()]!, day: !status ? 'off' : onTrack(status) ? 'on' : status === 'missed' ? 'missed' : 'off' };
  });
  const good = week.filter((d) => d.day === 'on').length;
  const counted = week.filter((d) => d.day !== 'off').length;
  // Only when the circles say the same as the figure.
  const known = counted > 0 && good === story.days_on_track;
  const perfect = results.filter((d) => d.status === 'perfect').length;
  const noun = story.days_on_track === 1 ? 'day' : 'days';
  return {
    sky: 'dusk',
    label: `MY WEEK · ${storyWeek(story.week_start, story.week_end).toUpperCase()}`,
    value: String(story.days_on_track),
    ...(known
      ? { unit: `/${counted}`, line: `${noun} on track out of ${counted}.`, visual: { kind: 'week' as const, days: week } }
      : { line: `${noun} on track this week.` }),
    stats: [
      ...(known ? [{ value: String(perfect), label: perfect === 1 ? 'perfect day' : 'perfect days' }] : []),
      ...(story.family_average !== null ? [{ value: `${story.family_average}%`, label: 'family' }] : []),
      ...(story.average !== null ? [{ value: `${story.average}%`, label: 'my average' }] : []),
    ],
  };
}
