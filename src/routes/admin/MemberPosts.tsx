import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet } from '../../components/ui';
import type { AdminMember } from '../../lib/adminMembers';
import { countWords, hideRecentPosts, recentPostsKey, showRecentPosts, useRecentPosts } from '../../lib/recentPosts';
import s from './Admin.module.css';

const when = (iso: string) => {
  const at = new Date(iso);
  return `${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(at)} at ${new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(at).replace(' ', '')}`;
};

/**
 * HIDE-ALL: hides everything a member posted in the last 24 hours, and undoes exactly that. Shown only when there is something to
 * hide or to undo, and the server says nothing under 10, so a single anonymous post isn't given away. The Undo stays for 30 days, so it is still here after leaving the page.
 */
export function MemberPosts({ member: m, spaceId }: { member: AdminMember; spaceId: string }) {
  const queryClient = useQueryClient();
  const recent = useRecentPosts(spaceId, m.user_id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = m.first_name ?? 'This member';

  async function run(change: () => Promise<void>, failed: string) {
    setBusy(true);
    setError(null);
    try {
      await change();
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: recentPostsKey(spaceId, m.user_id) });
      void queryClient.invalidateQueries({ queryKey: ['community'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-counts'] });
    } catch (e) {
      setError(e instanceof Error && e.message === 'too_few' ? 'There are fewer than 10 now, so hide them one at a time in Community.' : failed);
    } finally {
      setBusy(false);
    }
  }

  const d = recent.data;
  if (!d) {
    return recent.isError ? (
      <div className={s.lastAction}>
        <p className={s.errors} role="alert">Couldn&apos;t check what {m.first_name ?? 'this member'} posted lately.</p>
        <Button variant="secondary" onClick={() => void recent.refetch()}>Try again</Button>
      </div>
    ) : null;
  }
  const words = countWords(d);
  if (!words && d.sets.length === 0 && !open) return null;

  return (
    <div className={s.lastAction}>
      <div className={s.detailLabel}>POSTS AND COMMENTS</div>
      {d.sets.map((set) => (
        <div key={set.id} className={s.hiddenSet}>
          <p role="status">{countWords(set)} hidden on {when(set.hidden_at)}.</p>
          <Button variant="secondary" disabled={busy} onClick={() => void run(() => showRecentPosts(spaceId, m.user_id, set.id), 'Couldn’t undo that. Try again.')}>Undo</Button>
        </div>
      ))}
      {words && (
        <>
          <p className={s.detailLine}>{words} in the last 24 hours.</p>
          <div style={{ marginTop: 8 }}>
            <Button variant="secondary" onClick={() => { setError(null); void recent.refetch(); setOpen(true); }}>Hide them all</Button>
          </div>
        </>
      )}
      {!open && error && <p className={s.errors} role="alert">{error}</p>}
      {open && (
        <Sheet title={`Hide everything ${m.first_name ?? 'this member'} posted in the last 24 hours?`} onClose={() => { setOpen(false); setError(null); }} closeLabel="Keep them">
          <ul className={s.effects}>
            <li>{words ? `That’s ${words}. Nobody else will see ${d.posts + d.comments === 1 ? 'it' : 'them'}.` : 'There’s nothing left to hide.'}</li>
            <li>{name} still sees what they wrote, marked “An admin has hidden this. Only you can see it.” No message is sent.</li>
            <li>Messages in their family&apos;s chat stay.</li>
            {m.membership_status === 'active' && <li>{name} can still post. To stop that, deactivate them.</li>}
            <li>You can undo this for 30 days.</li>
          </ul>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <Button block disabled={busy || !words} onClick={() => void run(() => hideRecentPosts(spaceId, m.user_id), 'Couldn’t hide them. Try again.')}>
            {busy ? 'Hiding…' : words ? `Hide ${words}` : 'Nothing to hide'}
          </Button>
        </Sheet>
      )}
    </div>
  );
}
