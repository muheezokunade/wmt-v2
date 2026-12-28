import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, LoadError, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { notLoaded } from '../../lib/loaded';
import { useSpaceRules } from '../../lib/onboarding';
import { myProgressEnabled } from '../../lib/myProgress/switch';
import type { MyProgressRows } from '../../lib/myProgress/types';
import { monthWords } from '../../lib/myProgress/findings';
import { ReportPages } from './ReportPages';
import s from './MyProgress.module.css';

/** The month the report is for: last month, unless the address names one ('2027-01'). */
export function reportMonth(param: string | undefined, now = new Date()): string {
  if (param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param)) return param + '-01';
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 10);
}

/** Saving or sharing: the PDF is made on the phone, and leaves it only when the member taps one of these (rule 1). */
function SaveShare({ rows, pages }: { rows: MyProgressRows; pages: React.RefObject<HTMLDivElement | null> }) {
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(0);
  const m = monthWords(rows);
  const canShare = typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] });
  async function make(how: 'save' | 'share') {
    if (!pages.current || busy) return;
    setBusy(how); setFailed(false); setDone(0);
    try {
      const { reportPdf } = await import('../../lib/myProgress/makePdf');
      const file = await reportPdf([...pages.current.querySelectorAll('section')] as HTMLElement[],
        `My progress, ${m.month} ${m.year}`, `WMT-My-progress-${m.month}-${m.year}.pdf`, setDone);
      if (how === 'share') await navigator.share({ files: [file], title: `My progress, ${m.month} ${m.year}` });
      else {
        const url = URL.createObjectURL(file), a = document.createElement('a');
        a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setFailed(true);
    } finally { setBusy(null); }
  }
  const total = pages.current?.querySelectorAll('section').length ?? 0;
  const making = `Making your PDF… ${Math.min(done + 1, total || 1)} of ${total || 1}`;
  return <div className={s.actions}>
    <Button block progress={busy === 'save' ? 'busy' : undefined} onClick={() => void make('save')}>{busy === 'save' ? making : 'Save as PDF'}</Button>
    {canShare && <Button block variant="secondary" progress={busy === 'share' ? 'busy' : undefined} onClick={() => void make('share')}>{busy === 'share' ? making : 'Share'}</Button>}
    {failed && <p className={s.status} role="alert">The PDF couldn&apos;t be made. Please try again.</p>}
  </div>;
}

export function MyProgress({ rows, state, standard = null }: { rows: MyProgressRows | null; state: 'loading' | 'none' | 'ready'; standard?: number | null }) {
  const pages = useRef<HTMLDivElement>(null);
  return <main className={s.wrap}>
    {state === 'loading' && <p className={s.status} role="status">Getting your month…</p>}
    {state === 'none' && <p className={s.status}>Your report shows here once a day of this month has closed.</p>}
    {rows && <>
      <div ref={pages}><ReportPages rows={rows} standard={standard} /></div>
      <SaveShare rows={rows} pages={pages} />
    </>}
  </main>;
}

export function Component() {
  const { month } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const p_month = reportMonth(month);
  // The numbers come from Claude 4's public.my_progress(p_month) (20270223006000, #977), for the signed-in member only
  // (rule 1), read fresh each time (rule 9). It isn't on main yet, so the call joins this page when it is: the schema check
  // fails any app call to a function the database doesn't have. Until then, with the switch on, the page says it's coming.
  const report = useQuery({
    queryKey: ['my-progress', space, user, p_month], enabled: myProgressEnabled && Boolean(user), retry: false,
    queryFn: async (): Promise<MyProgressRows | null> => null,
  });
  // The group's own standard, for the line under the history across the prayers' start date (Reviewer, #830 28 Dec 02:18).
  const rules = useSpaceRules(space);
  if (!myProgressEnabled) return <Navigate to="/you" replace />;
  return <>
    <SubHeader title="My progress" backTo="/you" />
    {notLoaded(report) ? <main className={s.wrap}><LoadError what="your report" reads={[report]} /></main>
      : <MyProgress rows={report.data ?? null} standard={rules.data?.standard ?? null} state={report.isPending ? 'loading' : report.data ? 'ready' : 'none'} />}
  </>;
}
