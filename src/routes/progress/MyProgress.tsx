import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, LoadError, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { notLoaded } from '../../lib/loaded';
import { myProgressEnabled } from '../../lib/myProgress/switch';
import type { MyProgressRows } from '../../lib/myProgress/types';
import { supabase } from '../../lib/supabase';
import { ReportPages } from './ReportPages';
import s from './MyProgress.module.css';

/** The month the report is for: last month, unless the address names one ('2027-01'). */
export function reportMonth(param: string | undefined, now = new Date()): string {
  if (param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param)) return param + '-01';
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 10);
}

export function MyProgress({ rows, state }: { rows: MyProgressRows | null; state: 'loading' | 'none' | 'ready' }) {
  return <main className={s.wrap}>
    {state === 'loading' && <p className={s.status} role="status">Getting your month…</p>}
    {state === 'none' && <p className={s.status}>Your report shows here once a day of this month has closed.</p>}
    {rows && <>
      <ReportPages rows={rows} />
      <div className={s.actions}>
        <Button block onClick={() => window.print()}>Save as PDF</Button>
      </div>
    </>}
  </main>;
}

export function Component() {
  const { month } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const p_month = reportMonth(month);
  // Private (rule 1): the function answers only for the signed-in member; nothing is stored (rule 9).
  const report = useQuery({
    queryKey: ['my-progress', space, user, p_month], enabled: myProgressEnabled && Boolean(user), retry: false,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_progress', { p_month });
      if (error) throw error;
      return (data ?? null) as MyProgressRows | null;
    },
  });
  if (!myProgressEnabled) return <Navigate to="/you" replace />;
  return <>
    <SubHeader title="My progress" backTo="/you" />
    {notLoaded(report) ? <main className={s.wrap}><LoadError what="your report" reads={[report]} /></main>
      : <MyProgress rows={report.data ?? null} state={report.isPending ? 'loading' : report.data ? 'ready' : 'none'} />}
  </>;
}
