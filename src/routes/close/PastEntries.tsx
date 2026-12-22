import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { LoadError, ScreenSkeleton, VoiceNote } from '../../components/ui';
import { useQuery } from '@tanstack/react-query';
import { fileLink } from '../../lib/files';
import { MOODS, sharedLine, alsoSharedWith, useGratitudeStreak, usePastEntries, type PastEntry } from '../../lib/journal';
import s from './Close.module.css';

/**
 * D-18 (Dec-40; 07 C4): the member's past entries, read where they're written (Close your day,
 * and the Muhasabah quick action on Today). By date: mood, gratitude, the reflection (text, or play
 * the voice note), the prompt used and who it was shared with. The gratitude streak and a month
 * filter on top. Only the member's own entries.
 */
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const shiftMonth = (month: string, by: number) => {
  const d = new Date(`${month}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
};
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}T12:00:00Z`));
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

export function PastEntries({ spaceId, userId, today }: { spaceId: string; userId: string | null; today: string }) {
  const thisMonth = monthStart(today);
  const [month, setMonth] = useState(thisMonth);
  const entries = usePastEntries(spaceId, userId, month);
  const streak = useGratitudeStreak(spaceId, userId);

  return (
    <section className={s.past} aria-labelledby="past-h" id="past">
      <h2 className={s.h2} id="past-h">
        Your past entries
      </h2>
      {streak.data ? (
        <p className={s.muted}>
          {streak.data} day{streak.data === 1 ? '' : 's'} of gratitude in a row
        </p>
      ) : null}
      <div className={s.monthBar}>
        <button type="button" className={s.monthBtn} aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))}>
          ‹
        </button>
        <span className={s.monthName} aria-live="polite">
          {monthLabel(month)}
        </span>
        <button
          type="button"
          className={s.monthBtn}
          aria-label="Next month"
          disabled={month >= thisMonth}
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
        >
          ›
        </button>
      </div>
      {notLoaded(entries) ? (
        <LoadError what="your entries" reads={[entries]} />
      ) : !entries.data ? (
        <ScreenSkeleton label="Loading past entries" hero={false} rows={3} />
      ) : entries.data.length ? (
        <ul className={s.entries}>
          {entries.data.map((e) => (
            <Entry key={e.id} entry={e} />
          ))}
        </ul>
      ) : (
        <p className={s.muted}>No entries in {monthLabel(month)}.</p>
      )}
    </section>
  );
}

/** One entry. `by`: whose it is, when someone shared it with the reader (SHARED-WITH-YOU). */
export function Entry({ entry: e, by }: { entry: PastEntry; by?: string }) {
  const [playError, setPlayError] = useState(false);
  const mood = MOODS.find((m) => m.value === e.mood)?.label;
  const shared = sharedLine(e.share_with ?? []);

  async function play() {
    if (!e.voice_file_id) return;
    setPlayError(false);
    try {
      await new Audio(await fileLink(e.voice_file_id)).play();
    } catch {
      setPlayError(true);
    }
  }

  return (
    <li className={s.entry}>
      <div className={s.entryHead}>
        <span className={s.entryDay}>{by ? `${by} · ${dayLabel(e.day)}` : dayLabel(e.day)}</span>
        {mood && <span className={s.entryMood}>{mood}</span>}
      </div>
      {e.gratitude && (
        <p className={s.entryLine}>
          <span className={s.entryLabel}>Grateful for</span> {e.gratitude}
        </p>
      )}
      {e.prompt && <p className={s.prompt}>{e.prompt}</p>}
      {e.reflection && <p className={s.entryText}>{e.reflection}</p>}
      {(e.image_file_ids?.length ?? 0) > 0 && <EntryImages ids={e.image_file_ids!} />}
      {e.voice_file_id && (
        <div className={s.entryVoice}>
          <VoiceNote from={by ?? 'you'} seconds={e.voice?.duration_seconds ?? 60} onPlay={() => void play()} />
          {playError && (
            <p className={s.error} role="alert">
              This voice note won&apos;t play right now. Check your connection.
            </p>
          )}
        </div>
      )}
      <p className={s.entryShare}>{by ? alsoSharedWith(e.share_with ?? []) : shared ? `Shared with ${shared}` : 'Private'}</p>
    </li>
  );
}

/** MG-01: the entry's images from the old app, through short-lived links (the reader's own access). */
function EntryImages({ ids }: { ids: string[] }) {
  const links = useQuery({
    queryKey: ['journal-images', ids],
    staleTime: 8 * 60_000, // links work for 10 minutes
    queryFn: () => Promise.all(ids.map((id) => fileLink(id))),
  });
  if (links.isError) return <p className={s.muted}>This entry&apos;s photos won&apos;t load right now.</p>;
  return (
    <div className={s.entryImages}>
      {ids.map((id, i) =>
        links.data?.[i] ? (
          <img key={id} src={links.data[i]} alt={`Photo ${i + 1} of ${ids.length} from this entry`} loading="lazy" className={s.entryImage} />
        ) : (
          <span key={id} className={s.entryImage} aria-hidden="true" />
        ),
      )}
    </div>
  );
}
