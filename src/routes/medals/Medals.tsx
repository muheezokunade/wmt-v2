import { Link, Navigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Medal3D } from '../../components/medal/Medal3D';
import { MedalArt } from '../../components/medal/MedalArt';
import { artFor } from '../../lib/medalArt';
import { FlatMedal, MedalPicture } from '../../components/medal/MedalPicture';
import { Button, ButtonLink, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useMyCertificates } from '../../lib/certificates';
import { medalCase, medalDay, medalProgress, medalsEnabled } from '../../lib/medals';
import { useMyDay } from '../../lib/today';
import { useProfile } from '../../lib/you';
import s from './Medals.module.css';

/** What both screens need; `base` is where they are, so the preview can stand somewhere else. */
function useMedals() {
  const userId = useAuth().user?.id ?? null;
  const certificates = useMyCertificates(userId);
  const name = useProfile(userId).data?.first_name?.trim() || 'WMT member';
  return { certificates, name, userId };
}

/** /you/medals (G-18): hers, then what's ahead. */
export function Case({ base = '/you/medals', backTo = '/you' }: { base?: string; backTo?: string }) {
  const { certificates, name, userId } = useMedals();
  const space = useSpace();
  const stats = useMyDay(space.id, userId).data?.stats;
  const { earned, ahead } = medalCase(certificates.data ?? []);
  return (
    <>
      <SubHeader title="Medals" subline={earned.length ? `${earned.length} earned` : 'For belts, streaks and seasons'} backTo={backTo} />
      <div className={s.body}>
        {certificates.isPending && <ScreenSkeleton label="Loading your medals" hero={false} rows={4} />}
        {certificates.isError && !certificates.data && <Failed again={() => void certificates.refetch()} busy={certificates.isFetching} />}
        {certificates.data && (
          <>
            {earned.length === 0 && <p className={s.none}>Your first will be the Yellow belt, or 30 days in a row.</p>}
            {earned.length > 0 && (
              <ul className={s.grid}>
                {earned.map((m) => (
                  <li key={m.id}>
                    <Link to={`${base}/${m.id}`} className={s.medal}>
                      {(() => { const art = artFor(m); return art ? <MedalArt art={art} /> : <MedalPicture medal={m} name={name} />; })()}
                      <span className={s.title}>{m.title}</span>
                      <span className={s.line}>{medalDay(m.earned!.on)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {ahead.length > 0 && (
              <>
                <h2 className={s.h2}>Still to earn</h2>
                <ul className={s.grid}>
                  {ahead.map((m) => (
                    <li key={m.id} className={s.medal}>
                      {(() => { const art = artFor(m); return art ? <MedalArt art={art} locked /> : <FlatMedal medal={m} />; })()}
                      <span className={s.title}>{m.title}</span>
                      <span className={s.line}>{medalProgress(m, stats)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

const Failed = ({ again, busy }: { again: () => void; busy: boolean }) => (
  <div role="alert"><p>We couldn’t load your medals. Check your connection and try again.</p><Button variant="secondary" disabled={busy} onClick={again}>Try again</Button></div>
);

/** /you/medals/:id (G-18): one medal, to turn over and read. */
export function One({ base = '/you/medals' }: { base?: string }) {
  const { id } = useParams();
  const { certificates, name } = useMedals();
  const medal = medalCase(certificates.data ?? []).earned.find((m) => m.id === id);
  return (
    <>
      <SubHeader title={medal?.title ?? 'Medal'} subline={medal ? `Earned ${medalDay(medal.earned!.on)}` : undefined} backTo={base} />
      <div className={s.body}>
        {certificates.isPending && <ScreenSkeleton label="Loading your medal" hero rows={1} />}
        {certificates.isError && !certificates.data && <Failed again={() => void certificates.refetch()} busy={certificates.isFetching} />}
        {certificates.data && !medal && <div><p>That medal isn’t in your case.</p><ButtonLink to={base} variant="secondary">See your medals</ButtonLink></div>}
        {medal && (
          <div className={s.one}>
            {/* MEDAL-ART: Muheez's picture where the medal has one; the turning drawing for the rest. */}
            {(() => {
              const art = artFor(medal);
              return art ? <div className={s.oneArt}><MedalArt art={art} large label={`${medal.title} medal`} /></div> : <Medal3D key={medal.id} medal={medal} name={name} />;
            })()}
            {medal.earned!.detail && <p className={s.detail}>{medal.earned!.detail}</p>}
            <Link to={`/you/certificates/${medal.id}`} className={s.certificate}>See its certificate</Link>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * M-48, MEDALS-SWITCH: while the medal case is off (VITE_MEDALS), its addresses go to Medals and certificates, which
 * shows the same medals (what's earned, and what's still to earn) and each certificate. A medal notification
 * (its own server switch, `medals`) opens /you/medals/:id, which lands on that certificate, never an empty page.
 */
export function MedalsRoute() {
  return medalsEnabled ? <Case /> : <Navigate to="/you/certificates" replace />;
}
export function MedalRoute() {
  const { id } = useParams();
  return medalsEnabled ? <One /> : <Navigate to={id ? `/you/certificates/${id}` : '/you/certificates'} replace />;
}
