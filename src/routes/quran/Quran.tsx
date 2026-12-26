import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ButtonLink, SubHeader } from '../../components/ui';
import { useQuran, useQuranCircle, writeQuran, type QuranWrite, readingWeeksKey } from '../../lib/quran';
import { useReaderPlace } from '../../lib/quranReaderPlace';
import { useRevisionAyahs } from '../../lib/quranAyah';
import { shareCardsKey, useMyShareCards } from '../../lib/shareCards';
import { CircleChecks, CircleList, CircleWorkspace } from './Circle';
import { QuranPersonal } from './Personal';
import { FocusNightOnHome } from './FocusNight';
import { focusNightEnabled } from '../../lib/focusNight';
import { ChallengeOnHome } from './Challenges';
import { focusChallengesEnabled } from '../../lib/focusChallenges';
import { PlanOnHome } from './QuranPlan';
import { RamadanOnHome } from './Ramadan';
import { ramadanEnabled } from '../../lib/ramadan';
import { quranPlanEnabled } from '../../lib/quranPlan';
import { QuranRevision } from './Revision';
import s from './Quran.module.css';

const SPACE_ACTIONS = new Set(['save_quran_profile', 'log_quran_pages', 'log_quran_hifdh', 'create_quran_circle']);

export function Quran({ screen = 'overview' }: { screen?: 'overview' | 'revision' | 'recitation' }) {
  const quran = useQuran();
  const cards = useMyShareCards(quran.space, quran.user);
  const place = useReaderPlace(quran.space, quran.user, screen === 'overview');
  const client = useQueryClient();
  const [parameters, setParameters] = useSearchParams();
  const selected = parameters.get('circle');
  const [browse, setBrowse] = useState(false);
  const circle = quran.data?.circles.find((item) => item.id === selected && item.status === 'active')
    ?? quran.data?.circles.find((item) => item.status === 'active');
  const details = useQuranCircle(circle?.id, quran.user);
  const savedAyahs = useRevisionAyahs(quran.space, quran.user, screen === 'revision');

  const revisionReads = circle ? [details, savedAyahs] : [savedAyahs];

  const save: QuranWrite = async (action, args) => {
    const data = await writeQuran(action, SPACE_ACTIONS.has(action) ? { ...args, p_space: quran.space } : args);
    await Promise.all([
      client.invalidateQueries({ queryKey: ['quran', quran.space, quran.user] }),
      client.invalidateQueries({ queryKey: readingWeeksKey(quran.space, quran.user) }),
      client.invalidateQueries({ queryKey: ['quran-circle', circle?.id, quran.user] }),
      // Today's pages can finish a khatm.
      client.invalidateQueries({ queryKey: shareCardsKey(quran.space, quran.user ?? null) }),
    ]);
    return data;
  };
  const select = (id: string) => { setParameters({ circle: id }, { replace: true }); setBrowse(false); };
  const quranPath = (suffix = '') => '/grow/quran' + suffix + (circle ? '?circle=' + circle.id : '');
  if (notLoaded(quran)) return <div className={s.body}><LoadError what="your Qur’an progress" reads={[quran]} /></div>;
  if (quran.isPending) return <p className={s.body} role="status">Loading Qur’an progress…</p>;
  if (!quran.data) return <p className={s.body}>Qur’an isn’t available here yet.</p>;

  if (screen === 'revision') return <>
    <SubHeader title="Revision" subline={circle?.name} backTo={quranPath()} />
    <div className={s.body}>
      {/* What's due can come from a circle check, so nothing is counted until both have answered. */}
      {revisionReads.some(notLoaded) ? <LoadError what="your revision" reads={revisionReads} />
        : revisionReads.some((read) => read.data === undefined) ? <p role="status">Loading your revision…</p>
          : <QuranRevision progress={quran.data.progress} logs={quran.data.logs}
            checks={details.data?.checks} user={quran.user} save={save} savedAyahs={savedAyahs.data} />}
    </div>
  </>;

  if (screen === 'recitation') return <>
    <SubHeader title="Recitation check" subline={circle?.name} backTo={quranPath()} />
    <div className={s.body}>
      {!circle || circle.role === 'member' ? <div className={s.block}>
          <p>Only circle checkers use this screen.</p>
          <ButtonLink variant="secondary" to={quranPath()}>Back to Qur’an</ButtonLink>
        </div>
        : notLoaded(details) ? <LoadError what="the recitations" reads={[details]} />
          : details.data ? <CircleChecks circle={circle} details={details.data} user={quran.user} save={save} />
            : <p role="status">Loading recitations…</p>}
    </div>
  </>;

  return (
    <div className={s.body}>
      <QuranPersonal progress={quran.data.progress} revisionTo={quranPath('/revision')} save={save} place={place.data} khatm={cards.khatm}
        logs={quran.data.logs} space={quran.space} user={quran.user}
        focus={focusNightEnabled || focusChallengesEnabled || quranPlanEnabled || ramadanEnabled ? <>
          {ramadanEnabled && <RamadanOnHome space={quran.space} user={quran.user} />}
          {quranPlanEnabled && <PlanOnHome space={quran.space} user={quran.user} />}
          {focusNightEnabled && <FocusNightOnHome space={quran.space} user={quran.user} />}
          {focusChallengesEnabled && <ChallengeOnHome space={quran.space} user={quran.user} />}
        </> : undefined} />
      <h2 className={s.sectionLabel} id="quran-circle">Your Qur’an circle</h2>
      <section className={`${s.block} ${s.lookCircle}`} aria-labelledby="quran-circle">
        {circle && !browse ? <>
          {notLoaded(details) && <LoadError what="this circle" reads={[details]} />}
          {details.isPending && <p role="status">Loading the circle…</p>}
          {details.data && <CircleWorkspace key={circle.id} circle={circle} details={details.data} user={quran.user} save={save} checkTo={quranPath('/check')} />}
          <div><Button variant="secondary" onClick={() => setBrowse(true)}>Browse circles</Button></div>
        </> : <>
          <p className={s.muted}>Members can see your weekly page total once you join.</p>
          <CircleList circles={quran.data.circles} onSelect={select} save={save} />
        </>}
      </section>
    </div>
  );
}
