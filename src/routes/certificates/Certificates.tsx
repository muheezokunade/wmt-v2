import { Link } from 'react-router-dom';
import { FlatMedal } from '../../components/medal/MedalPicture';
import { SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useMyDay } from '../../lib/today';
import { issuedOn, useMyCertificates } from '../../lib/certificates';
import { medalCase, medalLeft, medalsEnabled } from '../../lib/medals';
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
  const ahead = list.data ? medalCase(list.data).ahead : [];
  return (
    <>
      <SubHeader title="Medals and certificates" subline="Belts and milestones, each with a public code" backTo="/you" />
      <div className={s.body}>
        {list.isError && (
          <p className={s.muted} role="alert">
            We couldn&apos;t load your certificates. Check your connection.
          </p>
        )}
        {/* UI audit finding 34: show what's coming, and how far away it is. */}
        {list.data && list.data.length === 0 && (
          <div className={s.locked} aria-label="Yellow belt certificate, not earned yet">
            <div className={s.lockedPaper} aria-hidden="true">
              <span className={s.lockedKicker}>CERTIFICATE</span>
              <span className={s.lockedTitle}>Yellow belt</span>
              <span className={s.lockedLine}>We Move Tomorrow</span>
            </div>
            <div className={s.lockedTrack} role="progressbar" aria-label="XP toward the Yellow belt" aria-valuemin={0} aria-valuemax={1000} aria-valuenow={Math.min(xp, 1000)}>
              <span style={{ width: `max(4px, ${Math.min(100, xp / 10)}%)` }} />
            </div>
            <p className={s.muted}>
              {fmt(Math.max(0, 1000 - xp))} XP to your first certificate (the Yellow belt), or a 30-day streak.
            </p>
          </div>
        )}
        <ul className={s.list}>
          {(list.data ?? []).map((c) => (
            <li key={c.id}>
              <Link to={`/you/certificates/${c.id}`} className={s.row}>
                <span className={s.rowTitle}>
                  {c.title}
                  {c.revoked_at && <span className={s.tag}>WITHDRAWN</span>}
                </span>
                <span className={s.rowSub}>
                  {issuedOn(c.issued_at)} · {c.code}
                </span>
              </Link>
            </li>
          ))}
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
                  <span className={s.aheadMedal}><FlatMedal medal={m} /></span>
                  <span className={s.aheadText}>
                    <span className={s.rowTitle}>{m.title}</span>
                    <span className={s.rowSub}>{m.how}{medalLeft(m, stats) ? ` · ${medalLeft(m, stats)}` : ''}</span>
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
