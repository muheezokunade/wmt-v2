import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, ButtonLink, EmptyState, POST_KINDS, REACTION_PATHS, Sheet } from '../../components/ui';
import { PostCard } from '../../components/ui/PostCard';
import { initials } from '../../lib/families';
import { postMeta, type FeedPost } from '../../lib/postMeta';
import {
  type CommunityFeed,
  type CommunityWrite,
} from '../../lib/community';
import { PostMedia } from './PostMedia';
import type { PostKind } from '../../components/ui';
import s from './Feed.module.css';

/** The post the feed sends, with RANT-LINKEDIN's extra lines. */
export type PhotoPost = FeedPost;

export function FeedCard({
  post,
  write,
  base = '/community',
  loadMedia,
}: {
  post: PhotoPost;
  write: CommunityWrite;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  const navigate = useNavigate();
  const [options, setOptions] = useState(false);
  const [report, setReport] = useState(false);
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const to = base + '/post/' + post.id;
  async function submit(
    action: string,
    args: Record<string, unknown>,
    success = '',
  ) {
    setWorking(true);
    setNotice('');
    try {
      await write(action, { p_post: post.id, ...args });
      setNotice(success);
    } catch (e) {
      setNotice(
        e instanceof Error && e.message === 'day_locked'
          ? 'Today has already locked.'
          : 'Couldn’t save that. Try again.',
      );
    } finally {
      setWorking(false);
    }
  }
  async function sendReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('reason');
    await submit(
      'report_community_post',
      { p_reason: reason },
      'Report sent to moderators.',
    );
    setReport(false);
  }
  async function share() {
    try {
      const url = new URL(to, location.origin).href;
      if (navigator.share) {
        await navigator.share({ title: 'We Move Tomorrow', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNotice('Link copied.');
    } catch (e) {
      if (!(e instanceof Error) || e.name !== 'AbortError')
        setNotice('You can copy the link from the post page.');
    }
  }
  const react = () => {
    if (!working && !(post.kind === 'deeds' && post.reacted))
      void submit('react_community_post', { p_on: !post.reacted });
  };
  return (
    <div className={s.block}>
      {post.kind === 'announcement' ? (
        <article className={s.prompt}>
          <strong>Announcement · {post.author}</strong>
          <p>{post.body}</p>
          <ButtonLink variant="soft" to={to}>
            Open announcement
          </ButtonLink>
          <Button variant="soft" onClick={() => setOptions(!options)}>
            More options
          </Button>
        </article>
      ) : (
        <PostCard
          kind={post.kind}
          author={post.author && !post.anonymous ? { name: post.author, initials: initials(post.author) } : null}
          text={post.body}
          attachment={post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} load={loadMedia} />}
          meta={postMeta(post)}
          reacted={post.reacted}
          othersCount={Math.max(0, post.reaction_count - Number(post.reacted))}
          replyCount={post.reply_count}
          topReply={post.newest_reply ? { name: post.newest_reply.author, text: post.newest_reply.body } : undefined}
          saved={Boolean(post.saved)}
          onReact={react}
          onReply={() => navigate(to)}
          onViewReplies={() => navigate(to)}
          onShare={() => void share()}
          onSave={() => { if (!working) void submit('toggle_post_save', {}, post.saved ? 'Removed from your saved posts.' : 'Saved. Find it in Saved posts.'); }}
          onMore={() => setOptions(!options)}
        />
      )}
      {options && (
        <div className={s.actions}>
          <Button
            variant="secondary"
            disabled={working}
            onClick={() => setReport(!report)}
          >
            Report post
          </Button>
          {post.kind === 'rant' && !post.repost && !post.me && (
            <Button variant="secondary" disabled={working} onClick={() => void submit('repost_community_post', {}, 'Reposted to Rant.')}>Repost</Button>
          )}
          {post.author && !post.me && (
            <>
              <Button
                variant="secondary"
                disabled={working}
                onClick={() =>
                  void submit('set_community_preference', {
                    p_preference: 'follow',
                    p_on: !post.followed,
                  })
                }
              >
                {post.followed ? 'Unfollow' : 'Follow'} {post.author}
              </Button>
              <Button
                variant="secondary"
                disabled={working}
                onClick={() =>
                  void submit(
                    'set_community_preference',
                    { p_preference: 'mute', p_on: true },
                    'Author muted.',
                  )
                }
              >
                Mute {post.author}
              </Button>
            </>
          )}
        </div>
      )}
      {report && (
        <form className={s.form} onSubmit={sendReport}>
          <label htmlFor={'reason-' + post.id}>Reason for reporting</label>
          <small id={'reason-' + post.id + '-h'}>Only the group's owner, admins and moderators see your report.</small>
          <textarea
            id={'reason-' + post.id}
            aria-describedby={'reason-' + post.id + '-h'}
            name="reason"
            minLength={2}
            maxLength={500}
            required
          />
          <Button type="submit" disabled={working}>
            Send report
          </Button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

const TAB_PROMPTS: Record<string, string | undefined> = {
  rant: 'What’s weighing on you today?',
  dua: 'What should your family and WMT make du’a for?',
  wins: 'What’s one win you want to remember?',
  deeds: 'What small kindness did you do today?',
};
const QUICK: Array<{ kind: PostKind; label: string }> = [
  { kind: 'rant', label: 'Rant' }, { kind: 'dua', label: "Du'a" }, { kind: 'wins', label: 'Win' }, { kind: 'deeds', label: 'Deed' },
];

/** RANT-LINKEDIN: "What's on your mind, <name>?" into the composer (#609), four quick kinds, and Saved posts behind ⋯. */
export function StartPost({ kind, me, onCompose, savedTo }: {
  kind?: string;
  me: { firstName: string | null; initials: string };
  onCompose: (kind: PostKind) => void;
  savedTo?: string;
}) {
  const [menu, setMenu] = useState(false);
  const wall = kind && kind in POST_KINDS ? (kind as PostKind) : null;
  const ask = (wall && TAB_PROMPTS[wall]) || (me.firstName ? `What’s on your mind, ${me.firstName}?` : 'What’s on your mind?');
  return (
    <section className={s.start} aria-label="Start a post">
      <div className={s.startTop}>
        <span className={s.startAvatar} aria-hidden="true">{me.initials || '·'}</span>
        <button type="button" className={s.startBox} onClick={() => onCompose(wall ?? 'rant')}>{ask}</button>
        {savedTo && (
          <button type="button" className={s.startMore} aria-label="Feed options" aria-haspopup="dialog" onClick={() => setMenu(true)}>···</button>
        )}
      </div>
      <div className={s.quick}>
        {QUICK.map((q) => (
          <button key={q.kind} type="button" className={s.quickButton} onClick={() => onCompose(q.kind)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={REACTION_PATHS[POST_KINDS[q.kind].icon]} />
            </svg>
            {q.label}
          </button>
        ))}
      </div>
      {menu && savedTo && (
        <Sheet title="Feed options" closeLabel="Close" onClose={() => setMenu(false)}>
          <Link className={s.sheetLink} to={savedTo}>Saved posts</Link>
        </Sheet>
      )}
    </section>
  );
}

export function FeedView({
  feed,
  write,
  page,
  onPage,
  base = '/community',
  loadMedia,
  kind,
  me,
  onCompose,
  savedTo,
}: {
  /** The wall on show; its own prompt replaces the general one. */
  kind?: string;
  /** RANT-LINKEDIN: the start-a-post card, when the screen can open the composer. */
  me?: { firstName: string | null; initials: string };
  onCompose?: (kind: PostKind) => void;
  savedTo?: string;
  feed: CommunityFeed;
  write: CommunityWrite;
  page: number;
  onPage: (page: number) => void;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  return (
    <div className={`${s.body} ${s.feed}`}>
      {/* UI audit finding 18: each wall asks its own question (in the start-a-post box); moderation lives on You. */}
      {me && onCompose
        ? <StartPost kind={kind} me={me} onCompose={onCompose} savedTo={savedTo} />
        : (kind ? TAB_PROMPTS[kind] : feed.prompt) && <p className={s.prompt}>{kind && kind !== 'all' ? TAB_PROMPTS[kind] : feed.prompt}</p>}
      {feed.posts.length ? (
        feed.posts.map((post) => (
          <FeedCard key={post.id} post={post} write={write} base={base} loadMedia={loadMedia} />
        ))
      ) : (
        <EmptyState art="posts" action={me && onCompose && <Button onClick={() => onCompose(kind && kind in POST_KINDS ? kind as PostKind : 'wins')}>Write the first post</Button>}>
          Nothing has been posted here yet.
        </EmptyState>
      )}
      {(page > 1 || feed.more) && (
        <div className={s.actions}>
          <Button
            variant="secondary"
            disabled={page === 1}
            onClick={() => onPage(page - 1)}
          >
            Previous posts
          </Button>
          <Button
            variant="secondary"
            disabled={!feed.more}
            onClick={() => onPage(page + 1)}
          >
            Next posts
          </Button>
        </div>
      )}
    </div>
  );
}
