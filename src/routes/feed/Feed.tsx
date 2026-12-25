import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGroupWord } from '../../app/space';
import { Button, ButtonLink, EmptyState, POST_KINDS, Sheet } from '../../components/ui';
import { KindIcon, PostCard } from '../../components/ui/PostCard';
import { initials } from '../../lib/families';
import { postMeta, type FeedPost } from '../../lib/postMeta';
import {
  TOO_MANY,
  tooMany,
  type CommunityFeed,
  type CommunityWrite,
} from '../../lib/community';
import { FlagIcon, FollowIcon, HideIcon, MuteIcon, PhotoIcon, RepostIcon, SaveIcon, ShareIcon, TrashIcon } from '../../components/ui/icons';
import { PostMedia } from './PostMedia';
import { RantCardView } from './RantCard';
import { frameShape } from '../../lib/commentTime';
import type { PostKind } from '../../components/ui';
import { HIDDEN_WORDS, hideWords, useHiding } from './useHiding';
import s from './Feed.module.css';

/** The post the feed sends, with RANT-LINKEDIN's extra lines. */
export type PhotoPost = FeedPost;

/** POST-SHEET: "Your rant", "Your du'a", … for the sheet's title and the delete question. */
export const kindWord = (kind: string) => (kind === 'rant' ? 'rant' : kind === 'dua' ? 'du’a' : kind === 'wins' ? 'win' : kind === 'deeds' ? 'deed' : 'post');

/** POST-SHEET (Reviewer, #830 25 Dec): one row of the post's choices. */
export function SheetRow({ icon, danger, ...rest }: { icon: ReactNode; danger?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`${s.sheetRow} ${danger ? s.sheetDanger : ''}`} {...rest}>
      {icon}<span>{rest.children}</span>
    </button>
  );
}

