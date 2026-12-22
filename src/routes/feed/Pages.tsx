import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LoadError, Button, ButtonLink, Comment, EmptyState, KindIcon, ScreenSkeleton, Skeleton, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { uploadFile } from '../../lib/files';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  communityRpc,
  encodePostPhoto,
  useCommunityWrite,
  type CommunityKind,
  type CommunityAttachment,
  type CommunityReply,
  type CommunityWrite,
  type PostDetail,
  type ReviewPost,
} from '../../lib/community';
import { PostMedia } from './PostMedia';
import { useMyInitials } from '../../lib/you';
import { PersonIcon, ShareIcon } from '../../components/ui/icons';
import { FeedCard, type PhotoPost } from './Feed';
import s from './Feed.module.css';
import c from './Compose.module.css';

const VoiceRecorder = lazy(() => import('../../components/VoiceRecorder').then(({ VoiceRecorder }) => ({ default: VoiceRecorder })));

const MAX_POST = 2000;

/** RANT-COMPOSE: each wall's title, prompt and colour in the composer (Muheez, 19 Dec). */
const prompts: Record<CommunityKind, { title: string; big: string; small: string }> = {
  rant: { title: 'New rant', big: 'What’s on your mind?', small: 'Let it out. This is your space.' },
  dua: { title: 'New du’a request', big: 'What should we pray for?', small: 'Share your du’a request. The community will make du’a for you.' },
  wins: { title: 'New win', big: 'What did you win today?', small: 'Big or small, share it. Your win can lift someone else.' },
  deeds: { title: 'New good deed', big: 'What good did you do?', small: 'Inspire someone else to do good too.' },
  announcement: { title: 'New announcement', big: 'What’s the news?', small: 'Everyone in WMT will see this.' },
};

/** N-42: opened from "+" with no type picked yet. */
const unpicked = { title: 'New post', big: 'What’s on your mind?', small: 'Pick what kind of post it is, then write.' };

