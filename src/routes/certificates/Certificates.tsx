import { notLoaded } from '../../lib/loaded';
import { Link } from 'react-router-dom';
import { MedalArt } from '../../components/medal/MedalArt';
import { FlatMedal } from '../../components/medal/MedalPicture';
import { artFor } from '../../lib/medalArt';
import { LoadError, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useMyDay } from '../../lib/today';
import { issuedOn, useMyCertificates } from '../../lib/certificates';
import { medalCase, medalProgress, medalsEnabled, type Medal } from '../../lib/medals';
import s from './Certificates.module.css';

const fmt = (n: number) => n.toLocaleString('en-GB');

/**
 * G-06: your certificates, newest first; each opens to print or save as PDF. SHOW-REWARDS: then every belt and
 * streak still to earn, what its medal looks like and what it takes, and (with medals on) the way to the case.
 */
export function Component() {
  const auth = useAuth();
  const list = useMyCertificates(auth.user?.id ?? null);
  const space = useSpace();
  const stats = useMyDay(space.id, auth.user?.id ?? null).data?.stats;
  const xp = stats?.xp ?? 0;
  const { earned, ahead } = list.data ? medalCase(list.data) : { earned: [] as Medal[], ahead: [] as Medal[] };
  const medalOf = (id: string) => earned.find((m) => m.id === id);
  return (
    <>
      <SubHeader title="Medals and certificates" subline="Belts and milestones you can share" backTo="/you" />
      <div className={s.body}>
        {notLoaded(list) && <LoadError what="your certificates" reads={[list]} />}
        {/* UI audit finding 34: show what's coming, and how far away it is. N-86: clearly not earned yet. */}
        {list.data && list.data.length === 0 && (
          <div className={s.locked} aria-label="Next certificate: Yellow belt, not earned yet">
            <div className={s.lockedPaper}>
              <span className={s.lockedKicker}><LockIcon /> NEXT CERTIFICATE</span>
              <span className={s.lockedTitle}>Yellow belt</span>
              <span className={s.lockedLine}>{fmt(Math.max(0, 1000 - xp))} XP to go, or 30 days in a row</span>
              <div className={s.lockedTrack} role="progressbar" aria-label="XP toward the Yellow belt" aria-valuemin={0} aria-valuemax={1000} aria-valuenow={Math.min(xp, 1000)}>
                <span style={{ width: `max(4px, ${Math.min(100, xp / 10)}%)` }} />
              </div>
            </div>
          </div>
        )}
        {/* N-104: what you have looks like what it is: its medal, and a way in to its certificate. */}
        <ul className={s.list}>
          {(list.data ?? []).map((c) => {
            const medal = medalOf(c.id);
            const art = medal ? artFor(medal) : null;
            return (
              <li key={c.id}>
                <Link to={`/you/certificates/${c.id}`} className={`${s.row} ${s.earnedRow}`}>
                  <span className={s.aheadMedal} aria-hidden="true">{art ? <MedalArt art={art} /> : medal ? <FlatMedal medal={medal} /> : null}</span>
                  <span className={s.aheadText}>
                    <span className={s.rowTitle}>
                      {c.title}
                      {c.revoked_at && <span className={s.tag}>WITHDRAWN</span>}
                    </span>
                    <span className={s.rowSub}>{issuedOn(c.issued_at)} · View certificate</span>
                  </span>
                  <Chevron />
                </Link>
              </li>
            );
          })}
        </ul>
        {medalsEnabled && list.data && (
          <Link to="/you/medals" className={s.row}>
            <span className={s.rowTitle}>See every medal</span>
            <span className={s.rowSub}>Yours in colour, to turn over, and the ones still ahead</span>
          </Link>
        )}
        {ahead.length > 0 && (
          <section aria-labelledby="still-to-earn">
            <h2 id="still-to-earn" className={s.h2}>Still to earn</h2>
            <ul className={s.ahead}>
              {ahead.map((m) => (
                <li key={m.id} className={s.aheadRow}>
                  <span className={s.aheadMedal} aria-hidden="true">{(() => { const art = artFor(m); return art ? <MedalArt art={art} locked /> : <FlatMedal medal={m} />; })()}</span>
                  <span className={s.aheadText}>
                    <span className={s.rowTitle}>{m.title}</span>
                    <span className={s.rowSub}>{medalProgress(m, stats)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

const LockIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);
const Chevron = () => (
  <svg className={s.chevron} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 6 6 6-6 6" />
  </svg>
);
