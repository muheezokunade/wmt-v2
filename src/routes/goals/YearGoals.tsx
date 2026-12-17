import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, FieldHelp } from '../../components/ui';
import type { CardSource } from '../../components/useShareCard';
import { PILLARS } from '../../lib/goals';
import { yearGoalsCard } from '../../lib/shareCard';
import { MAX_YEAR_GOALS, saveYearGoals, useYearGoals, yearGoalsKey, type YearGoal } from '../../lib/shareCards';
import s from './Goals.module.css';

/**
 * CARD-02: up to five goals for the year, from Goal-Setting Night, and their share card. They are not scored and
 * change nothing on Today; only the member sees them. Behind the `more_share_cards` flag.
 */
export function YearGoals({ spaceId, userId, year, share }: { spaceId: string; userId: string | null; year: number; share: (card: CardSource) => void }) {
  const queryClient = useQueryClient();
  const query = useYearGoals(spaceId, userId, year, true);
  const [draft, setDraft] = useState<YearGoal[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saved = query.data;

  if (query.isError) return <p className={s.empty} role="alert">We couldn&apos;t load your {year} goals. Check your connection.</p>;
  if (!saved) return <div aria-busy="true" style={{ minHeight: 160 }} />;

  const change = (i: number, part: Partial<YearGoal>) => setDraft((d) => (d ?? []).map((g, n) => (n === i ? { ...g, ...part } : g)));
  const written = (draft ?? []).map((g) => ({ ...g, title: g.title.trim() })).filter((g) => g.title);
  const tooShort = written.some((g) => [...g.title].length < 3);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await saveYearGoals(spaceId, year, written);
      queryClient.setQueryData(yearGoalsKey(spaceId, userId, year), written);
      setDraft(null);
    } catch {
      setError("We couldn't save your goals. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (draft) {
    return (
      <form aria-label={`Your ${year} goals`} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {draft.map((g, i) => (
          <fieldset key={i} className={s.yearGoal}>
            <legend className={s.label}>Goal {i + 1}</legend>
            <input aria-label={`Goal ${i + 1}`} className={s.input} maxLength={80} placeholder={i === 0 ? 'e.g. Finish the Qur’an twice' : ''} value={g.title}
              onChange={(e) => change(i, { title: e.target.value })} />
            <select aria-label={`Goal ${i + 1}: which part of your life`} className={s.select} value={g.pillar} onChange={(e) => change(i, { pillar: e.target.value as YearGoal['pillar'] })}>
              {PILLARS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </fieldset>
        ))}
        {draft.length < MAX_YEAR_GOALS && (
          <Button variant="secondary" block onClick={() => setDraft([...draft, { title: '', pillar: 'faith' }])}>Add another goal</Button>
        )}
        <p className={s.empty}>Up to {MAX_YEAR_GOALS}. Clear a goal to remove it. Only you see these.</p>
        {tooShort && <p className={s.empty} role="status">A goal needs at least 3 letters.</p>}
        {error && <p className={s.empty} role="alert">{error}</p>}
        <div className={s.reviewActions}>
          <Button type="submit" block disabled={busy || tooShort}>{busy ? 'Saving…' : 'Save my goals'}</Button>
          <Button variant="secondary" block disabled={busy} onClick={() => { setDraft(null); setError(''); }}>Cancel</Button>
        </div>
      </form>
    );
  }

  if (!saved.length) {
    return (
      <>
        <FieldHelp label={<h2 className={s.yearTitle}>My {year} goals</h2>} help="Up to five goals for the year, each for one part of your life. Each month's goals feed them." />
        <p className={s.empty}>What do you want {year} to be? Write up to five goals, at Goal-Setting Night or now.</p>
        <Button block onClick={() => setDraft([{ title: '', pillar: 'faith' }])}>Write my {year} goals</Button>
      </>
    );
  }
  return (
    <section aria-labelledby="year-goals-h">
      <h2 id="year-goals-h" className={s.yearTitle}>My {year} goals</h2>
      <ol className={s.yearList}>
        {saved.map((g, i) => (
          <li key={i}>
            <span className={s.goalTitle}>{g.title}</span>
            <span className={s.goalSub}>{PILLARS.find((p) => p.id === g.pillar)?.label}</span>
          </li>
        ))}
      </ol>
      <div className={s.reviewActions}>
        <Button block onClick={() => share(yearGoalsCard(year, saved))}>Share my {year} goals</Button>
        <Button variant="secondary" block onClick={() => setDraft(saved)}>Change them</Button>
      </div>
    </section>
  );
}
