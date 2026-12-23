import { notLoaded } from '../../lib/loaded';
import { EmptyState, LoadError, Row, ScreenSkeleton } from '../../components/ui';
import { useProfile } from '../../lib/you';
import { ordinal, seasonDates, seasonPhase, todayIn, useSeasons, useSeasonStandings, type Season } from '../../lib/seasons';
import s from './Seasons.module.css';

/**
 * G-02 slice 2: Community → Seasons. The running season first, with the member's points and place,
 * then the ones coming and the ones that ended. Everyone in the Space takes part (07 C12).
 */
export function SeasonsTab({ spaceId, userId }: { spaceId: string; userId: string | null }) {
  const seasons = useSeasons(spaceId);
  const profile = useProfile(userId);
  const today = todayIn(profile.data?.time_zone);
  const list = seasons.data ?? [];
  const running = list.find((x) => seasonPhase(x, today) === 'running') ?? null;
  const standings = useSeasonStandings(running?.id ?? null);

  if (notLoaded(seasons)) return <LoadError what="the seasons" reads={[seasons]} />;
  if (!seasons.data) return <ScreenSkeleton label="Loading seasons" hero={false} rows={3} />;
  if (list.length === 0) {
    return <EmptyState art="season">No season is running yet. When the next one starts, it shows here, and everyone in WMT takes part.</EmptyState>;
  }

  const me = standings.data?.me;
  const others = list.filter((x) => x.id !== running?.id);
  const line = (x: Season) => {
    const phase = seasonPhase(x, today);
    return `${seasonDates(x)} · ${phase === 'ended' ? 'Ended' : phase === 'coming' ? 'Coming' : 'Now'}`;
  };
  return (
    <div>
      {running && (
        <section className={s.section} aria-labelledby="season-now">
          <h2 id="season-now">Now</h2>
          <ul className={s.list}>
            <li>
              <Row
                to={`/community/seasons/${running.id}`}
                title={running.title}
                subline={
                  standings.data
                    ? `${standings.data.days_left} ${standings.data.days_left === 1 ? 'day' : 'days'} left · ${me?.points ?? 0} points${me?.place ? ` · ${ordinal(me.place)}` : ''}`
                    : seasonDates(running)
                }
              />
            </li>
          </ul>
        </section>
      )}
      {others.length > 0 && (
        <section className={s.section} aria-labelledby="season-others">
          <h2 id="season-others">{running ? 'Other seasons' : 'Seasons'}</h2>
          <ul className={s.list}>
            {others.map((x) => (
              <li key={x.id}>
                <Row to={`/community/seasons/${x.id}`} title={x.title} subline={line(x)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
