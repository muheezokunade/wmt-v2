import type { ReactNode } from 'react';
import { POST_KINDS, REACTION_PATHS, reactionCountText, type PostKind } from './constants';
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
  topReply?: { name: string; text: string };
  replyCount?: number;
  onViewReplies?: () => void;
};

/** A Community post: big tinted card, one reaction, replies (07 A3). */
export function PostCard(p: PostCardProps) {
  const k = POST_KINDS[p.kind];
  const count = p.othersCount + (p.reacted ? 1 : 0);
  return (
    <article className={`${s.post} ${s[p.kind]}`}>
      <div className={s.head}>
        {p.author ? (
          <span className={s.avatar} aria-hidden="true">
            {p.author.initials}
          </span>
        ) : (
          <span className={`${s.avatar} ${s.anon}`} aria-hidden="true">
            <PersonIcon />
          </span>
        )}
        <div className={s.who}>
          <div className={s.name}>{p.author ? p.author.name : 'Anonymous'}</div>
          <div className={s.meta}>{p.meta}</div>
        </div>
        {p.onMore && (
          <button type="button" className={s.iconBtn} aria-label="More options" onClick={p.onMore}>
            ···
          </button>
        )}
      </div>
      <div className={s.card}>
        <span className={s.label}>{k.label}</span>
        <p className={s.text}>{p.text}</p>
        {p.attachment}
      </div>
      <div className={s.actions}>
        <button type="button" className={s.react} aria-pressed={p.reacted} onClick={p.onReact}>
          <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={REACTION_PATHS[k.icon]} />
          </svg>
          {p.reacted ? k.done : k.verb}
        </button>
        {p.onReply && (
          <button type="button" className={s.iconBtn} aria-label="Reply" onClick={p.onReply}>
            <ReplyIcon />
          </button>
        )}
        {p.onShare && (
          <button type="button" className={s.iconBtn} aria-label="Share" onClick={p.onShare}>
            <ShareIcon />
          </button>
        )}
      </div>
      <div className={s.foot}>
        <div className={s.count}>{reactionCountText(p.kind, count)}</div>
        {p.topReply && (
          <div>
            <b>{p.topReply.name}</b> {p.topReply.text}
          </div>
        )}
        {p.replyCount !== undefined && p.replyCount > 1 && (
          <button type="button" className={s.more} onClick={p.onViewReplies}>
            View all {p.replyCount} replies
          </button>
        )}
      </div>
    </article>
  );
}