/** DELETE-MY-POST: what goes, naming only what the post has. */
export function whatGoes(post: Pick<FeedPost, 'attachment' | 'reply_count'>) {
  const parts = ['Your words'];
  if (post.attachment === 'post_image') parts.push('photos');
  if (post.attachment && post.attachment !== 'post_image') parts.push('voice note');
  if (post.reply_count > 0) parts.push('the comments');
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${list} go for everyone. You can’t undo this.`;
}

export function FeedCard({
  post,
  write,
  base = '/community',
  loadMedia,
  onComment,
  onHide,
  onDeleted,
  look,
}: {
  /** RANTS-PAGE: the Rants page and a rant's own page show the rant as a card. */
  look?: 'rant';
  /** DELETE-MY-POST: on the post's own page, where to go once it's deleted. */
  onDeleted?: () => void;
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
  // POST-SHEET: ⋯ opens the choices in a sheet from the bottom (it used to open a row under the whole post, often below
  // the screen). 'report' is the report form inside the same sheet.
  const [sheet, setSheet] = useState<null | 'choices' | 'report' | 'delete'>(null);
  const block = useRef<HTMLDivElement>(null);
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
    setSheet(null);
    await submit(
      'report_community_post',
      { p_reason: reason },
      'Report sent to moderators.',
    );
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
  // DELETE-MY-POST: asked once, then gone for everyone. Focus moves to the next post (or the page goes back).
  async function remove() {
    setSheet(null);
    setWorking(true);
    setNotice('');
    const next = block.current?.nextElementSibling?.querySelector<HTMLElement>('button, a[href]') ?? null;
    try {
      await write('delete_my_community_post', { p_post: post.id });
    } catch (e) {
      // Already deleted (a second tap, or a lost answer the first time): it's gone either way.
      if (!(e instanceof Error && e.message === 'not_allowed')) {
        setNotice(tooMany(e) ? TOO_MANY : 'Couldn’t delete it. Try again.');
        setWorking(false);
        return;
      }
    }
    setWorking(false);
    if (onDeleted) onDeleted();
    else next?.focus();
  }
  const react = () => {
    if (!working && !(post.kind === 'deeds' && post.reacted))
      void submit('react_community_post', { p_on: !post.reacted });
  };
  if (post.hidden)
    return <article className={s.hiddenOwn}><strong>{HIDDEN_WORDS}</strong><p>{post.body}</p></article>;
  return (
    <div className={s.block} ref={block}>
      {post.kind === 'announcement' ? (
        <article className={s.prompt}>
          <strong>Announcement · {post.author}</strong>
          <p>{post.body}</p>
          <ButtonLink variant="soft" to={to}>
            Open announcement
          </ButtonLink>
          <Button variant="soft" aria-haspopup="dialog" onClick={() => setSheet('choices')}>
            More options
          </Button>
        </article>
      ) : look === 'rant' ? (
        <RantCardView
          post={post}
          attachment={post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} load={loadMedia}
            shape={post.attachment === 'post_image' ? frameShape(post.image_sizes?.[0]) : undefined} />}
          onLike={react}
          onComment={onComment ?? (() => navigate(to))}
          onShare={() => void share()}
          onSave={() => { if (!working) void submit('toggle_post_save', {}, post.saved ? 'Removed from your saved posts.' : 'Saved. Find it in Saved posts.'); }}
          onMore={() => setSheet('choices')}
        />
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
          onMore={() => setSheet('choices')}
        />
      )}
      {sheet === 'choices' && (
        <Sheet title={post.me ? `Your ${kindWord(post.kind)}` : 'This post'} closeRow closeLabel="Close" onClose={() => setSheet(null)}>
          <div className={s.sheetRows}>
            {post.me ? (
              <>
                <SheetRow icon={<ShareIcon />} onClick={() => { setSheet(null); void share(); }}>Share</SheetRow>
                <SheetRow icon={<SaveIcon />} disabled={working}
                  onClick={() => { setSheet(null); void submit('toggle_post_save', {}, post.saved ? 'Removed from your saved posts.' : 'Saved. Find it in Saved posts.'); }}>
                  {post.saved ? 'Remove from saved' : 'Save'}
                </SheetRow>
                <SheetRow icon={<TrashIcon />} danger disabled={working} onClick={() => setSheet('delete')}>Delete my {kindWord(post.kind)}</SheetRow>
              </>
            ) : (
              <>
                {post.kind === 'rant' && !post.repost && (
                  <SheetRow icon={<RepostIcon />} disabled={working} onClick={() => { setSheet(null); void submit('repost_community_post', {}, 'Reposted to Rant.'); }}>Repost</SheetRow>
                )}
                {post.author && !post.anonymous && (
                  <>
                    <SheetRow icon={<FollowIcon />} disabled={working}
                      onClick={() => { setSheet(null); void submit('set_community_preference', { p_preference: 'follow', p_on: !post.followed }); }}>
                      {post.followed ? 'Unfollow' : 'Follow'} {post.author}
                    </SheetRow>
                    <SheetRow icon={<MuteIcon />} disabled={working}
                      onClick={() => { setSheet(null); void submit('set_community_preference', { p_preference: 'mute', p_on: true }, 'Author muted.'); }}>
                      Mute {post.author}
                    </SheetRow>
                  </>
                )}
                {post.can_hide && onHide && <SheetRow icon={<HideIcon />} disabled={working} onClick={() => { setSheet(null); onHide(); }}>{hideWords('post')}</SheetRow>}
                <SheetRow icon={<FlagIcon />} danger disabled={working} onClick={() => setSheet('report')}>Report post</SheetRow>
              </>
            )}
          </div>
        </Sheet>
      )}
      {sheet === 'delete' && (
        <Sheet title={`Delete your ${kindWord(post.kind)}?`} closeRow closeLabel="Keep it" onClose={() => setSheet(null)}>
          <p className={s.sheetLead}>{whatGoes(post)}</p>
          <div className={s.sheetRows}>
            <SheetRow icon={<TrashIcon />} danger disabled={working} onClick={() => void remove()}>Delete my {kindWord(post.kind)}</SheetRow>
          </div>
        </Sheet>
      )}
      {sheet === 'report' && (
        <Sheet title="Report post" closeRow closeLabel="Close" onClose={() => setSheet(null)}>
          <form className={s.sheetForm} onSubmit={sendReport}>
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
        </Sheet>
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
  look,
}: {
  /** RANTS-PAGE: each rant as the Rants page's card. */
  look?: 'rant';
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
          <FeedCard key={post.id} post={post} write={write} base={base} loadMedia={loadMedia} onHide={() => hiding.ask(post)} look={look} />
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
