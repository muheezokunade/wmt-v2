import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, ButtonLink, EmptyState, POST_KINDS, PostCard } from '../../components/ui';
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
  onComment,
}: {
  post: PhotoPost;
  /** On the post's own page: Comment goes to the box there, and the newest reply is already in the list. */
  onComment?: () => void;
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
          photo={post.attachment === 'post_image'}
          attachment={post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} load={loadMedia} />}
          meta={postMeta(post)}
          reacted={post.reacted}
          othersCount={Math.max(0, post.reaction_count - Number(post.reacted))}
          replyCount={onComment && post.attachment === 'post_image' ? undefined : post.reply_count}
          topReply={post.newest_reply && !onComment ? { name: post.newest_reply.author, text: post.newest_reply.body } : undefined}
          saved={Boolean(post.saved)}
          onReact={react}
          onReply={onComment ?? (() => navigate(to))}
          onViewReplies={onComment ?? (() => navigate(to))}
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
  { kind: 'rant', label: 'Rant' }, { kind: 'dua', label: "Du'a" }, { kind: 'wins', label: 'Win' }, { kind: 'deeds', label: 'Good deed' },
];

/** RANT-LINKEDIN: "What's on your mind, <name>?" on every wall (N-47) into the composer (#609), four quick kinds as tinted pills (COMMUNITY-MOCKUP), and Saved posts. */
export function StartPost({ kind, me, onCompose, savedTo }: {
  kind?: string;
  me: { firstName: string | null; initials: string };
  onCompose: (kind?: PostKind) => void;
  savedTo?: string;
}) {
  const wall = kind && kind in POST_KINDS ? (kind as PostKind) : undefined;
  const ask = me.firstName ? `What’s on your mind, ${me.firstName}?` : 'What’s on your mind?';
  return (
    <section className={s.start} aria-label="Start a post">
      <div className={s.startTop}>
        <span className={s.startAvatar} aria-hidden="true">{me.initials || '·'}</span>
        <button type="button" className={s.startBox} onClick={() => onCompose(wall)}>{ask}</button>
        {savedTo && (
          <Link className={s.startMore} aria-label="Saved posts" to={savedTo}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1Z" /></svg>
          </Link>
        )}
      </div>
      <div className={s.quick}>
        {QUICK.map((q) => (
          <button key={q.kind} type="button" className={`${s.quickButton} ${s['quick_' + q.kind]}`} onClick={() => onCompose(q.kind)}>
            {q.label}
          </button>
        ))}
      </div>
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
  onCompose?: (kind?: PostKind) => void;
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
      {/* UI audit finding 18: a wall without the start-a-post box asks its own question; moderation lives on You. */}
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
