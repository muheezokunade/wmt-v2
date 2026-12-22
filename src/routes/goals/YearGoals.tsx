import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, FieldHelp, LoadError, skyEnd } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import type { CardSource } from '../../components/useShareCard';
import { PILLARS } from '../../lib/goals';
import { yearGoalsCard } from '../../lib/shareCard';
import { MAX_YEAR_GOALS, saveYearGoals, useYearGoals, yearGoalsKey, type YearGoal } from '../../lib/shareCards';
import s from './Goals.module.css';

/** Goal-Setting Night 2027 ends at 9:30pm WAT on 30 December; after that nothing asks members to come. */
const nightAhead = (year: number) => year === 2027 && Date.now() < Date.parse('2026-12-30T20:30:00Z');
const Night = () => <Link to="/goal-setting-night" className={s.inlineLink}>Goal-Setting Night, Wed 30 Dec</Link>;

/** The Year tab while writing year goals here is off (N-39): what the year's goals are, and something to do next. */
export function YearAhead({ year }: { year: number }) {
  return (
    <>
      <div data-sky-end="" ref={skyEnd}>
        <h2 className={s.yearTitle}>My {year} goals</h2>
        <p className={s.yearNote}>{nightAhead(year) ? <>We set them together at <Night />.</> : 'Each month’s goals move your year forward.'}</p>
      </div>
      <div className={s.yearNext}><ButtonLink to="/goals" block variant="secondary">See this month&apos;s goals</ButtonLink></div>
    </>
  );
}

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

  // Only the title sits over the sky: the photo grows with what's on it, and a long form would stretch the skyline.
  const screen = (content: ReactNode, help = false) => (
    <>
      <div data-sky-end="" ref={skyEnd}>
        <h2 className={s.yearTitle}>My {year} goals</h2>
        {help ? (
          <FieldHelp label={<p className={s.yearNote}>Up to five. Only you see them.</p>} about={`Your ${year} goals`}
            help={`Write up to five goals for ${year}, and pick the part of your life each one is for: Faith, Health, Learning or Work. They aren't scored and don't change Today. Only you see them, unless you share their card. Clear a goal to remove it.`} />
        ) : <p className={s.yearNote}>Up to five. Only you see them.</p>}
      </div>
      {content}
    </>
  );
  if (notLoaded(query)) return screen(<LoadError what={`your ${year} goals`} reads={[query]} />);
  if (!saved) return screen(<div aria-busy="true" style={{ minHeight: 160 }} />);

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
    return screen(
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
        <p className={s.empty}>Clear a goal to remove it.</p>
        {tooShort && <p className={s.empty} role="status">A goal needs at least 3 letters.</p>}
        {error && <p className={s.empty} role="alert">{error}</p>}
        <div className={s.reviewActions}>
          <Button type="submit" block disabled={busy || tooShort}>{busy ? 'Saving…' : 'Save my goals'}</Button>
          <Button variant="secondary" block disabled={busy} onClick={() => { setDraft(null); setError(''); }}>Cancel</Button>
        </div>
      </form>,
      true,
    );
  }

  if (!saved.length) {
    return screen(
      <>
        <p className={`${s.empty} ${s.yearStart}`}>What do you want {year} to be? {nightAhead(year) ? <>Write your goals at <Night />, or now.</> : 'Write your goals now. You can change them later.'}</p>
        <Button block onClick={() => setDraft([{ title: '', pillar: 'faith' }])}>Write my {year} goals</Button>
      </>,
    );
  }
  return screen(
    <>
      <ol className={s.yearList} aria-label={`My ${year} goals`}>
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
    </>,
  );
}
