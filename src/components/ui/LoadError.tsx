import { useQueryClient } from '@tanstack/react-query';
import { notLoaded, type Read } from '../../lib/loaded';
import { retrySlowReads } from '../../lib/slowReads';
import { Button, TextButton } from './Button';
import s from './LoadError.module.css';

/**
 * UX-TRUTH: the one way a screen says it couldn't load something. "Try again" asks only for what's missing.
 * A read that failed: what's missing and a way to try again. `strip` (B-01, Reviewer 22 Dec) is one slim line for a
 * part of a page that still works, so the rest of the page stays first.
 */
export function LoadError({ what, reads, strip = false }: { what: string; reads: Read[]; strip?: boolean }) {
  const client = useQueryClient();
  const missing = reads.filter(notLoaded);
  const again = () => void retrySlowReads(client).then(() => (missing.length ? missing : reads).forEach((read) => void read.refetch()));
  if (strip) {
    return (
      <div className={s.strip} role="alert">
        <p className={s.stripText}>We couldn&apos;t load {what}.</p>
        <TextButton className={s.stripButton} onClick={again}>Try again</TextButton>
      </div>
    );
  }
  return (
    <div className={s.box} role="alert">
      <p className={s.text}>We couldn&apos;t load {what}. Check your connection and try again.</p>
      <Button variant="secondary" onClick={again}>
        Try again
      </Button>
    </div>
  );
}
