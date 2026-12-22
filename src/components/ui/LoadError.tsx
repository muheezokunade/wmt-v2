import { useQueryClient } from '@tanstack/react-query';
import { notLoaded, type Read } from '../../lib/loaded';
import { retrySlowReads } from '../../lib/slowReads';
import { Button } from './Button';
import s from './LoadError.module.css';

/** UX-TRUTH: the one way a screen says it couldn't load something. "Try again" asks only for what's missing. */
export function LoadError({ what, reads }: { what: string; reads: Read[] }) {
  const client = useQueryClient();
  const missing = reads.filter(notLoaded);
  return (
    <div className={s.box} role="alert">
      <p className={s.text}>We couldn&apos;t load {what}. Check your connection and try again.</p>
      <Button variant="secondary" onClick={() => void retrySlowReads(client).then(() => (missing.length ? missing : reads).forEach((read) => void read.refetch()))}>
        Try again
      </Button>
    </div>
  );
}
