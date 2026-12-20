import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { POST_KINDS, REACTION_PATHS, reactionLine, type PostKind } from './constants';
import { PersonIcon, ReplyIcon, ShareIcon } from './icons';
import s from './Social.module.css';

type PostCardProps = {
  kind: PostKind;
  /** Null for an anonymous Rant or Du'a (anonymous to members, never to moderators). */
  author: { name: string; initials: string } | null;
  meta: string;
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

/** RANT-LINKEDIN: a post's words show 6 lines (Muheez's mockup), then "…see more" opens the rest in place, paragraphs kept. */
function PostText({ text, caption }: { text: string; caption?: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (open || !el) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, text]);
  return (
    <div className={s.textWrap}>
      <p ref={box} className={caption !== undefined ? `${s.text} ${s.caption}` : s.text} data-clamped={!open || undefined}>
        {caption !== undefined && <b>{caption} </b>}
        {text}
      </p>
      {long && !open && (
        <button type="button" className={s.seeMore} aria-expanded={false} onClick={() => setOpen(true)}>
          …see more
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
          <span className={s.name}>{p.author ? p.author.name : 'Anonymous'}</span>
          <span className={s.label}>{k.label}</span>
        </div>
        {p.meta && <div className={s.meta}>{p.meta}</div>}
      </div>
      {p.onMore && (
        <button type="button" className={s.iconBtn} aria-label="More options" onClick={p.onMore}>···</button>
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
  const name = p.author ? p.author.name : 'Anonymous';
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
      <div className={s.photoCount}>{reactionLine(p.kind, count, p.reacted)}</div>
      {p.text && <PostText text={p.text} caption={name} />}
      {p.replyCount !== undefined && p.replyCount > 0 && (
        <button type="button" className={s.viewAll} onClick={p.onViewReplies}>
          View all {p.replyCount} {p.replyCount === 1 ? 'comment' : 'comments'}
        </button>
      )}
      {p.topReply && <p className={s.replyLine}><b>{p.topReply.name}</b> {p.topReply.text}</p>}
    </article>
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
      {p.attachment && <div className={s.attachment}>{p.attachment}</div>}
      <div className={s.counts}>
        <span className={s.countLeft}>
          <span className={s.kindDot} aria-hidden="true"><ActionIcon d={REACTION_PATHS[k.icon]} filled={k.icon !== 'check'} /></span>
          <span className={s.count}>{reactionLine(p.kind, count, p.reacted)}</span>
        </span>
        {p.replyCount !== undefined && p.replyCount > 0 && (
          <button type="button" className={s.commentsCount} onClick={p.onViewReplies}>
            {p.replyCount} {p.replyCount === 1 ? 'comment' : 'comments'}
          </button>
        )}
      </div>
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
          <button type="button" className={s.action} aria-pressed={Boolean(p.saved)} onClick={p.onSave}>
            <ActionIcon d={SAVE_PATH} filled={Boolean(p.saved)} />
            <span>{p.saved ? 'Saved' : 'Save'}</span>
          </button>
        )}
      </div>
      {p.topReply && (
        <div className={s.reply}>
          <span className={`${s.avatar} ${s.replyAvatar}`} aria-hidden="true">
            {p.topReply.name === 'Anonymous' ? <PersonIcon /> : p.topReply.name.slice(0, 1).toUpperCase()}
          </span>
          <p className={s.replyBubble}><b>{p.topReply.name}</b> {p.topReply.text}</p>
        </div>
      )}
    </article>
  );
}
