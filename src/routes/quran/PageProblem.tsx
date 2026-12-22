import { ButtonLink, LoadError } from '../../components/ui';
import type { Read } from '../../lib/loaded';
import { ReaderPageUnavailable } from '../../lib/quranReader';
import s from './PageProblem.module.css';

/** N-71: a page of the Mushaf that didn't load, said the same way in the reader and in Memorise. */
export function PageProblem({ read, logTo }: { read: Read & { error: unknown }; logTo: string }) {
  return <div className={s.problem}>
    {read.error instanceof ReaderPageUnavailable
      ? <p role="status">This page isn’t available on the test server.</p>
      : <LoadError what="this page" reads={[read]} />}
    <ButtonLink variant="secondary" to={logTo}>Log pages I read elsewhere</ButtonLink>
  </div>;
}
