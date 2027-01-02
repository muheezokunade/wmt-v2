import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { POST_KINDS, REACTION_PATHS, reactionLine, type PostKind } from './constants';
import { initials } from '../../lib/families';
import { PersonIcon, ReplyIcon, ShareIcon } from './feedIcons';
import s from './Social.module.css';

type PostCardProps = {
  kind: PostKind;
  /** Null for an anonymous Rant or Du'a (anonymous to members, never to moderators). */
  author: { name: string; initials: string } | null;
  /** The quiet lines under the name. */
  meta: string[];
  text: string;
  attachment?: ReactNode;
  reacted: boolean;
  /** Reactions from other people; the member's own is added when reacted. */
  othersCount: number;
  onReact: () => void;
  onReply?: () => void;
  onShare?: () => void;
  onMore?: () => void;
  /** RANT-LINKEDIN: Save, with its state. */
  saved?: boolean;
  onSave?: () => void;
  /** The newest reply, in a grey bubble under the buttons. */
  topReply?: { name: string; text: string };
  replyCount?: number;
  onViewReplies?: () => void;
  /** COMMUNITY-MOCKUP (20 Dec): a post with photos reads like Instagram: photo first, icons, then the caption. */
  photo?: boolean;
};

/** RANT-LINKEDIN: a post's words show 6 lines (Muheez's mockup), then "… see more" at the end of the last line opens the rest in place, paragraphs kept. */
function PostText({ text, caption }: { text: string; caption?: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (open || !el) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2);
    measure();
    // On a slow connection the font arrives after the words. The lines then break elsewhere while the box keeps its size.
    document.fonts?.addEventListener?.('loadingdone', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', measure);
      observer?.disconnect();
    };
  }, [open, text]);
  return (
    <div className={s.textWrap}>
      <p ref={box} className={caption !== undefined ? `${s.text} ${s.caption}` : s.text} data-clamped={!open || undefined}>
        {caption !== undefined && <b>{caption} </b>}
        {text}
      </p>
      {long && !open && (
        <button type="button" className={s.seeMore} aria-expanded={false} onClick={() => setOpen(true)}>
          … see more
        </button>
      )}
    </div>
  );
}

