import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonLink, FieldHelp, POST_KINDS, PostCard, REACTION_PATHS, reactionCountText, type PostKind } from '../../components/ui';
import { PersonIcon, ReplyIcon, ShareIcon } from '../../components/ui/icons';
import card from '../../components/ui/Social.module.css';
import { initials } from '../../lib/families';
import {
  type CommunityFeed,
  type CommunityPost,
  type CommunityWrite,
} from '../../lib/community';
import { PostMedia } from './PostMedia';
import s from './Feed.module.css';

/** What the photo layout shows when the feed sends it. The feed doesn't yet, so both lines stay out until it does. */
export type PhotoPost = CommunityPost & {
  family_name?: string | null;
  newest_reply?: { author: string; body: string } | null;
};

/** How long ago, short for the header ("1h") and in words under the post ("1 hour ago"). Older than a day, the date. */
function postedAt(iso: string) {
  const at = new Date(iso);
  const minutes = Math.max(0, Math.floor((Date.now() - at.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const date = (month: 'short' | 'long') => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month }).format(at);
  if (minutes < 1) return { short: 'now', long: 'Just now' };
  if (hours < 1) return { short: `${minutes}m`, long: `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago` };
  if (hours < 24) return { short: `${hours}h`, long: `${hours} ${hours === 1 ? 'hour' : 'hours'} ago` };
  return { short: date('short'), long: date('long') };
}

/** The caption under a photo: two lines, then "… more" opens the rest in place. */
function Caption({ name, label, text }: { name: string; label: string; text: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (open || !el) return;
    const measure = () => {
      // Without "… more" in the way, or it would keep itself on screen.
      el.dataset.measuring = '';
      const over = el.scrollHeight > el.clientHeight + 2;
      delete el.dataset.measuring;
      setLong(over);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, text, name]);
  return (
    <p ref={box} className={s.caption} data-open={open || undefined} data-long={(long && !open) || undefined} tabIndex={open ? -1 : undefined}>
      {long && !open && <><span className={s.lineOne} aria-hidden="true" /><span className={s.lineTwo} aria-hidden="true" /></>}
      <b>{name}</b> <span className={s.pill}>{label}</span> {text}
      {long && !open && (
        <button type="button" className={s.showMore} aria-expanded={false} aria-label={`… more of ${name}’s post`}
          onClick={() => {
            setOpen(true);
            box.current?.setAttribute('tabindex', '-1');
            box.current?.focus({ preventScroll: true });
          }}>
          … more
        </button>
      )}
    </p>
  );
}

/** A post with photos, laid out the way Instagram does: photo first, words underneath. Text posts keep PostCard. */
function PhotoCard({ post, media, reacted, onReact, onOpen, onShare, onMore }: {
  post: PhotoPost & { kind: PostKind };
  media: JSX.Element;
  reacted: boolean;
  onReact: () => void;
  onOpen: () => void;
  onShare: () => void;
  onMore: () => void;
}) {
  const k = POST_KINDS[post.kind];
  const name = post.author ?? 'Anonymous';
  const at = postedAt(post.created_at);
  const meta = [
    post.repost && 'Reposted',
    post.family && 'Family only',
    // Never next to an anonymous post: a family is small enough to give the author away.
    post.author && post.family_name,
    at.short,
  ].filter(Boolean).join(' · ');
  return (
    <article className={`${card.post} ${s.photoPost}`}>
      <div className={card.head}>
        <span className={card.avatar + (post.author ? '' : ' ' + card.anon)} aria-hidden="true">
          {post.author ? initials(post.author) : <PersonIcon />}
        </span>
        <div className={card.who}>
          <div className={card.name}>{name}</div>
          <div className={card.meta}>{meta}</div>
        </div>
        <button type="button" className={card.iconBtn} aria-label="More options" onClick={onMore}>···</button>
      </div>
      {media}
      <div className={card.actions}>
        <button type="button" className={card.react} aria-pressed={reacted} onClick={onReact}>
          <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={REACTION_PATHS[k.icon]} />
          </svg>
          {reacted ? k.done : k.verb}
        </button>
        <button type="button" className={card.iconBtn} aria-label="Reply" onClick={onOpen}><ReplyIcon /></button>
        <button type="button" className={card.iconBtn} aria-label="Share" onClick={onShare}><ShareIcon /></button>
      </div>
      <div className={card.foot}>
        <div className={card.count}>{reactionCountText(post.kind, post.reaction_count)}</div>
        <Caption name={name} label={k.label} text={post.body} />
        {post.reply_count > 1 && (
          <button type="button" className={card.more} onClick={onOpen}>View all {post.reply_count} replies</button>
        )}
        {post.newest_reply && (
          <div className={s.newest}><b>{post.newest_reply.author}</b> {post.newest_reply.body}</div>
        )}
        <time className={s.ago} dateTime={post.created_at}>{at.long}</time>
      </div>
    </article>
  );
}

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
  const meta =
    (post.repost ? 'Reposted · ' : '') + (post.family ? 'Family only · ' : '') +
    new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(
      new Date(post.created_at),
    );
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
      ) : post.attachment === 'post_image' ? (
        <PhotoCard
          post={{ ...post, kind: post.kind }}
          media={<PostMedia post={post.id} kind={post.attachment} count={post.images} load={loadMedia} />}
          reacted={post.reacted}
          onReact={react}
          onOpen={() => navigate(to)}
          onShare={() => void share()}
          onMore={() => setOptions(!options)}
        />
      ) : (
        <PostCard
          kind={post.kind}
          author={
            post.author
              ? { name: post.author, initials: initials(post.author) }
              : null
          }
          text={post.body}
          attachment={post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} load={loadMedia} />}
          meta={meta}
          reacted={post.reacted}
          othersCount={Math.max(0, post.reaction_count - Number(post.reacted))}
          replyCount={post.reply_count}
          onReact={react}
          onReply={() => navigate(to)}
          onViewReplies={() => navigate(to)}
          onShare={() => void share()}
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
          <FieldHelp
            label={
              <label htmlFor={'reason-' + post.id}>Reason for reporting</label>
            }
            help="Explain what the moderators should look at. Other members won’t see your report."
          />
          <textarea
            id={'reason-' + post.id}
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

export function FeedView({
  feed,
  write,
  page,
  onPage,
  base = '/community',
  loadMedia,
  kind,
}: {
  /** The wall on show; its own prompt replaces the general one. */
  kind?: string;
  feed: CommunityFeed;
  write: CommunityWrite;
  page: number;
  onPage: (page: number) => void;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  return (
    <div className={s.body}>
      {/* UI audit finding 18: each wall asks its own question; moderation lives with the admin rows on You. */}
      {(kind ? TAB_PROMPTS[kind] : feed.prompt) && <p className={s.prompt}>{kind ? TAB_PROMPTS[kind] : feed.prompt}</p>}
      {feed.posts.length ? (
        feed.posts.map((post) => (
          <FeedCard key={post.id} post={post} write={write} base={base} loadMedia={loadMedia} />
        ))
      ) : (
        <p>Nothing has been posted here yet.</p>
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
