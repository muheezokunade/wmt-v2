import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { keepKeyboard, useKeyboard } from '../../components/ui/useKeyboard';
import { RantComment } from './RantCard';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LoadError, Button, ButtonLink, EmptyState, ScreenSkeleton, Sheet, Skeleton, SubHeader, VoiceNote } from '../../components/ui';
import { StillTaps } from '../../components/StillTaps';
import { Comment, KindIcon } from '../../components/ui/PostCard';
import { notLoaded } from '../../lib/loaded';
import { TabletColumn } from '../community/TabletColumn';
import { uploadFile } from '../../lib/files';
import { useGroupWord, useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { forgetNote } from '../../lib/keptNote';
import {
  communityRpc,
  TOO_MANY,
  tooMany,
  encodePostPhoto,
  useCommunityWrite,
  type CommunityKind,
  type CommunityAttachment,
  type CommunityReply,
  type HiddenMessage,
  type CommunityWrite,
  type PostDetail,
  type ReviewPost,
} from '../../lib/community';
import { PostMedia } from './PostMedia';
import { HIDDEN_WORDS, useHiding } from './useHiding';
import { fileLink } from '../../lib/files';
import { familyShortName } from '../../lib/families';
import { useMyInitials } from '../../lib/you';
import { MicIcon, PersonIcon, PhotoIcon, ShareIcon, TickIcon, TrashIcon } from '../../components/ui/icons';
import { useAboveTabBar } from '../../components/ui/useAboveTabBar';
import { useKeys } from '../../components/ui/useKeys';
import { FeedCard, SheetRow, type PhotoPost } from './Feed';
import s from './Feed.module.css';
import c from './Compose.module.css';

const VoiceRecorder = lazy(() => import('../../components/VoiceRecorder').then(({ VoiceRecorder }) => ({ default: VoiceRecorder })));

const MAX_POST = 2000;

/** One question for each kind, inside the box, and what the button says. */
const prompts: Record<CommunityKind, { ask: string; publish: string }> = {
  rant: { ask: 'What’s on your mind?', publish: 'Publish rant' },
  dua: { ask: 'What should we pray for?', publish: 'Publish du’a' },
  wins: { ask: 'What went well?', publish: 'Publish win' },
  deeds: { ask: 'What good did you do?', publish: 'Publish deed' },
  announcement: { ask: 'What’s the news?', publish: 'Publish announcement' },
};
/** N-42: no type picked yet. */
const unpicked = { ask: 'What’s on your mind?', publish: 'Publish' };

const types: { value: CommunityKind; label: string }[] = [
  { value: 'rant', label: 'Rant' },
  { value: 'dua', label: 'Du’a' },
  { value: 'wins', label: 'Win' },
  { value: 'deeds', label: 'Deed' },
  { value: 'announcement', label: 'Announcement' },
];

export function NewPostView({
  space,
  canModerate,
  save,
  storeFile = uploadFile,
  base = '/community',
}: {
  space: string;
  canModerate: boolean;
  save: CommunityWrite;
  storeFile?: (args: Parameters<typeof uploadFile>[0]) => Promise<{ id: string }>;
  base?: string;
}) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [kind, setKind] = useState<CommunityKind | null>(
    () =>
      types.find(
        (x) => x.value === search.get('kind') && (canModerate || x.value !== 'announcement'),
      )?.value ?? null,
  );
  const [id] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  // RANTS-PAGE: "Let it out" opens a rant straight at the microphone (?start=voice) or the photo picker (?start=photo).
  const start = kind === 'rant' ? search.get('start') : null;
  const [record, setRecord] = useState(start === 'voice');
  // A browser opens a file picker only from a tap, so ?start=photo puts the focus on Add photos, one tap away.
  useEffect(() => { if (start === 'photo') document.getElementById('post-photo')?.focus(); }, [start]);
  // TEN-MINUTES: a voice rant stays on this phone until it's posted, or thrown away here.
  const me = useAuth().user?.id;
  const kept = me ? `${me} rant` : undefined;
  const letGo = () => { if (kept) void forgetNote(kept); };
  const [voice, setVoice] = useState<{ blob: Blob; seconds: number } | null>(null);
  // Dec-54: a Rant holds up to 4 photos. The first goes with the post; the rest are added right after.
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const uploaded = useRef(new Map<Blob, string>());
  const posted = useRef(false);
  const [error, setError] = useState('');
  const attached = voice !== null || photos.length > 0;
  const canBeAnonymous = kind === 'rant' || kind === 'dua';
  /** The kind picked while something only a rant can have is attached: ask before it's thrown away. */
  const [asking, setAsking] = useState<CommunityKind | null>(null);
  function pick(next: CommunityKind) {
    if ((attached || record) && next !== 'rant') setAsking(next);
    else change(next);
  }
  function change(next: CommunityKind) {
    setAsking(null);
    setKind(next);
    if (voice || record) letGo();
    setVoice(null);
    setPhotos([]);
    setRecord(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!kind) return;
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    const rantVoice = kind === 'rant' ? voice : null;
    const rantPhotos = kind === 'rant' ? photos : [];
    const caption = String(data.get('body') ?? '').trim();
    if ((!rantVoice && !rantPhotos.length && caption.length < 2) || caption.length === 1) {
      setError('Write at least two characters for your post.');
      setBusy(false);
      return;
    }
    const store = async (args: { kind: CommunityAttachment; blob: Blob; seconds?: number }) => {
      const known = uploaded.current.get(args.blob);
      if (known) return known;
      const file = await storeFile({ spaceId: space, ...args });
      uploaded.current.set(args.blob, file.id);
      return file.id;
    };
    try {
      const fileIds = rantVoice
        ? [await store({ kind: 'community_voice_note', ...rantVoice })]
        : await Promise.all(rantPhotos.map((blob) => store({ kind: 'post_image', blob })));
      if (!posted.current) {
        await save('create_community_post', {
          p_space: space,
          p_id: id,
          p_kind: kind,
          p_body: caption || (rantVoice ? 'Voice rant' : rantPhotos.length > 1 ? 'Photos' : 'Photo'),
          p_file: fileIds[0] ?? null,
          p_anonymous: canBeAnonymous && anonymous,
          p_family: audience === 'family',
        });
        posted.current = true;
      }
      if (fileIds.length > 1) {
        try {
          await save('add_community_post_images', { p_post: id, p_files: fileIds.slice(1) });
        } catch (e) {
          // wrong_file here means a retry after the photos did attach (only the reply was lost).
          if (!(e instanceof Error && e.message === 'wrong_file')) throw new Error('photos_not_attached');
        }
      }
      if (rantVoice) letGo();
      navigate(base + '/post/' + id, { replace: true });
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'family_unavailable'
          ? 'Join a family before posting to it.'
          : e instanceof Error && e.message.includes('space_paused') && !posted.current
            ? 'This group is closed or paused, so nothing can be posted until it opens again.'
          : posted.current
            ? 'Your post is up with its first photo, but the others didn’t attach. Tap Attach photos to try again.'
            : tooMany(e) ? TOO_MANY : 'Couldn’t post. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  const [text, setText] = useState('');
  // A rant or a du'a starts anonymous (N-42). Once the member has chosen, changing the type keeps that choice.
  const [anonymous, setAnonymous] = useState(true);
  const group = useGroupWord();
  const [audience, setAudience] = useState<'space' | 'family'>('space');
  const [choosing, setChoosing] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  useAboveTabBar(page);
  // The writing box's ring is for the keyboard only (Muheez approved the page with no line).
  const keys = useKeys();
  const keyboard = useKeyboard();
  const words = kind ? prompts[kind] : unpicked;
  // Only a rant holds photos or a voice note, so adding a photo before picking a type picks Rant.
  const mayAttach = kind === 'rant' || kind === null;
  const ready = kind !== null && (text.trim().length >= 2 || (kind === 'rant' && attached));
  const photoLabel = photos.length ? 'Add another photo' : 'Add photos';
  return (
    <TabletColumn><div ref={page} className={`${c.page} ${keyboard.up ? c.typing : ''} ${keys ? c.keys : ''}`}
      style={{ '--vv-h': `${keyboard.height}px`, '--vv-top': `${keyboard.top}px` } as CSSProperties}>
      <header className={c.head}>
        <button type="button" className={c.back} aria-label="Close" onClick={() => navigate(base)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <h1 className={c.title}>New post</h1>
        {/* KEYBOARD: Post stays at the top, in sight whatever the keyboard covers. */}
        <button type="submit" form="new-post" className={c.publish} {...keepKeyboard} disabled={busy || preparingPhoto || record || !ready}>
          {busy ? 'Posting…' : posted.current ? 'Attach photos' : words.publish}
        </button>
      </header>
      {error && <p role="alert" className={c.error}>{error}</p>}
      <form id="new-post" ref={form} className={c.form} onSubmit={submit}>
        {/* KEYBOARD: between Post and the row of tools; only this part can scroll, and only when large text leaves no room. */}
        <div className={c.middle}>
        {/* The row scrolls sideways; a kind reached with the keyboard is brought fully into view, not left half under the edge. */}
        <fieldset className={c.types} data-scroll="" disabled={preparingPhoto || busy} {...keepKeyboard}
          onFocus={(e) => (e.target as HTMLElement).closest('label')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}>
          <legend className={s.said}>What kind of post is it?</legend>
          {types.filter((x) => canModerate || x.value !== 'announcement').map((x) => (
            <label key={x.value} className={`${c.type} ${c[x.value]}`}>
              <input type="radio" name="kind" value={x.value} checked={kind === x.value} onChange={() => pick(x.value)} />
              {/* The chosen kind: a fuller shade of its own colour and a tick, so it doesn't rest on colour alone. */}
              {kind === x.value ? <span className={c.chosen} aria-hidden="true"><TickIcon size={12} /></span> : x.value !== 'announcement' && <KindIcon kind={x.value} />}
              {x.label}
            </label>
          ))}
        </fieldset>
        {!kind && <p className={c.note}>Pick what kind of post it is.</p>}
        <div className={c.box}>
          <textarea
            id="post-body"
            className={c.text}
            name="body"
            aria-label="Your post"
            aria-describedby="post-help"
            placeholder={words.ask}
            minLength={2}
            maxLength={MAX_POST}
            required={!attached}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {/* Only near the limit, so nobody meets it without warning. */}
          <p className={c.count} aria-live="polite">{text.length > MAX_POST - 100 && `${(MAX_POST - text.length).toLocaleString('en-GB')} characters left`}</p>
          {kind === 'rant' && (photos.length > 0 || record || voice) && (
            <div className={c.attached}>
              {photos.length > 0 && (
                <ul className={s.thumbs} aria-label="Photos to post">
                  {photos.map((blob, n) => (
                    <li key={n}>
                      <PhotoThumb blob={blob} label={`Photo ${n + 1} of ${photos.length}`} />
                      <Button variant="soft" disabled={busy || posted.current}
                        onClick={() => setPhotos((list) => list.filter((x) => x !== blob))}>
                        {photos.length === 1 ? 'Remove photo' : `Remove photo ${n + 1}`}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {photos.length > 0 && (
                <p role="status" className={c.note}>{photos.length === 1 ? 'Photo attached.' : `${photos.length} photos attached.`} Up to 4. People may recognise what’s in them.</p>
              )}
              {record && (
                <>
                  <p className={c.note}>People who know you may recognise your voice.</p>
                  <Suspense fallback={<Skeleton width="100%" height={56} />}>
                    <VoiceRecorder targetSeconds={60} minSeconds={1} keepAs={kept} keepOnSend onSend={async ({ blob, seconds }) => {
                      setVoice({ blob, seconds });
                      setRecord(false);
                    }} />
                  </Suspense>
                  <Button variant="soft" onClick={() => { setRecord(false); letGo(); }}>Cancel recording</Button>
                </>
              )}
              {voice && (
                <div className={s.actions}>
                  <p>Voice rant attached.</p>
                  <Button variant="soft" disabled={busy} onClick={() => { setVoice(null); letGo(); }}>Remove attachment</Button>
                </div>
              )}
            </div>
          )}
        </div>
        </div>
        {/* KEYBOARD (Reviewer, #830 25 Dec): photo, voice and who sees it, in one row that sits on the keyboard. A tap on any of
            them keeps the keyboard up. */}
        <div ref={bar} className={c.dock}>
          <p id="post-help" className={c.note}>Be mindful of others, and keep their personal details private.</p>
          <div className={c.dockRow}>
            <div className={c.tools}>
              {mayAttach && !voice && !record && photos.length < 4 && (
                <label className={c.tool}>
                <input id="post-photo" className={c.file} type="file" accept="image/jpeg,image/png,image/webp" multiple
                  aria-label={photoLabel}
                  disabled={preparingPhoto || busy || posted.current}
                  onChange={async (event) => {
                    const input = event.currentTarget;
                    const files = Array.from(input.files ?? []);
                    if (!files.length) return;
                    setKind('rant');
                    setPreparingPhoto(true);
                    setError('');
                    try {
                      const room = 4 - photos.length;
                      const blobs = await Promise.all(files.slice(0, room).map(encodePostPhoto));
                      setPhotos((list) => [...list, ...blobs].slice(0, 4));
                      if (files.length > room) setError('A post holds 4 photos. We kept the first ' + room + '.');
                    } catch {
                      setError('Couldn’t prepare that photo. Choose a JPEG, PNG or WebP image.');
                    } finally {
                      input.value = '';
                      setPreparingPhoto(false);
                    }
                  }} />
                  <PhotoIcon size={20} />
                </label>
              )}
              {kind === 'rant' && !voice && !record && photos.length === 0 && (
                <button type="button" className={c.tool} {...keepKeyboard} aria-label="Record a voice rant"
                  disabled={preparingPhoto || busy} onClick={() => setRecord(true)}>
                  <MicIcon size={20} />
                </button>
              )}
            </div>
            {/* Who sees it: one small button with the choice; the choice itself is in a sheet. */}
            <button type="button" className={c.audienceButton} {...keepKeyboard} aria-haspopup="dialog"
              aria-label={`Who sees it: ${audience === 'family' ? 'My family only' : `All of ${group}`}`} onClick={() => setChoosing(true)}>
              {audience === 'family' ? 'Family' : `All of ${group}`}
            </button>
            {canBeAnonymous && (
              <button type="button" role="switch" className={c.nameSwitch} {...keepKeyboard} aria-checked={!anonymous} aria-describedby="post-name-help"
                onClick={() => setAnonymous(!anonymous)}>
                <span className={c.knob} aria-hidden="true">{!anonymous && <TickIcon size={12} />}</span>Show my name
              </button>
            )}
          </div>
          {canBeAnonymous && <p id="post-name-help" className={c.note}>{anonymous ? 'No name shown. Moderators can see your name if a post is reported.' : 'Your name shows on this post.'}</p>}
        </div>
      </form>
      {choosing && (
        <Sheet title="Who sees it?" closeRow closeLabel="Done" onClose={() => setChoosing(false)}>
          <fieldset className={c.choices}>
            <legend className={s.said}>Who sees it?</legend>
            {([['space', `All of ${group}`], ['family', 'My family only']] as const).map(([value, label]) => (
              <label key={value} className={c.choice}>
                <input type="radio" name="audience" value={value} checked={audience === value}
                  onChange={() => { setAudience(value); setChoosing(false); }} />
                <span>{label}</span>{audience === value && <TickIcon />}
              </label>
            ))}
          </fieldset>
        </Sheet>
      )}
      {asking && (
        <Sheet title="Remove what you attached?" closeLabel="Keep my rant" onClose={() => setAsking(null)}>
          <p className={c.ask}>Only a rant can have photos or a voice note. Remove them?</p>
          <Button block onClick={() => change(asking)}>Remove and change</Button>
        </Sheet>
      )}
    </div></TabletColumn>
  );
}

export function NewPost() {
  const space = useSpace();
  const write = useCommunityWrite();
  return (
    <NewPostView
      space={space.id}
      canModerate={['owner', 'admin', 'moderator'].includes(space.role)}
      save={write}
    />
  );
}

export function DetailView({
  detail,
  write,
  base = '/community',
  loadMedia,
  initials = '',
}: {
  detail: PostDetail;
  /** The member's own, beside the comment box. */
  initials?: string;
  write: CommunityWrite;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  const [parent, setParent] = useState<CommunityReply | null>(null);
  const [id, setId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // The box grows with the words, up to its max-height.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = '';
    if (draft) el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft]);
  // The row sits on top of the tab bar, which is taller at large text sizes.
  const row = useRef<HTMLFormElement>(null);
  useAboveTabBar(row);
  const answer = (reply: CommunityReply | null) => {
    setParent(reply);
    box.current?.focus();
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // DELETE-MY-POST: your own comment, asked once.
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<CommunityReply | null>(null);
  const [gone, setGone] = useState('');
  async function deleteComment(reply: CommunityReply) {
    setDeleting(null);
    setGone('');
    try {
      await write('delete_my_community_reply', { p_reply: reply.id });
      setGone('Your comment was deleted.');
    } catch (e) {
      setGone(e instanceof Error && e.message === 'not_allowed' ? 'Your comment was deleted.' : tooMany(e) ? TOO_MANY : 'Couldn’t delete it. Try again.');
    }
    box.current?.focus();
  }
  // KEYBOARD: the comment field sits on the keyboard, with Send in sight.
  const keyboard = useKeyboard();
  // RANTS-PAGE: a rant's own page uses the Rants page's card and comments; a comment's like is the reader's own.
  const rant = detail.post.kind === 'rant';
  async function likeComment(reply: CommunityReply) {
    setGone('');
    try {
      await write('like_community_reply', { p_reply: reply.id, p_like: !reply.liked });
    } catch (e) {
      setGone(tooMany(e) ? TOO_MANY : 'Couldn’t save that. Try again.');
    }
  }
  const moderate = (p_what: string) => (p_id: string, p_do: string) => write('moderate_message', { p_what, p_id, p_do });
  const post = useHiding('post', [detail.post], moderate('post'));
  const comments = useHiding('comment', detail.replies, moderate('comment'));
  const shown = detail.replies.filter((r) => !r.hidden && !comments.undo(r.id)).length;
  const closed = Boolean(detail.post.hidden || post.undo(detail.post.id));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await write('reply_community_post', {
        p_post: detail.post.id,
        p_id: id,
        p_parent: parent?.id ?? null,
        p_body: draft,
      });
      setDraft('');
      setParent(null);
      setId(crypto.randomUUID());
    } catch (e) {
      setError(tooMany(e) ? TOO_MANY : 'Couldn’t send that. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <TabletColumn>
      <SubHeader title="Post" backTo={base} />
      <div className={s.body}>
        {post.undo(detail.post.id) ?? <FeedCard post={detail.post} write={write} base={base} loadMedia={loadMedia} onComment={() => answer(null)} onHide={() => post.ask(detail.post)}
          onDeleted={() => navigate(base)} look={rant ? 'rant' : undefined} />}
        <section className={s.comments}>
          <h2>{shown ? `${shown} ${shown === 1 ? 'comment' : 'comments'}` : 'Comments'}</h2>
          {comments.rows.length ? comments.rows.map((reply) => comments.undo(reply.id) ? <div key={reply.id} className={s.goneComment}>{comments.undo(reply.id)}</div> : (
            rant ? (
              <RantComment key={reply.id} reply={reply}
                note={!reply.hidden ? undefined : reply.me ? HIDDEN_WORDS : 'This comment was hidden.'}
                onLike={reply.hidden ? undefined : () => void likeComment(reply)}
                onReply={closed || reply.hidden ? undefined : () => answer(reply)}
                onHide={detail.post.can_hide && !reply.hidden ? () => comments.ask(reply) : undefined}
                onMore={reply.me && !reply.hidden ? () => setDeleting(reply) : undefined} />
            ) :
            <Comment key={reply.id} name={reply.author} text={reply.body} nested={Boolean(reply.parent_id)}
              note={!reply.hidden ? undefined : reply.me ? HIDDEN_WORDS : 'This comment was hidden.'}
              onReply={closed || reply.hidden ? undefined : () => answer(reply)}
              onHide={detail.post.can_hide && !reply.hidden ? () => comments.ask(reply) : undefined}
              onDelete={reply.me && !reply.hidden ? () => setDeleting(reply) : undefined} />
          )) : closed ? null : <p>No comments yet. Yours can be the first.</p>}
        </section>
        {gone && <p role="status">{gone}</p>}
        {post.sheet}
        {comments.sheet}
        {deleting && (
          <Sheet title="Delete your comment?" closeRow closeLabel="Keep it" onClose={() => setDeleting(null)}>
            <p className={s.sheetLead}>Your comment goes for everyone{detail.replies.some((r) => r.parent_id === deleting.id) ? ', and the replies to it stay' : ''}. You can’t undo this.</p>
            <div className={s.sheetRows}>
              <SheetRow icon={<TrashIcon />} danger onClick={() => void deleteComment(deleting)}>Delete my comment</SheetRow>
            </div>
          </Sheet>
        )}
        {!closed && <form ref={row} onSubmit={submit} className={`${s.write} ${keyboard.up ? s.writeOnKeyboard : ''}`}
          style={{ '--vv-h': `${keyboard.height}px`, '--vv-top': `${keyboard.top}px` } as CSSProperties}>
          {parent && (
            <div className={s.replyingTo}>
              <span>Replying to {parent.author === 'Anonymous' ? 'Anonymous member' : parent.author}</span>
              <button type="button" onClick={() => answer(null)}>Cancel</button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <div className={s.writeRow}>
            <span className={s.startAvatar} aria-hidden="true">{initials || <PersonIcon />}</span>
            <textarea ref={box} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} required minLength={2} maxLength={1000}
              aria-label={parent ? 'Reply to ' + parent.author : 'Write a comment'}
              placeholder={parent ? 'Write a reply…' : 'Write a comment…'} />
            <button type="submit" className={s.send} {...keepKeyboard} aria-label="Send" disabled={busy || draft.trim().length < 2}><ShareIcon /></button>
          </div>
        </form>}
      </div>
    </TabletColumn>
  );
}

export function Post() {
  const { id } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const myInitials = useMyInitials();
  const write = useCommunityWrite();
  const query = useQuery({
    queryKey: ['community', space, user, 'post', id],
    enabled: !!id && !!user,
    queryFn: () => communityRpc<PostDetail>('community_post', { p_post: id }),
  });
  if (!query.data)
    return (
      <TabletColumn>
        <SubHeader title="Post" backTo="/community" />
        <div className={s.body}>
          {query.isError && query.error.message === 'post_unavailable' ? 'This post isn’t here any more. It may have been removed.'
            : notLoaded(query) ? <LoadError what="this post" reads={[query]} />
              : <ScreenSkeleton label="Loading the post" hero={false} rows={3} />}
        </div>
      </TabletColumn>
    );
  return <DetailView detail={query.data} write={write} initials={myInitials} />;
}

const reportDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));

export function ModerationView({
  posts,
  hidden = [],
  me,
  play = async (id) => new Audio(await fileLink(id)).play(),
  write,
  base = '/community',
}: {
  posts: ReviewPost[];
  /** Hidden in the last 30 days, newest first. */
  hidden?: HiddenMessage[];
  /** Nobody decides on a report about their own. */
  me?: string;
  play?: (fileId: string) => Promise<void>;
  write: CommunityWrite;
  base?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  async function decide(what: string, id: string, act: string) {
    setBusy(true);
    setError(false);
    try {
      await write('moderate_message', { p_what: what, p_id: id, p_do: act });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SubHeader title="Moderation queue" backTo={base} />
      <div className={s.body}>
        {error && <p role="alert">Couldn’t save the review.</p>}
        {posts.length ? (
          <StillTaps of={posts.map((post) => post.id).join()}>{posts.map((post) => (
            <article className={s.block} key={post.id}>
              <strong>
                {post.author}
                {post.anonymous ? ' · posted anonymously' : ''}
              </strong>
              {post.what === 'family' && <small>In the {familyShortName(post.family ?? '')} family’s private chat</small>}
              {post.body && <p>{post.body}</p>}
              {post.voice && <VoiceNote from={post.author} seconds={post.seconds ?? 30} onPlay={() => void play(post.voice!).catch(() => setPlayError(post.id))} />}
              {playError === post.id && <p role="alert">That voice note won’t play right now. Try again.</p>}
              {post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} />}
              {/* N-49: a person can report a post once, so each reason is one person. */}
              <div className={s.reported}>
                <strong>Reported by {post.reasons.length} {post.reasons.length === 1 ? 'person' : 'people'}{post.newest && `${post.reasons.length === 1 ? '' : ', last'} on ${reportDay(post.newest)}`}</strong>
                <ul aria-label="What they said">
                  {post.reasons.map((reason, i) => (
                    <li key={i}>{reason}</li>
                  ))}
                </ul>
              </div>
              {me && post.author_id === me ? <p>This is yours, so someone else has to decide.</p> : <div className={s.actions}>
                <Button
                  disabled={busy}
                  onClick={() => void decide(post.what ?? 'post', post.id, 'hide')}
                >
                  Hide {post.what === 'family' ? 'message' : 'post'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void decide(post.what ?? 'post', post.id, 'keep')}
                >
                  Keep {post.what === 'family' ? 'message' : 'post'}
                </Button>
              </div>}
            </article>
          ))}</StillTaps>
        ) : (
          <p>No reports waiting.</p>
        )}
        {hidden.length > 0 && (
          <section className={s.hiddenList} aria-labelledby="hidden-h">
            <h2 id="hidden-h">Hidden in the last 30 days</h2>
            {hidden.map((m) => (
              <article className={s.hiddenOwn} key={m.id}>
                <strong>{m.author ?? 'Anonymous member'}</strong>
                <small>{m.what === 'family' ? `Message in the ${familyShortName(m.family ?? '')} family’s private chat` : m.what === 'comment' ? 'Comment' : 'Post'} · hidden on {reportDay(m.hidden_at)}</small>
                <p>{m.body || 'Voice note'}</p>
                {m.can_show ? <div className={s.actions}><Button variant="secondary" disabled={busy} aria-label={`Show again: ${m.author ?? 'Anonymous member'}’s ${m.what === 'family' ? 'message' : m.what}`} onClick={() => void decide(m.what, m.id, 'show')}>Show again</Button></div>
                  : <small>This is yours, so someone else has to decide.</small>}
              </article>
            ))}
          </section>
        )}
      </div>
    </>
  );
}

export function Moderation() {
  const space = useSpace();
  const user = useAuth().user?.id;
  const write = useCommunityWrite();
  const query = useQuery({
    queryKey: ['community', space.id, user, 'reports'],
    enabled: !!user,
    queryFn: () =>
      communityRpc<ReviewPost[]>('community_review_queue', {
        p_space: space.id,
      }),
  });
  const hidden = useQuery({
    queryKey: ['community', space.id, user, 'hidden'],
    enabled: !!user,
    queryFn: () => communityRpc<HiddenMessage[]>('hidden_messages', { p_space: space.id }),
  });
  if (!query.data)
    return (
      <>
        <SubHeader title="Moderation queue" backTo="/community" />
        <div className={s.body}>
          {query.isError && query.error.message === 'moderator_required' ? 'This queue is available to moderators.'
            : notLoaded(query) ? <LoadError what="the reports" reads={[query]} />
              : <ScreenSkeleton label="Loading reports" hero={false} rows={3} />}
        </div>
      </>
    );
  return <ModerationView posts={query.data} hidden={hidden.data} me={user} write={write} />;
}

function PhotoThumb({ blob, label }: { blob: Blob; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);
  return url ? <img src={url} alt={label} /> : null;
}

/** RANT-LINKEDIN: Saved posts (/community/saved), newest saved first; Save on a post adds or removes it. */
export function SavedView({ posts, write, base = '/community' }: { posts: PhotoPost[]; write: CommunityWrite; base?: string }) {
  return (
    <TabletColumn>
      <SubHeader title="Saved posts" subline="Only you see these" backTo={base} />
      <div className={`${s.body} ${s.feed}`}>
        {posts.length ? posts.map((post) => <FeedCard key={post.id} post={post} write={write} base={base} />)
          : <EmptyState art="saved" action={<ButtonLink variant="secondary" to={base}>Go to Community</ButtonLink>}>Nothing saved yet. Tap Save on a post to keep it here.</EmptyState>}
      </div>
    </TabletColumn>
  );
}

export function Saved() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const write = useCommunityWrite();
  const query = useQuery({
    queryKey: ['community', space, user, 'saved'],
    enabled: !!user,
    queryFn: () => communityRpc<PhotoPost[]>('my_saved_posts', { p_space: space }),
  });
  if (!query.data)
    return (
      <TabletColumn>
        <SubHeader title="Saved posts" backTo="/community" />
        <div className={s.body}>
          {notLoaded(query) ? <LoadError what="your saved posts" reads={[query]} /> : <ScreenSkeleton label="Loading saved posts" hero={false} rows={3} />}
        </div>
      </TabletColumn>
    );
  return <SavedView posts={query.data} write={write} />;
}
