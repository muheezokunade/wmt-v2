import { notLoaded } from '../../lib/loaded';
import { ButtonLink, EmptyState, LoadError, Row, ScreenSkeleton, skyEnd } from '../../components/ui';
import { initials } from '../../lib/families';
import { useProfile } from '../../lib/you';
import { ordinal, seasonDates, seasonPhase, todayIn, useSeasons, useSeasonStandings, type Season, type SeasonStandings } from '../../lib/seasons';
import s from './Seasons.module.css';

/**
 * G-02 slice 2; approved board, 22 Dec: Community → Seasons. The member's place in the running season is the big
 * number, with their points and the days left; then the top of the table with them in it, how points work, and the
 * seasons coming and past. Everyone in the Space takes part (07 C12).
 */
export function SeasonsTab({ spaceId, userId }: { spaceId: string; userId: string | null }) {
  const seasons = useSeasons(spaceId);
  const profile = useProfile(userId);
  const today = todayIn(profile.data?.time_zone);
  const list = seasons.data ?? [];
  const running = list.find((x) => seasonPhase(x, today) === 'running') ?? null;
  const standings = useSeasonStandings(running?.id ?? null);

  if (notLoaded(seasons)) return <div className={s.body}><LoadError what="the seasons" reads={[seasons]} /></div>;
  if (!seasons.data) return <div className={s.body}><ScreenSkeleton label="Loading seasons" rows={3} /></div>;
  if (list.length === 0) {
    return <div className={s.body}><EmptyState art="season">No season is running yet. When the next one starts, it shows here, and everyone in WMT takes part.</EmptyState></div>;
  }

  const coming = list.filter((x) => seasonPhase(x, today) === 'coming');
  const past = list.filter((x) => seasonPhase(x, today) === 'ended');
  const rows = (title: string, items: Season[]) => items.length > 0 && (
    <section className={s.section} aria-label={title}>
      <h2 className={s.caps}>{title}</h2>
      <ul className={s.list}>
        {items.map((x) => <li key={x.id}><Row to={`/community/seasons/${x.id}`} title={x.title} subline={seasonDates(x)} /></li>)}
      </ul>
    </section>
  );
  return (
    <div className={s.body}>
      {running && (
        <>
          <Place season={running} standings={standings.data} today={today} />
          {notLoaded(standings) ? <LoadError what="this season's table" reads={[standings]} /> : standings.data && <Table standings={standings.data} myInitials={initials(profile.data?.first_name ?? null)} />}
          <ul className={s.list}>
            <li><Row to={`/community/seasons/${running.id}`} title="How points work" subline="What earns points this season" /></li>
          </ul>
        </>
      )}
      {rows('Coming up', coming)}
      {rows('Past seasons', past)}
    </div>
  );
}

/** "12th": the member's place, or their points while they have no place yet. */
function Place({ season, standings, today }: { season: Season; standings: SeasonStandings | undefined; today: string }) {
  const me = standings?.me;
  const day = (iso: string) => Date.parse(iso) / 86_400_000;
  const days = day(season.ends_on) - day(season.starts_on) + 1;
  const gone = Math.min(days, day(today) - day(season.starts_on) + 1);
  // The person just above, when the table reaches down to them.
  const mine = standings?.top_members.findIndex((m) => m.me) ?? -1;
  const above = mine > 0 ? standings?.top_members[mine - 1] : undefined;
  const points = me?.points ?? 0;
  return (
    <section className={s.place} aria-label={season.title} data-sky-end="" ref={skyEnd}>
      <h2 className={s.caps}>{season.title}{standings && ` · ${standings.days_left} ${standings.days_left === 1 ? 'day' : 'days'} left`}</h2>
      {me?.place ? <p className={s.number}><span>{me.place}<small>{ordinal(me.place).slice(String(me.place).length)}</small></span></p>
        : standings && <p className={s.number}><span>{points}</span> points</p>}
      <div className={s.progress} role="img" aria-label={`Day ${gone} of ${days}`}><span style={{ width: `${(gone / days) * 100}%` }} /></div>
      {standings && (
        <p className={s.line}>
          {me?.place ? <><strong>{points} {points === 1 ? 'point' : 'points'}</strong>{above && above.points > points && ` · ${above.points - points + 1} more to pass ${above.name === 'A member' ? 'the next member' : above.name}`}</>
            : `Your first day on track adds ${standings.season.points_on_track} points.`}
        </p>
      )}
      <div className={s.button}><ButtonLink to={`/community/seasons/${season.id}`} block>See the whole table</ButtonLink></div>
    </section>
  );
}

/** The top three, then the member and who is beside them, as far as the table reaches. */
function Table({ standings, myInitials }: { standings: SeasonStandings; myInitials: string }) {
  const top = standings.top_members;
  const me = standings.me;
  const at = top.findIndex((m) => m.me);
  const near = at < 0 ? [] : top.slice(Math.max(3, at - 1), at + 2);
  const first = top.slice(0, 3);
  const mine = at < 0 && me?.place ? [{ name: 'You', points: me.points, place: me.place, me: true }] : [];
  const rest = [...near, ...mine];
  const gap = rest.length > 0 && (mine.length > 0 ? me!.place! > 4 : Math.max(3, at - 1) > 3);
  const row = (m: SeasonStandings['top_members'][number]) => (
    <li key={`${m.place}-${m.name}-${m.me}`} className={m.me ? `${s.row} ${s.mine}` : s.row}>
      <span className={s.rank}>{m.place}</span>
      <span className={s.face} aria-hidden="true">{m.me ? myInitials : m.name === 'A member' ? '·' : initials(m.name)}</span>
      <span className={s.name}>{m.me ? 'You' : m.name}</span>
      <strong>{m.points}</strong>
    </li>
  );
  return (
    <section className={s.table} aria-labelledby="season-table">
      <div className={s.tableHead}><h2 id="season-table">The table</h2><span>points</span></div>
      {first.length === 0 ? <p className={s.none}>No points yet. Each day on track adds {standings.season.points_on_track}.</p> : (
        <ol>
          {first.map(row)}
          {gap && <li className={s.gap} aria-hidden="true">···</li>}
          {rest.map(row)}
        </ol>
      )}
    </section>
  );
}
