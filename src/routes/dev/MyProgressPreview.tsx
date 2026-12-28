import { useSearchParams } from 'react-router-dom';
import { SubHeader } from '../../components/ui';
import { sampleProgress, type SampleKind } from '../../lib/myProgress/sample';
import { MyProgress } from '../progress/MyProgress';

// MY-PROGRESS's preview, whatever the switch: a MADE-UP member. ?first (first month), ?hard (fewer than half counted),
// ?part (twelve days in), ?three (a first month with three days counted), ?long (a very long goal name), ?none (no day closed yet), ?loading,
// ?apart (the group's start date is 1 January: PRAYERS-APART). The made-up group's standard is 80%.
export function Component() {
  const [q] = useSearchParams();
  const kind: SampleKind = q.has('first') ? 'first' : q.has('hard') ? 'hard' : q.has('part') ? 'part' : q.has('three') ? 'three' : q.has('long') ? 'long' : 'month';
  const state = q.has('none') ? 'none' : q.has('loading') ? 'loading' : 'ready';
  return <>
    <SubHeader title="My progress" backTo="/you" />
    <MyProgress rows={state === 'ready' ? sampleProgress(kind, q.has('apart')) : null} standard={80} state={state} />
  </>;
}
