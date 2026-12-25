import type { ReactNode } from 'react';
import { initials } from '../../lib/families';
import { commentTime } from '../../lib/commentTime';
import { LucideBookmark, LucideEllipsis, LucideHeart, LucideMessageCircle, LucideSend, LucideUser } from '../../components/ui/lucide';
import type { FeedPost } from '../../lib/postMeta';
import r from './Rants.module.css';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** RANTS-PAGE (Reviewer, #830 25 Dec): a rant as a card. Counts beside the icons; zero shows the icon alone; no RANT label
 *  (every post here is one). The writer of an unnamed rant shows as "Anonymous member", with the plain avatar. */
export function RantCardView({ post, attachment, onLike, onComment, onShare, onSave, onMore, timeZone }: {
  post: FeedPost;
  attachment?: ReactNode;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onSave: () => void;
  onMore: () => void;
  timeZone?: string;
}) {
  const named = post.author && !post.anonymous ? post.author : null;
  const when = commentTime(post.created_at, Date.now(), timeZone);
  const likes = post.reaction_count;
  const shares = post.share_count ?? 0;
  return (
    <article className={r.card} aria-label={named ? `Rant by ${named}` : 'Rant by an anonymous member'}>
      <header className={r.head}>
        <span className={r.avatar} aria-hidden="true">{named ? initials(named) : <LucideUser />}</span>
        <span className={r.who}>
          <span className={r.name}>{named ?? 'Anonymous member'}</span>
          <time className={r.time} dateTime={post.created_at} title={when.full}>
            <span aria-hidden="true">{when.short}</span><span className={r.srOnly}>{when.full}</span>
          </time>
        </span>
        <button type="button" className={r.icon} aria-label="More options" aria-haspopup="dialog" onClick={onMore}><LucideEllipsis size={20} /></button>
      </header>
      {post.body && <p className={r.words}>{post.body}</p>}
      {attachment && <div className={r.media}>{attachment}</div>}
      <div className={r.bar}>
        <button type="button" className={`${r.act} ${r.like}`} aria-pressed={post.reacted} onClick={onLike}
          aria-label={`Like, ${plural(likes, 'like', 'likes')}`}>
          <LucideHeart filled={post.reacted} />{likes > 0 && <span aria-hidden="true">{likes}</span>}
        </button>
        <button type="button" className={r.act} onClick={onComment} aria-label={`Comment, ${plural(post.reply_count, 'comment', 'comments')}`}>
          <LucideMessageCircle />{post.reply_count > 0 && <span aria-hidden="true">{post.reply_count}</span>}
        </button>
        <button type="button" className={r.act} onClick={onShare} aria-label={`Share, ${plural(shares, 'share', 'shares')}`}>
          <LucideSend />{shares > 0 && <span aria-hidden="true">{shares}</span>}
        </button>
        <span className={r.spacer} />
        <button type="button" className={r.act} aria-pressed={Boolean(post.saved)} onClick={onSave} aria-label={post.saved ? 'Saved' : 'Save'}>
          <LucideBookmark filled={Boolean(post.saved)} />
        </button>
      </div>
    </article>
  );
}

/** RANTS-PAGE: one comment on a rant's own page: the time, Like with its count, Reply, and ⋯ on your own to delete it.
 *  Your own has a pale green shade. "Anonymous" (the unnamed rant's writer, or an unnamed comment) shows as "Anonymous member". */
export function RantComment({ reply, note, onLike, onReply, onHide, onMore, timeZone }: {
  reply: { author: string | null; body: string | null; parent_id?: string | null; created_at?: string; like_count?: number; liked?: boolean; me?: boolean };
  note?: string;
  onLike?: () => void;
  onReply?: () => void;
  onHide?: () => void;
  onMore?: () => void;
  timeZone?: string;
}) {
  // A hidden comment kept for its replies has no name.
  const anonymous = reply.author === 'Anonymous' || !reply.author;
  const who = anonymous ? 'Anonymous member' : reply.author!;
  const when = reply.created_at ? commentTime(reply.created_at, Date.now(), timeZone) : null;
  const likes = reply.like_count ?? 0;
  return (
    <div className={`${r.comment} ${reply.parent_id ? r.nested : ''} ${reply.me ? r.mine : ''}`}>
      <span className={r.avatar} style={{ width: 32, height: 32 }} aria-hidden="true">{anonymous ? <LucideUser size={14} /> : initials(who)}</span>
      <div>
        <div className={r.bubble}><b>{who}</b>{note && <p><strong>{note}</strong></p>}{reply.body && !note && <p>{reply.body}</p>}</div>
        <div className={r.links}>
          {when && (
            <time dateTime={reply.created_at} title={when.full}><span aria-hidden="true">{when.short}</span><span className={r.srOnly}>{when.full}</span></time>
          )}
          {onLike && (
            <button type="button" className={`${r.act} ${r.like}`} aria-pressed={Boolean(reply.liked)} onClick={onLike}
              aria-label={`Like ${reply.me ? 'your' : `${who}’s`} comment, ${plural(likes, 'like', 'likes')}`}>
              <LucideHeart size={14} filled={Boolean(reply.liked)} />{likes > 0 && <span aria-hidden="true">{likes}</span>}
            </button>
          )}
          {onReply && <button type="button" className={r.act} aria-label={'Reply to ' + who} onClick={onReply}>Reply</button>}
          {onHide && <button type="button" className={r.act} aria-label={`Hide ${who}’s comment`} onClick={onHide}>Hide</button>}
          {onMore && (
            <button type="button" className={r.act} aria-label="More options for your comment" aria-haspopup="dialog" onClick={onMore}><LucideEllipsis size={16} /></button>
          )}
        </div>
      </div>
    </div>
  );
}
