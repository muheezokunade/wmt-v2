import { Story } from '../story/Story';
import { SAMPLE_PERSON, sampleDays } from './shareCardSamples';

/** /dev/weekly-story; N-19: ?empty for a week with nothing tracked, ?zero for one that closed at 0%. */
export function Component() {
  const ask = new URLSearchParams(window.location.search);
  const empty = ask.has('empty');
  const zero = ask.has('zero') ? { days_on_track: 0, average: 0, best_day: null } : {};
  return <Story back="/dev/today" sample={SAMPLE_PERSON} loadDays={() => Promise.resolve(sampleDays('2026-11-23', '1201021'))} story={empty ? {
    week_start: '2026-11-23', week_end: '2026-11-29', days_on_track: 0, average: null,
    best_day: null, prayers_done: 0, prayers_total: 0, has_family: true, family_average: null, best_moment: null,
  } : {
    week_start: '2026-11-23', week_end: '2026-11-29', days_on_track: 5, average: 81,
    best_day: '2026-11-24', prayers_done: 33, prayers_total: 35, steps: 41_200,
    has_family: true, family_average: 82, best_moment: 'I walked with my family after Asr.', ...zero,
  }} />;
}
