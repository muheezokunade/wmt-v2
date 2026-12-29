import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, HoldButton, LoadError, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { knowSurahEnabled } from '../../lib/knowSurahSwitch';
import { notLoaded } from '../../lib/loaded';
import { adminCountsKey } from '../../lib/adminPages';
import {
  bringBack, lookedAt, questionsByKey, readWithdrawn, refreshWithdrawn, reportsForAdmin, withdraw, type GoneReports, type ShownReport,
} from '../../lib/questionReports';
import { knownSurahs, type SurahQuestion } from '../../lib/knowASurah';
import { formatDateTimeIn } from '../../lib/time';
import { askServer, openAfresh } from '../../lib/reload';
import s from './Admin.module.css';

const when = (iso: string) => formatDateTimeIn(new Date(iso), 'Africa/Lagos');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const questionReportsKey = (space: string) => ['question-reports', space] as const;
const withdrawnKey = (space: string) => ['withdrawn-questions', space] as const;

/**
 * /admin/questions (QUESTION-REPORT, Reviewer #830 09:32): each reported Know a surah question once, with how many
 * reports, what they picked and their notes. Never who sent them. "Looked at, nothing wrong" takes it off the list (a new
 * report brings it back); "Withdraw this question", held down, takes it out of every quiz at once, without a release.
 */
