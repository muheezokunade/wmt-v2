import { GoalSettingNight } from '../website/GoalSettingNight';

/** /dev/2027 (GSN-2027): the page with a fixed clock (19 Dec, 23:00 WAT) so screenshots match, saving nothing. */
export function Component() {
  return <GoalSettingNight preview now={Date.parse('2026-12-19T22:00:00Z')} />;
}
