import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGroupWord } from '../../app/space';
import { Button, ButtonLink, EmptyState, POST_KINDS } from '../../components/ui';
import { KindIcon, PostCard } from '../../components/ui/PostCard';
import { initials } from '../../lib/families';
import { postMeta, type FeedPost } from '../../lib/postMeta';
import {
  TOO_MANY,
  tooMany,
  type CommunityFeed,
  type CommunityWrite,
} from '../../lib/community';
import { PhotoIcon } from '../../components/ui/icons';
import { PostMedia } from './PostMedia';
import type { PostKind } from '../../components/ui';
import { HIDDEN_WORDS, hideWords, useHiding } from './useHiding';
import s from './Feed.module.css';

/** The post the feed sends, with RANT-LINKEDIN's extra lines. */
export type PhotoPost = FeedPost;

export function FeedCard({
  post,
  write,
  base = '/community',
  loadMedia,
  onComment,
  onHide,
}: {
  /** HIDE: asks, then hides it. Offered only where the server says they may (can_hide). */
  onHide?: () => void;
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
          : e instanceof Error && e.message === 'already_reviewed' ? 'An admin or moderator has already looked at your report and left it up.'
            : tooMany(e) ? TOO_MANY : 'Couldn’t save that. Try again.',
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
  if (post.hidden)
    return <article className={s.hiddenOwn}><strong>{HIDDEN_WORDS}</strong><p>{post.body}</p></article>;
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
          {post.can_hide && onHide && <Button variant="secondary" disabled={working} onClick={onHide}>{hideWords('post')}</Button>}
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

const QUICK: Array<{ kind: PostKind; label: string }> = [
  { kind: 'rant', label: 'Rant' }, { kind: 'dua', label: "Du'a" }, { kind: 'wins', label: 'Win' }, { kind: 'deeds', label: 'Deed' },
];

/** The one way to write a post: the prompt, a photo, or one of the four kinds. */
function StartPost({ kind, me, onCompose }: {
  kind?: string;
  me: { firstName: string | null; initials: string };
  onCompose: (kind?: PostKind) => void;
}) {
  const wall = kind && kind in POST_KINDS ? (kind as PostKind) : undefined;
  const group = useGroupWord();
  return (
    <section className={s.start} aria-label="Start a post">
      <div className={s.startTop}>
        <span className={s.startAvatar} aria-hidden="true">{me.initials || '·'}</span>
        <button type="button" className={s.startBox} onClick={() => onCompose(wall)}>{`Share with ${group}`}{me.firstName && `, ${me.firstName}`}</button>
        {/* Only a rant holds photos. */}
        <button type="button" className={s.startMore} aria-label="Add photos" onClick={() => onCompose('rant')}><PhotoIcon size={24} /></button>
      </div>
      <div className={s.quick}>
        {QUICK.map((q) => (
          <button key={q.kind} type="button" className={`${s.quickButton} ${s['quick_' + q.kind]}`} onClick={() => onCompose(q.kind)}>
            <KindIcon kind={q.kind} />{q.label}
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
  above,
  waiting,
}: {
  /** The kind of post on show. */
  kind?: string;
  /** The start-a-post card, when the screen can open the composer. */
  me?: { firstName: string | null; initials: string };
  onCompose?: (kind?: PostKind) => void;
  /** Between the start-a-post card and the posts: the pinned announcement and the filters. */
  above?: ReactNode;
  /** What stands in for the posts until they arrive, or if they can't. */
  waiting?: ReactNode;
  feed: CommunityFeed | undefined;
  write: CommunityWrite;
  page: number;
  onPage: (page: number) => void;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  const hiding = useHiding('post', feed?.posts ?? [], (id, act) => write('moderate_message', { p_what: 'post', p_id: id, p_do: act }));
  return (
    <div className={`${s.body} ${s.feed}`}>
      {me && onCompose && <StartPost kind={kind} me={me} onCompose={onCompose} />}
      {above}
      {!feed ? waiting : hiding.rows.length ? (
        hiding.rows.map((post) => hiding.undo(post.id) ? <div key={post.id}>{hiding.undo(post.id)}</div> : (
          <FeedCard key={post.id} post={post} write={write} base={base} loadMedia={loadMedia} onHide={() => hiding.ask(post)} />
        ))
      ) : (
        <EmptyState art="posts" action={me && onCompose && <Button onClick={() => onCompose(kind && kind in POST_KINDS ? kind as PostKind : 'wins')}>Write the first post</Button>}>
          Nothing has been posted here yet.
        </EmptyState>
      )}
      {feed && (page > 1 || feed.more) && (
        <div className={s.pages}>
          {page > 1 && <button type="button" onClick={() => onPage(page - 1)}>See newer posts</button>}
          {feed.more && <button type="button" onClick={() => onPage(page + 1)}>See earlier posts</button>}
        </div>
      )}
      {hiding.sheet}
    </div>
  );
}
