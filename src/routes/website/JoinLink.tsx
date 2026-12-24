import { Link } from 'react-router-dom';
import { joinSoon, useJoinOpen } from '../../lib/joinOpen';

/** Every "Join WMT 2027" button outside the home page: until sign-ups open, it says when they do. */
export function JoinLink({ className }: { className?: string }) {
  const { open } = useJoinOpen();
  return <Link className={className} to="/join/2027">{open ? 'Join WMT 2027' : joinSoon()}</Link>;
}
