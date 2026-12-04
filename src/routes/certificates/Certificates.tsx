import { Link } from 'react-router-dom';
import { SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { issuedOn, useMyCertificates } from '../../lib/certificates';
import s from './Certificates.module.css';

/** G-06: your certificates, newest first; each opens to print or save as PDF. */
export function Component() {
  const auth = useAuth();
  const list = useMyCertificates(auth.user?.id ?? null);
  return (
    <>
      <SubHeader title="Certificates" subline="Belts and milestones, each with a public code" backTo="/you" />
      <div className={s.body}>
        {list.isError && (
          <p className={s.muted} role="alert">
            We couldn&apos;t load your certificates. Check your connection.
          </p>
        )}
        {list.data && list.data.length === 0 && (
          <p className={s.muted}>Your first certificate comes with your Yellow belt, at 1,000 XP, or a 30-day streak.</p>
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
      </div>
    </>
  );
}
