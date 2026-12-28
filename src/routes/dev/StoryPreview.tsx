import { Story } from '../story/Story';
import { SAMPLE_PERSON, sampleDays } from './shareCardSamples';

/** /dev/weekly-story; N-19: ?empty for a week with nothing tracked, ?zero for one that closed at 0%. STORY-APART: ?apart for
 * 3 January's story from the prayers' start date (Monday to Saturday), ?apart&old for the same member as the story read before it. */
export function Component() {
  const ask = new URLSearchParams(window.location.search);
  const empty = ask.has('empty');
  const zero = ask.has('zero') ? { days_on_track: 0, average: 0, best_day: null } : {};
  if (ask.has('apart')) {
    const old = ask.has('old');
    return <Story back="/dev/today" sample={SAMPLE_PERSON} loadDays={() => Promise.resolve(sampleDays('2026-12-28', '121002'))} story={{
      week_start: '2026-12-28', week_end: old ? '2027-01-03' : '2027-01-02', days_on_track: old ? 5 : 4, average: old ? 89 : 85,
      best_day: '2026-12-29', prayers_done: old ? 34 : 29, prayers_total: old ? 35 : 30, has_family: true, family_average: old ? 84 : 82,
      best_moment: 'I walked with my family after Asr.', ...(old ? {} : { days_tracked: 6, prayers_apart: true }),
    }} />;
  }
  return <Story back="/dev/today" sample={SAMPLE_PERSON} loadDays={() => Promise.resolve(sampleDays('2026-11-23', '1201021'))} story={empty ? {
    week_start: '2026-11-23', week_end: '2026-11-29', days_on_track: 0, average: null,
    best_day: null, prayers_done: 0, prayers_total: 0, has_family: true, family_average: null, best_moment: null,
  } : {
    week_start: '2026-11-23', week_end: '2026-11-29', days_on_track: 5, average: 81,
    best_day: '2026-11-24', prayers_done: 33, prayers_total: 35, steps: 41_200,
    has_family: true, family_average: 82, best_moment: 'I walked with my family after Asr.', ...zero,
  }} />;
}
