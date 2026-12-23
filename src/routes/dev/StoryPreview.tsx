import { Story } from '../story/Story';
import { SAMPLE_PERSON, sampleDays } from './shareCardSamples';

export function Component() {
  return <Story back="/dev/today" sample={SAMPLE_PERSON} loadDays={() => Promise.resolve(sampleDays('2026-11-23', '1201021'))} story={{
    week_start: '2026-11-23', week_end: '2026-11-29', days_on_track: 5, average: 81,
    best_day: '2026-11-24', prayers_done: 33, prayers_total: 35, steps: 41_200,
    has_family: true, family_average: 82, best_moment: 'I walked with my family after Asr.',
  }} />;
}