const types: { value: CommunityKind; label: string }[] = [
  { value: 'rant', label: 'Rant' },
  { value: 'dua', label: 'Du’a' },
  { value: 'wins', label: 'Win' },
  { value: 'deeds', label: 'Good deed' },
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
  const [record, setRecord] = useState(false);
  const [voice, setVoice] = useState<{ blob: Blob; seconds: number } | null>(null);
  // Dec-54: a Rant holds up to 4 photos. The first goes with the post; the rest are added right after.
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const uploaded = useRef(new Map<Blob, string>());
  const posted = useRef(false);
  const [error, setError] = useState('');
  const attached = voice !== null || photos.length > 0;
  const canBeAnonymous = kind === 'rant' || kind === 'dua';
  function pick(next: CommunityKind) {
    setKind(next);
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
          p_anonymous: canBeAnonymous && data.has('anonymous'),
          p_family: data.get('audience') === 'family',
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
      navigate(base + '/post/' + id, { replace: true });
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'family_unavailable'
          ? 'Join a family before posting to it.'
          : posted.current
            ? 'Your post is up with its first photo, but the others didn’t attach. Tap Attach photos to try again.'
            : 'Couldn’t post. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  const [text, setText] = useState('');
  // A rant or a du'a starts anonymous (N-42). Once the member has chosen, changing the type keeps that choice.
  const [anonymous, setAnonymous] = useState(true);
  const [audience, setAudience] = useState<'space' | 'family'>('space');
  const form = useRef<HTMLFormElement>(null);
  const words = kind ? prompts[kind] : unpicked;
  // Only a rant holds photos or a voice note, so adding one before picking a type picks Rant.
  const mayAttach = kind === 'rant' || kind === null;
  const ready = kind !== null && (text.trim().length >= 2 || (kind === 'rant' && attached));
  const photoLabel = photos.length ? 'Add another photo' : 'Add a photo';
  return (
    <div className={c.page}>
      <header className={c.head}>
        <button type="button" className={c.back} aria-label="Back" onClick={() => navigate(base)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <h1 className={c.title}>{words.title}</h1>
        <button type="submit" form="new-post" className={c.publish} disabled={busy || preparingPhoto || record || !ready}>
          {busy ? 'Posting…' : posted.current ? 'Attach photos' : 'Publish'}
        </button>
      </header>
      <form id="new-post" ref={form} className={c.form} onSubmit={submit}>
        <fieldset className={c.types} disabled={preparingPhoto || busy}>
          <legend>What kind of post is it?</legend>
          {types.filter((x) => canModerate || x.value !== 'announcement').map((x) => (
            <label key={x.value} className={`${c.type} ${c[x.value]}`}>
              <input type="radio" name="kind" value={x.value} checked={kind === x.value} onChange={() => pick(x.value)} />
              {x.value !== 'announcement' && <KindIcon kind={x.value} />}
              {x.label}
            </label>
          ))}
        </fieldset>
        {canBeAnonymous && (
          <div className={c.who}>
            <span className={c.whoIcon} aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
            </span>
            <div className={c.whoText}>
              <p className={c.whoTitle}>{anonymous ? 'Posting anonymously' : 'Posting with your name'}</p>
              <p className={c.whoSub}>{anonymous ? 'Your name is hidden from members. Moderators can see it if they review a report.' : 'Members will see your name.'}</p>
            </div>
            <input type="checkbox" role="switch" className={c.switch} name="anonymous" aria-label="Post anonymously"
              checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
          </div>
        )}
        <div className={c.chips}>
          <label className={c.chip}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {audience === 'space'
                ? <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9s1.3-6.3 3.8-9z" /></>
                : <><circle cx="9" cy="9" r="3" /><circle cx="17" cy="10" r="2.5" /><path d="M3 20c.8-3 3-4.5 6-4.5s5.2 1.5 6 4.5M15 15.5c2.4 0 4.3 1.3 5 3.5" /></>}
            </svg>
            {audience === 'space' ? 'All of WMT' : 'My family only'}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            <select name="audience" aria-label="Who can see it?" value={audience} onChange={(e) => setAudience(e.target.value as 'space' | 'family')}>
              <option value="space">All of WMT</option>
              <option value="family">My family only</option>
            </select>
          </label>
        </div>
        <div className={kind ? `${c.box} ${c[kind]}` : c.box}>
          {!text && (
            <div className={c.hint} aria-hidden="true">
              <p className={c.hintBig}>{words.big}</p>
              <p className={c.hintSmall}>{words.small}</p>
            </div>
          )}
          <textarea
            id="post-body"
            className={c.text}
            name="body"
            aria-label="Your post"
            aria-describedby="post-help"
            minLength={2}
            maxLength={MAX_POST}
            required={!attached}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className={c.tools}>
          {mayAttach && !voice && !record && photos.length < 4 && (
            <label className={c.tool} title={photoLabel}>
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
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></svg>
            </label>
          )}
          {mayAttach && !voice && !record && photos.length === 0 && (
            <button type="button" className={c.tool} aria-label="Record a voice rant" title="Record a voice rant"
              disabled={preparingPhoto || busy} onClick={() => { setKind('rant'); setRecord(true); }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></svg>
            </button>
          )}
          <span className={c.count} data-near={text.length > MAX_POST - 100 || undefined} aria-live="polite">
            {text.length.toLocaleString('en-GB')} / {MAX_POST.toLocaleString('en-GB')}
          </span>
        </div>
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
                  <VoiceRecorder targetSeconds={60} minSeconds={1} onSend={async ({ blob, seconds }) => {
                    setVoice({ blob, seconds });
                    setRecord(false);
                  }} />
                </Suspense>
                <Button variant="soft" onClick={() => setRecord(false)}>Cancel recording</Button>
              </>
            )}
            {voice && (
              <div className={s.actions}>
                <p>Voice rant attached.</p>
                <Button variant="soft" disabled={busy} onClick={() => setVoice(null)}>Remove attachment</Button>
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className={c.error}>{error}</p>}
        <p id="post-help" className={c.mindful}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6l8-3z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
          Express yourself freely. Be mindful of others, and keep their personal details private.
        </p>
      </form>
    </div>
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
  useLayoutEffect(() => {
    const bar = document.querySelector('nav[aria-label="Main"]');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => row.current?.style.setProperty('--tab-bar', `${bar.getBoundingClientRect().height}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const answer = (reply: CommunityReply | null) => {
    setParent(reply);
    box.current?.focus();
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(false);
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
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SubHeader title="Post" backTo={base} />
      <div className={s.body}>
        <FeedCard post={detail.post} write={write} base={base} loadMedia={loadMedia} onComment={() => answer(null)} />
        <section className={s.comments}>
          <h2>Comments</h2>
          {detail.replies.length ? detail.replies.map((reply) => (
            <Comment key={reply.id} name={reply.author} text={reply.body} nested={Boolean(reply.parent_id)} onReply={() => answer(reply)} />
          )) : <p>No comments yet. Yours can be the first.</p>}
        </section>
        <form ref={row} onSubmit={submit} className={s.write}>
          {parent && (
            <div className={s.replyingTo}>
              <span>Replying to {parent.author}</span>
              <button type="button" onClick={() => answer(null)}>Cancel</button>
            </div>
          )}
          {error && <p role="alert">Couldn’t send that. Try again.</p>}
          <div className={s.writeRow}>
            <span className={s.startAvatar} aria-hidden="true">{initials || <PersonIcon />}</span>
            <textarea ref={box} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} required minLength={2} maxLength={1000}
              aria-label={parent ? 'Reply to ' + parent.author : 'Write a comment'}
              placeholder={parent ? 'Write a reply…' : 'Write a comment…'} />
            <button type="submit" className={s.send} aria-label="Send" disabled={busy || draft.trim().length < 2}><ShareIcon /></button>
          </div>
        </form>
      </div>
    </>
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
      <>
        <SubHeader title="Post" backTo="/community" />
        <div className={s.body}>
          {query.isError && query.error.message === 'post_unavailable' ? 'This post is unavailable.'
            : notLoaded(query) ? <LoadError what="this post" reads={[query]} />
              : <ScreenSkeleton label="Loading the post" hero={false} rows={3} />}
        </div>
      </>
    );
  return <DetailView detail={query.data} write={write} initials={myInitials} />;
}

export function ModerationView({
  posts,
  write,
  base = '/community',
}: {
  posts: ReviewPost[];
  write: CommunityWrite;
  base?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function decide(post: string, hide: boolean) {
    setBusy(true);
    setError(false);
    try {
      await write('moderate_community_post', { p_post: post, p_hide: hide });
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
          posts.map((post) => (
            <article className={s.block} key={post.id}>
              <strong>
                {post.author}
                {post.anonymous ? ' · posted anonymously' : ''}
              </strong>
              <p>{post.body}</p>
              {post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} />}
              <ul>
                {post.reasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
              <div className={s.actions}>
                <Button
                  disabled={busy}
                  onClick={() => void decide(post.id, true)}
                >
                  Hide post
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void decide(post.id, false)}
                >
                  Keep post
                </Button>
              </div>
            </article>
          ))
        ) : (
          <p>No reports waiting.</p>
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
  return <ModerationView posts={query.data} write={write} />;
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
    <>
      <SubHeader title="Saved posts" subline="Only you see these" backTo={base} />
      <div className={`${s.body} ${s.feed}`}>
        {posts.length ? posts.map((post) => <FeedCard key={post.id} post={post} write={write} base={base} />)
          : <EmptyState art="saved" action={<ButtonLink variant="secondary" to={base}>Go to Community</ButtonLink>}>Nothing saved yet. Tap Save on a post to keep it here.</EmptyState>}
      </div>
    </>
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
      <>
        <SubHeader title="Saved posts" backTo="/community" />
        <div className={s.body}>
          {notLoaded(query) ? <LoadError what="your saved posts" reads={[query]} /> : <ScreenSkeleton label="Loading saved posts" hero={false} rows={3} />}
        </div>
      </>
    );
  return <SavedView posts={query.data} write={write} />;
}
