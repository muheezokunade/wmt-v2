import { useParams } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { Button, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { issuedOn, useMyCertificates, verifyUrl } from '../../lib/certificates';
import { useProfile } from '../../lib/you';
import s from './Certificates.module.css';

/**
 * G-06: one certificate, laid out to print. "Save as PDF" opens the browser's print, where every
 * phone and computer can save a PDF; the code and the /verify address are on it.
 */
export function Component() {
  const { id } = useParams();
  const auth = useAuth();
  const list = useMyCertificates(auth.user?.id ?? null);
  const profile = useProfile(auth.user?.id ?? null);
  const c = list.data?.find((x) => x.id === id);

  return (
    <>
      <div className={s.noPrint}>
        <SubHeader title="Certificate" subline={c?.code} backTo="/you/certificates" />
      </div>
      <div className={s.body}>
        {!c ? (
          list.isLoading ? <ScreenSkeleton label="Loading the certificate" rows={2} /> : <p className={s.muted}>This certificate isn’t in your list.</p>
        ) : (
          <>
            <article className={s.paper} aria-label={`Certificate: ${c.title}`}>
              <Logo variant="coloured-on-light" height={40} alt="We Move Tomorrow" />
              <p className={s.paperEyebrow}>CERTIFICATE</p>
              <h1 className={s.paperTitle}>{c.title}</h1>
              <p className={s.paperName}>{profile.data?.first_name ?? 'Member'}</p>
              {c.detail && <p className={s.paperDetail}>{c.detail}</p>}
              <p className={s.paperDate}>{issuedOn(c.issued_at)}</p>
              <p className={s.paperCode}>
                Check it at {verifyUrl(c.code).replace(/^https?:\/\//, '')}
                <br />
                Code {c.code}
              </p>
              {c.revoked_at && <p className={s.withdrawn}>Withdrawn: no longer valid</p>}
            </article>
            <div className={`${s.actions} ${s.noPrint}`}>
              <Button block onClick={() => window.print()} disabled={Boolean(c.revoked_at)}>
                Save as PDF or print
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
