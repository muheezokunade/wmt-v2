import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCoachPanel } from '../../lib/coachPanel';

/** The coach's old address, /goals/coach: it opens over Goals (or Plan the month) now. */
export function Component() {
  const { open } = useCoachPanel();
  const [params] = useSearchParams();
  const plan = params.get('from') === 'plan';
  // Once: it leaves this address as it opens.
  useEffect(() => open({ month: params.get('month'), plan }, plan ? '/goals/plan' : '/goals'), []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div aria-busy="true" style={{ minHeight: 240 }} />;
}
