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
};

/** RANT-LINKEDIN: a post's words show 4 lines, then "…see more" opens the rest in place, paragraphs kept. */
function PostText({ text }: { text: string }) {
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
      <p ref={box} className={s.text} data-clamped={!open || undefined}>{text}</p>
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

/** A Community post, edge to edge like LinkedIn (RANT-LINKEDIN, Muheez's mockup, 20 Dec). */
export function PostCard(p: PostCardProps) {
  const k = POST_KINDS[p.kind];
  const count = p.othersCount + (p.reacted ? 1 : 0);
  return (
    <article className={`${s.post} ${s[p.kind]}`}>
      <div className={s.head}>
        {p.author ? (
          <span className={s.avatar} aria-hidden="true">{p.author.initials}</span>
        ) : (
          <span className={`${s.avatar} ${s.anon}`} aria-hidden="true"><PersonIcon /></span>
        )}
        <div className={s.who}>
          <div className={s.name}>{p.author ? p.author.name : 'Anonymous'}</div>
          {p.meta && <div className={s.meta}>{p.meta}</div>}
          <span className={s.label}>{k.label}</span>
        </div>
        {p.onMore && (
          <button type="button" className={s.iconBtn} aria-label="More options" onClick={p.onMore}>···</button>
        )}
      </div>
      <PostText text={p.text} />
      {p.attachment && <div className={s.attachment}>{p.attachment}</div>}
      <div className={s.counts}>
        <span className={s.countLeft}>
          <span className={s.kindDot} aria-hidden="true"><ActionIcon d={REACTION_PATHS[k.icon]} filled={k.icon !== 'check'} /></span>
          <span>{reactionLine(p.kind, count, p.reacted)}</span>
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
