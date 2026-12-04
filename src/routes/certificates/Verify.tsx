import { useParams } from 'react-router-dom';
import { PublicPage } from '../public/PublicPage';
import { issuedOn, useVerifiedCertificate } from '../../lib/certificates';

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
        lead={`There is no WMT certificate with the code ${code.toUpperCase()}. Check the code on the certificate and try again.`} />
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
