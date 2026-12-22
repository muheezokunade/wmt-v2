import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PublicPage } from '../public/PublicPage';
import site from '../website/Website.module.css';
import { issuedOn, useVerifiedCertificate } from '../../lib/certificates';

/** N-141: somewhere to try again, for someone who only has the certificate in front of them. */
function TryACode({ code }: { code: string }) {
  const navigate = useNavigate();
  const [typed, setTyped] = useState(code.toUpperCase());
  const tidy = typed.trim().toUpperCase();
  return (
    <>
      <form className={site.check} onSubmit={(e) => { e.preventDefault(); if (tidy) navigate('/verify/' + encodeURIComponent(tidy)); }}>
        <label htmlFor="certificate-code">Certificate code</label>
        <input id="certificate-code" value={typed} maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className={site.button}>Check</button>
      </form>
      <p><Link className={site.termsLink} to="/contact">Contact WMT</Link></p>
    </>
  );
}

/** G-06 (07 C11): anyone can check a WMT certificate by its code. Shows only what it certifies. */
export function Component() {
  const { code = '' } = useParams();
  const check = useVerifiedCertificate(code);
  const c = check.data;

  if (check.isLoading) {
    return <PublicPage documentTitle="Verify a certificate" eyebrow="Certificate check" title="Checking…" lead={`Code ${code.toUpperCase()}`} />;
  }
  if (check.isError) {
    return (
      <PublicPage documentTitle="Verify a certificate" eyebrow="Certificate check" title="We couldn't check it just now"
        lead="Check your connection and try again in a minute." />
    );
  }
  if (!c) {
    return (
      <PublicPage documentTitle="Verify a certificate" eyebrow="Certificate check" title="No certificate with this code"
        lead={`There is no WMT certificate with the code ${code.toUpperCase()}. Check the code on the certificate and type it again.`}>
        <TryACode key={code} code={code} />
      </PublicPage>
    );
  }
  return (
    <PublicPage
      documentTitle="Verify a certificate"
      eyebrow={c.valid ? 'Certificate verified' : 'Certificate no longer valid'}
      title={c.valid ? `${c.first_name}: ${c.title}` : 'This certificate was withdrawn'}
      lead={
        c.valid
          ? `${c.first_name} earned the ${c.title} in ${c.space} on ${issuedOn(c.issued_at)}.`
          : `The certificate with this code was issued by ${c.space} and has since been withdrawn.`
      }
      meta={`Code ${c.code}${c.detail && c.valid ? ` · ${c.detail}` : ''}`}
    />
  );
}
