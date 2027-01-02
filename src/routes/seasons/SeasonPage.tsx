import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, Hero, Row, ScreenSkeleton, SubHeader, Toggle } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useProfile } from '../../lib/you';
import { useShareCard } from '../../components/useShareCard';
import { familyName, familyShortName, useMyFamily } from '../../lib/families';
import {
  leaderboardKey,
  ordinal,
  seasonDates,
  seasonPhase,
  setLeaderboardHidden,
  standingsKey,
  todayIn,
  useLeaderboardHidden,
  seasonCard,
  useSeasonStandings,
} from '../../lib/seasons';
import s from './Seasons.module.css';

/**
 * G-02 slice 2: a season (07 C12): the member's points and place, how points work, families by
 * average points per member and the top members. Nobody is shown at zero (season_standings lists
 * only those with points). A member can hide their name on individual leaderboards and still
 * take part. Finishers share their season as a card.
 */
export function Component() {
  const { id = '' } = useParams();
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const queryClient = useQueryClient();
  const standings = useSeasonStandings(id);
  const hidden = useLeaderboardHidden(userId);
  const profile = useProfile(userId);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const family = useMyFamily(space.id, userId);
  const { share, sheet } = useShareCard();
  const st = standings.data;

  async function toggleName(show: boolean) {
    if (!userId) return;
    setBusy(true);
    setNotice(null);
    try {
      await setLeaderboardHidden(userId, !show);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: leaderboardKey(userId) }),
        queryClient.invalidateQueries({ queryKey: standingsKey(id) }),
      ]);
    } catch {
      setNotice("We couldn't save that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!st) {
    return (
      <>
        <SubHeader title="Season" backTo="/community?tab=seasons" />
        <div className={s.body}>
          {notLoaded(standings) ? (
            <LoadError what="this season" reads={[standings]} />
          ) : (
            <ScreenSkeleton label="Loading the season" rows={4} />
          )}
        </div>
      </>
    );
  }

  const phase = seasonPhase(st.season, todayIn(profile.data?.time_zone));
  const me = st.me;
  const subline =
    phase === 'ended'
      ? `${seasonDates(st.season)} · Ended`
      : phase === 'coming'
        ? `${seasonDates(st.season)} · Starts soon`
        : `${seasonDates(st.season)} · ${st.days_left} ${st.days_left === 1 ? 'day' : 'days'} left`;
  const heroLine = me?.finished
    ? 'You finished the season on track.'
    : me?.place
      ? `${ordinal(me.place)} in WMT${me.family_place ? ` · your family is ${ordinal(me.family_place)}` : ''}`
      : phase === 'ended'
        ? 'No points this season.'
        : `Your first day on track adds ${st.season.points_on_track} points.`;
  const meInTop = st.top_members.some((m) => m.me);

  return (
    <>
      <SubHeader title={st.season.title} subline={subline} backTo="/community?tab=seasons" />
      <div className={s.body}>
        <div className={s.heroBleed}>
          <Hero sky label={phase === 'ended' ? 'YOUR FINAL POINTS' : 'YOUR POINTS'} value={String(me?.points ?? 0)} line={heroLine} />
        </div>
        {st.season.rule && <p className={s.muted}>{st.season.rule}</p>}
        <p className={s.muted}>
          {st.season.points_on_track} points for each day on track. Finish on track on 80% of the season&apos;s days for {st.season.points_finish} more.
        </p>

        <section className={s.section} aria-labelledby="season-families">
          <h2 id="season-families">Families</h2>
          {st.families.length === 0 ? (
            <p className={s.muted}>No family has points yet.</p>
          ) : (
            <ol className={s.list}>
              {st.families.map((f) => (
                <li key={f.id}>
                  <Row title={`${ordinal(f.place)} · ${familyName(f.name)}`} subline={`${f.members} ${f.members === 1 ? 'member' : 'members'} · average per member`} value={`${f.avg_points}`} />
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className={s.section} aria-labelledby="season-members">
          <h2 id="season-members">Members</h2>
          {st.top_members.length === 0 ? (
            <p className={s.muted}>No points yet. Each day on track adds {st.season.points_on_track}.</p>
          ) : (
            <ol className={s.list}>
              {st.top_members.map((m) => (
                <li key={`${m.place}-${m.name}-${m.me}`}>
                  <Row title={`${ordinal(m.place)} · ${m.me ? 'You' : m.name}`} value={`${m.points}`} />
                </li>
              ))}
            </ol>
          )}
          {me?.place && !meInTop && (
            <p className={s.muted}>
              You&apos;re {ordinal(me.place)} with {me.points} points.
            </p>
          )}
        </section>

        <section className={s.section} aria-label="Your name on leaderboards">
          <Toggle
            title="Show my name on leaderboards"
            subline="Off: members don’t see your name, here or on the leaderboard. On the leaderboard, your group’s owner and admins still do."
            checked={hidden.data === false}
            disabled={busy || hidden.data === undefined}
            onChange={(show) => void toggleName(show)}
          />
        </section>

        {phase === 'ended' && me?.finished && (
          <div className={s.actions}>
            <Button
              block
              onClick={() => share(seasonCard(st, family.data && familyShortName(family.data.name)))}
            >
              Share my season
            </Button>
          </div>
        )}
        {notice && (
          <p className={s.muted} role="status">
            {notice}
          </p>
        )}
        <p className={s.muted}>Points count days up to yesterday. {space.name ? `Everyone in ${space.name} takes part.` : ''}</p>
      </div>
      {sheet}
    </>
  );
}
