import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { Button, ScreenSkeleton, SubHeader, LoadError, TextButton } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useAuth } from '../../lib/auth';
import { issuedOn, useMyCertificates, verifyUrl, type Certificate } from '../../lib/certificates';
import { canShareFile, certificateFileName, isStandaloneApp, renderCertificate } from '../../lib/certificateImage';
import { useProfile } from '../../lib/you';
import s from './Certificates.module.css';

/**
 * G-06: one certificate, with its code and the /verify address on it.
 * CERT-PDF (#27, 19 Dec): "Save as PDF or print" did nothing in the iPhone home-screen app, which
 * ignores window.print(). The certificate is now made as a picture on the phone (Muheez's background,
 * the Reviewer's layout) to save or share. Print stays only in a browser tab, where it works.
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
        <SubHeader title={c?.title ?? 'Certificate'} subline={c ? `Earned ${issuedOn(c.issued_at)}` : undefined} backTo="/you/certificates" />
      </div>
      <div className={s.body}>
        {!c ? (
          notLoaded(list) ? <LoadError what="this certificate" reads={[list]} /> : !list.data ? <ScreenSkeleton label="Loading the certificate" rows={2} /> : <p className={s.muted}>This certificate isn’t in your list.</p>
        ) : (
          <>
            {/* N-102: show the picture she saves and shares; the text version stands in until it's drawn, or if it can't be. */}
            <CertificatePicture c={c} firstName={profile.data?.first_name ?? null}>
            <article className={s.paper} aria-label={`Certificate: ${c.title}`}>
              <Logo variant="coloured-on-light" height={40} alt="We Move Tomorrow" />
              <p className={s.paperEyebrow}>CERTIFICATE</p>
              <h1 className={s.paperTitle}>{c.title}</h1>
              <p className={s.paperName}>{profile.data?.first_name ?? 'Member'}</p>
              {c.detail && <p className={s.paperDetail}>{c.detail}</p>}
              <p className={s.paperDate}>{issuedOn(c.issued_at)}</p>
              {/* N-103: the code once, inside the address that checks it. */}
              <p className={s.paperCode}>Check it at {verifyUrl(c.code).replace(/^https?:\/\//, '')}</p>
              {c.revoked_at && <p className={s.withdrawn}>Withdrawn: no longer valid</p>}
            </article>
            </CertificatePicture>
            <SaveCertificate c={c} firstName={profile.data?.first_name ?? null} />
          </>
        )}
      </div>
    </>
  );
}

/** Withdrawn certificates keep the text version, which says so. */
const picture = (c: Certificate) => !c.revoked_at;

/**
 * N-102: the certificate as she'll share it (Muheez's background and seal, her name), drawn once on the phone. Until
 * it's ready, or where a phone can't draw it, the text version below shows instead.
 */
function CertificatePicture({ c, firstName, children }: { c: Certificate; firstName: string | null; children: ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!picture(c)) return undefined;
    let gone = false;
    let made: string | null = null;
    renderCertificate(c, firstName)
      .then(async (blob) => {
        if (gone) return;
        made = URL.createObjectURL(blob);
        // The text version stays until the picture can be painted; its frame used to show empty for a moment.
        const ready = new Image();
        ready.src = made;
        await ready.decode?.();
        if (!gone) setUrl(made);
      })
      .catch(() => undefined);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); setUrl(null); };
  }, [c, firstName]);
  if (!url) return <>{children}</>;
  return <img className={s.picture} src={url} alt={`Certificate: ${c.title}, for ${(firstName ?? '').trim() || 'Member'}, ${issuedOn(c.issued_at)}`} width={1491} height={1055} />;
}

/** Save the certificate as a picture, share it where the phone can, and print only in a browser tab. */
function SaveCertificate({ c, firstName }: { c: Certificate; firstName: string | null }) {
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareable] = useState(() => canShareFile(new File([''], certificateFileName(c.code), { type: 'image/png' })));
  const standalone = isStandaloneApp();
  const withdrawn = Boolean(c.revoked_at);

  async function make(action: 'save' | 'share') {
    setBusy(action);
    setError(null);
    try {
      const blob = await renderCertificate(c, firstName);
      const file = new File([blob], certificateFileName(c.code), { type: 'image/png' });
      if (action === 'share') {
        await navigator.share({ files: [file], title: c.title });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (err) {
      // Closing the share sheet isn't a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError('Couldn’t make the certificate. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={`${s.actions} ${s.noPrint}`}>
      {shareable && (
        <Button block onClick={() => void make('share')} disabled={withdrawn || busy !== null}>
          {busy === 'share' ? 'Making it…' : 'Share certificate'}
        </Button>
      )}
      <Button block variant={shareable ? 'secondary' : 'primary'} onClick={() => void make('save')} disabled={withdrawn || busy !== null}>
        {busy === 'save' ? 'Making it…' : 'Save as picture'}
      </Button>
      {/* N-103: Share first, then Save, with room between; Print is a quiet link where it works. */}
      {!standalone && (
        <TextButton className={s.print} onClick={() => window.print()} disabled={withdrawn}>
          Print
        </TextButton>
      )}
      {error && (
        <p className={s.muted} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