export function Component() {
  const space = useSpace();
  const allowed = (space.role === 'owner' || space.role === 'admin') && knowSurahEnabled;
  const client = useQueryClient();
  const reports = useQuery({ queryKey: questionReportsKey(space.id), enabled: allowed, queryFn: () => reportsForAdmin(space.id) });
  const withdrawn = useQuery({
    queryKey: withdrawnKey(space.id), enabled: allowed,
    queryFn: async () => {
      const keys = await readWithdrawn(space.id);
      const known = await questionsByKey();
      return keys.flatMap((k) => { const hit = known.get(k); return hit ? [{ key: k, surah: hit.surah, q: hit.q }] : []; });
    },
  });
  // c846, 1: an old copy of the app hasn't the newest questions, so their reports look "no longer in the app". Clear only on
  // the version the server has now.
  const version = useQuery({ queryKey: ['app-version-now'], enabled: allowed, staleTime: 60_000, queryFn: () => askServer() });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!allowed) {
    return <>
      <SubHeader title="Questions reported" backTo="/you" />
      <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the group owner and admins can read these.</p>
    </>;
  }

  async function act(key: string, work: () => Promise<void>) {
    setBusy(key); setError(null);
    try {
      await work();
      await Promise.all([
        client.invalidateQueries({ queryKey: questionReportsKey(space.id) }),
        client.invalidateQueries({ queryKey: withdrawnKey(space.id) }),
        client.invalidateQueries({ queryKey: adminCountsKey(space.id) }),
      ]);
      void refreshWithdrawn(space.id);
    } catch {
      setError('Couldn’t save that. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return <>
    <SubHeader title="Questions reported" subline="What members said about Know a surah questions" backTo="/you" />
    <div className={`${s.body} ${s.wide}`}>
      {error && <p className={s.errors} role="alert">{error}</p>}
      {!reports.data && !notLoaded(reports) && <p className={s.empty}>Loading…</p>}
      {notLoaded(reports) && <LoadError what="the reports" reads={[reports]} />}
      {reports.data && <ReportList list={reports.data.shown} gone={reports.data.gone} withdrawn={withdrawn.data ?? []} busy={busy}
        clear={version.data === 'same' ? 'yes' : version.data === 'new' ? 'update' : 'no'} onUpdate={() => void openAfresh()}
        onClearGone={(g) => void act('gone', async () => { for (const key of g.keys) await lookedAt(space.id, key); })}
        onLooked={(r) => void act(r.question, () => lookedAt(space.id, r.question))}
        onWithdraw={(r) => void act(r.question, () => withdraw(space.id, r.surah, r.question))}
        onBringBack={(w) => void act(w.key, () => bringBack(space.id, w.key))} />}
    </div>
  </>;
}

export type Withdrawn = { key: string; surah: number; q: SurahQuestion };

/** The page's list, without reading or saving anything (the preview uses it too). */
export function ReportList({ list, gone = { keys: [], reports: 0 }, withdrawn, busy, onLooked, onWithdraw, onBringBack, onClearGone, clear = 'yes', onUpdate }: {
  list: ShownReport[]; gone?: GoneReports; withdrawn: Withdrawn[]; busy: string | null;
  onLooked: (r: ShownReport) => void; onWithdraw: (r: ShownReport) => void; onBringBack: (w: Withdrawn) => void;
  onClearGone?: (g: GoneReports) => void;
  /** c846, 1: 'yes' on the newest app; 'update' while a newer one waits; 'no' while that isn't known yet. */
  clear?: 'yes' | 'update' | 'no'; onUpdate?: () => void;
}) {
  const surahName = (n: number) => knownSurahs.find((e) => e.surah === n)?.name ?? `Surah ${n}`;
  return <>
    <p className={s.itemLine}>Reports don’t say who sent them. A note can, if they want an answer.</p>
    {list.length === 0 && gone.reports === 0 && <p className={s.empty}>Nothing to look at. Members report a question from under its answer.</p>}
    {/* c840, 1: reports about questions the app no longer has (reworded or removed), so the waiting count never sticks. */}
    {gone.reports > 0 && <div className={s.tile} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <p className={s.itemName} style={{ margin: 0 }}>{plural(gone.reports, 'report', 'reports')} about {gone.keys.length === 1 ? 'a question' : 'questions'} no longer in the app</p>
      {clear === 'yes' && <Button variant="secondary" disabled={busy === 'gone'} onClick={() => onClearGone?.(gone)}>Clear</Button>}
      {clear === 'update' && <p className={s.itemLine} style={{ margin: 0 }}>Update the app to see these. <button type="button" className={s.tapName} onClick={onUpdate}>Update</button></p>}
    </div>}
    <ul className={s.stack} style={{ listStyle: 'none', padding: 0 }}>
      {list.map((r) => <li key={r.question} className={s.tile}>
        <p className={s.itemLine}>{r.surahName} · {plural(r.reports, 'report', 'reports')} · last {when(r.last_at)}</p>
        <p className={s.itemName} style={{ margin: '6px 0' }}>{r.words.question}</p>
        <p className={s.itemLine}>Right answer: {r.words.answer}</p>
        <p className={s.itemLine}>
          {[r.answer ? `The answer is wrong: ${r.answer}` : '', r.unclear ? `The question isn’t clear: ${r.unclear}` : '', r.other ? `Something else: ${r.other}` : '']
            .filter(Boolean).join(' · ')}
        </p>
        {r.notes.length > 0 && <ul style={{ margin: '6px 0', paddingInlineStart: '1.1rem' }}>
          {r.notes.map((n, i) => <li key={i} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: 680 }}>{n}</li>)}
        </ul>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          <Button variant="secondary" disabled={busy === r.question} onClick={() => onLooked(r)}>Looked at, nothing wrong</Button>
          <HoldButton variant="secondary" disabled={busy === r.question} onConfirm={() => onWithdraw(r)}>Withdraw this question</HoldButton>
        </div>
      </li>)}
    </ul>
    {withdrawn.length > 0 && <section aria-labelledby="withdrawn-h" style={{ marginTop: 24 }}>
      <h2 id="withdrawn-h" className={s.itemName}>Withdrawn</h2>
      <p className={s.itemLine}>Not shown in any quiz, Practise, Today’s five or Family Qur’an night.</p>
      <ul className={s.stack} style={{ listStyle: 'none', padding: 0 }}>
        {withdrawn.map((w) => <li key={w.key} className={s.tile}>
          <p className={s.itemLine}>{surahName(w.surah)}</p>
          <p className={s.itemName} style={{ margin: '6px 0' }}>{w.q.question}</p>
          <Button variant="secondary" disabled={busy === w.key} onClick={() => onBringBack(w)}>Bring it back</Button>
        </li>)}
      </ul>
    </section>}
  </>;
}
