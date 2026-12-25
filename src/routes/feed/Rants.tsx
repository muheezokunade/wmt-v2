import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LoadError, ScreenSkeleton } from '../../components/ui';
import { LucideImage, LucideMic, LucideUser } from '../../components/ui/lucide';
import { useMyInitials } from '../../lib/you';
import { communitySession, useCommunityWrite, useFeed, type CommunityFeed, type CommunityWrite } from '../../lib/community';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { FeedView } from './Feed';
import r from './Rants.module.css';
import f from './Feed.module.css';

const NEW_RANT = '/community/new?kind=rant';

/** RANTS-PAGE: "Let it out" at the top of the Rants page: write, record or add a photo, each opening a new rant. */
export function LetItOut({ initials }: { initials?: string }) {
  // One field, as Muheez asked: the member's own picture, "Write a rant", then the microphone and the photo inside it.
  return (
    <section className={r.letItOut} aria-labelledby="let-it-out">
      <h2 id="let-it-out">Let it out</h2>
      <div className={r.field}>
        <span className={`${f.startAvatar} ${r.fieldAvatar}`} aria-hidden="true">{initials || <LucideUser />}</span>
        <Link className={r.write} to={NEW_RANT}>Write a rant</Link>
        <Link className={r.inTool} to={`${NEW_RANT}&start=voice`} aria-label="Record a voice rant"><LucideMic size={18} /></Link>
        <Link className={r.inTool} to={`${NEW_RANT}&start=photo`} aria-label="Rant with a photo"><LucideImage size={18} /></Link>
      </div>
      <p>No name shown, unless you want it.</p>
    </section>
  );
}

/** RANTS-PAGE: the Rants tab's own view, separate so the previews can show it on sample data. */
export function RantsView({ feed, write, page, onPage, waiting, loadMedia, initials }: {
  initials?: string;
  feed: CommunityFeed | undefined;
  write: CommunityWrite;
  page: number;
  onPage: (page: number) => void;
  waiting?: ReactNode;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  return (
    <div className={r.page}>
      <FeedView look="rant" kind="rant" above={<LetItOut initials={initials} />} feed={feed} write={write} page={page} onPage={onPage} waiting={waiting} loadMedia={loadMedia} />
    </div>
  );
}

export function Rants() {
  const { id: space } = useSpace();
  const [session] = useState(communitySession);
  const [page, setPage] = useState(1);
  const feed = useFeed(space, 'rant', page, session, true);
  const write = useCommunityWrite();
  const initials = useMyInitials();
  return (
    <RantsView feed={feed.data} write={write} page={page} onPage={setPage} initials={initials}
      waiting={notLoaded(feed) ? <LoadError what="the rants" reads={[feed]} /> : <ScreenSkeleton label="Loading rants" hero={false} rows={4} />} />
  );
}