function ActionIcon({ d, filled = false }: { d: string; filled?: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
/** The line icon for a kind of post: the one members react with (N-14: one icon for a kind, everywhere). */
export const KindIcon = ({ kind }: { kind: PostKind }) => <ActionIcon d={REACTION_PATHS[POST_KINDS[kind].icon]} />;
const SAVE_PATH = 'M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1Z';

/** The avatar, the name with its coloured tag beside it, the meta line and ⋯. */
function Head(p: PostCardProps & { ring?: boolean }) {
  const k = POST_KINDS[p.kind];
  return (
    <div className={s.head}>
      {p.author ? (
        <span className={p.ring ? `${s.avatar} ${s.ring}` : s.avatar} aria-hidden="true">{p.author.initials}</span>
      ) : (
        <span className={`${s.avatar} ${s.anon}`} aria-hidden="true"><PersonIcon /></span>
      )}
      <div className={s.who}>
        <div className={s.nameRow}>
          <span className={s.name}>{p.author ? p.author.name : 'Anonymous member'}</span>
          <span className={s.label}>{k.label}</span>
        </div>
        {p.meta.map((line) => <div key={line} className={s.meta}>{line}</div>)}
      </div>
      {p.onMore && (
        <button type="button" className={s.iconBtn} aria-label="More options" aria-haspopup="dialog" onClick={p.onMore}>···</button>
      )}
    </div>
  );
}

/**
 * COMMUNITY-MOCKUP (Muheez's canvas, 20 Dec): a post with photos reads like Instagram. Ringed avatar and name,
 * the photos edge to edge, an icon row (react, comment, share; save on the right), the count in bold,
 * then the caption with the name in bold, "View all N comments" and the newest reply.
 */
function PhotoPostCard(p: PostCardProps) {
  const k = POST_KINDS[p.kind];
  const count = p.othersCount + (p.reacted ? 1 : 0);
  const name = p.author ? p.author.name : 'Anonymous member';
  return (
    <article className={`${s.post} ${s.photoCard} ${s[p.kind]}`}>
      <Head {...p} ring={Boolean(p.author)} />
      {p.attachment && <div className={s.attachment}>{p.attachment}</div>}
      <div className={s.iconRow}>
        <button type="button" className={s.iconAction} aria-pressed={p.reacted} aria-label={p.reacted ? k.done : k.verb} onClick={p.onReact}>
          <ActionIcon d={REACTION_PATHS[k.icon]} filled={p.reacted && k.icon !== 'check'} />
        </button>
        {p.onReply && (
          <button type="button" className={s.iconAction} aria-label="Comment" onClick={p.onReply}><ReplyIcon /></button>
        )}
        {p.onShare && (
          <button type="button" className={s.iconAction} aria-label="Share" onClick={p.onShare}><ShareIcon /></button>
        )}
        {p.onSave && (
          <button type="button" className={`${s.iconAction} ${s.saveEnd}`} aria-pressed={Boolean(p.saved)} aria-label={p.saved ? 'Saved' : 'Save'} onClick={p.onSave}>
            <ActionIcon d={SAVE_PATH} filled={Boolean(p.saved)} />
          </button>
        )}
      </div>
      {count > 0 && <div className={s.photoCount}>{reactionLine(p.kind, count, p.reacted)}</div>}
      {p.text && <PostText text={p.text} caption={name} />}
      {p.replyCount !== undefined && p.replyCount > 0 && (
        <button type="button" className={s.viewAll} onClick={p.onViewReplies}>
          {p.replyCount === 1 ? 'View 1 comment' : `View all ${p.replyCount} comments`}
        </button>
      )}
      {p.topReply && <p className={s.replyLine}><b>{p.topReply.name}</b> {p.topReply.text}</p>}
    </article>
  );
}

/** One comment: a small avatar and a grey bubble. The same on the feed and on the post's own page (M-39). */
export function Comment({ name, text, nested, onReply, onHide, onDelete, note }: { name: string | null; text: string | null; nested?: boolean; onReply?: () => void; onHide?: () => void; onDelete?: () => void; note?: string }) {
  const anonymous = name === 'Anonymous';
  const who = anonymous ? 'Anonymous member' : name;
  return (
    <div className={nested ? `${s.reply} ${s.nestedReply}` : s.reply}>
      <span className={`${s.avatar} ${s.replyAvatar}`} aria-hidden="true">
        {anonymous || !name ? <PersonIcon /> : initials(name)}
      </span>
      <div className={s.replyMain}>
        <div className={s.replyBubble}>{who && <b>{who}</b>}{note && <p><strong>{note}</strong></p>}{text && <p>{text}</p>}</div>
        <div className={s.replyLinks}>
          {onReply && <button type="button" className={s.replyLink} aria-label={'Reply to ' + who} onClick={onReply}>Reply</button>}
          {onHide && <button type="button" className={s.replyLink} aria-label={`Hide ${who}’s comment`} onClick={onHide}>Hide</button>}
          {/* DELETE-MY-POST: your own comment. */}
          {onDelete && <button type="button" className={s.replyLink} aria-label="Delete your comment" aria-haspopup="dialog" onClick={onDelete}>Delete</button>}
        </div>
      </div>
    </div>
  );
}

/** A Community post, edge to edge like LinkedIn (RANT-LINKEDIN, Muheez's mockup, 20 Dec); photos like Instagram. */
export function PostCard(p: PostCardProps) {
  if (p.photo && p.attachment) return <PhotoPostCard {...p} />;
  const k = POST_KINDS[p.kind];
  const count = p.othersCount + (p.reacted ? 1 : 0);
  return (
    <article className={`${s.post} ${s[p.kind]}`}>
      <Head {...p} />
      <PostText text={p.text} />
      {p.attachment && <div className={`${s.attachment} ${s.inset}`}>{p.attachment}</div>}
      {(count > 0 || Boolean(p.replyCount)) && (
        <div className={s.counts}>
          {count > 0 && (
            <span className={s.countLeft}>
              <span className={s.kindDot} aria-hidden="true"><ActionIcon d={REACTION_PATHS[k.icon]} filled={k.icon !== 'check'} /></span>
              <span className={s.count}>{reactionLine(p.kind, count, p.reacted)}</span>
            </span>
          )}
          {Boolean(p.replyCount) && (
            <button type="button" className={s.commentsCount} onClick={p.onViewReplies}>
              {p.replyCount} {p.replyCount === 1 ? 'comment' : 'comments'}
            </button>
          )}
        </div>
      )}
      <div className={s.actions}>
        <button type="button" className={s.action} aria-pressed={p.reacted} onClick={p.onReact}>
          <ActionIcon d={REACTION_PATHS[k.icon]} filled={p.reacted && k.icon !== 'check'} />
          <span>{p.reacted ? k.done : k.verb}</span>
        </button>
        {p.onReply && (
          <button type="button" className={s.action} onClick={p.onReply}>
            <ReplyIcon />
            <span>Comment</span>
          </button>
        )}
        {p.onShare && (
          <button type="button" className={s.action} onClick={p.onShare}>
            <ShareIcon />
            <span>Share</span>
          </button>
        )}
        {p.onSave && (
          <button type="button" className={`${s.action} ${s.saveAction}`} aria-pressed={Boolean(p.saved)} aria-label={p.saved ? 'Saved' : 'Save'} onClick={p.onSave}>
            <ActionIcon d={SAVE_PATH} filled={Boolean(p.saved)} />
          </button>
        )}
      </div>
      {p.topReply && <Comment {...p.topReply} />}
    </article>
  );
}
