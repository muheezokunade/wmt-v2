import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, FieldHelp, ScreenSkeleton, Skeleton, SubHeader, useThemed } from '../../components/ui';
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
import { FeedCard } from './Feed';
import s from './Feed.module.css';

const VoiceRecorder = lazy(() => import('../../components/VoiceRecorder').then(({ VoiceRecorder }) => ({ default: VoiceRecorder })));

const types: { value: CommunityKind; label: string }[] = [
  { value: 'rant', label: 'Rant' },
  { value: 'dua', label: 'Du’a request' },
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
  const [kind, setKind] = useState<CommunityKind>(
    () =>
      types.find(
        (x) => x.value === search.get('kind') && (canModerate || x.value !== 'announcement'),
      )?.value ?? 'rant',
  );
  const [id] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [record, setRecord] = useState(false);
  const [voice, setVoice] = useState<{ blob: Blob; seconds: number } | null>(null);
  // Dec-54: a Rant holds up to 4 photos. The first goes with the post; the rest are added right after.
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const themed = useThemed();
  const uploaded = useRef(new Map<Blob, string>());
  const posted = useRef(false);
  const [error, setError] = useState('');
  const attached = voice !== null || photos.length > 0;
  const canBeAnonymous = kind === 'rant' || kind === 'dua';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
  return (
    <>
      <SubHeader title="New post" backTo={base} />
      <div className={s.body}>
        <form className={s.form} onSubmit={submit}>
          <FieldHelp
            label={<label htmlFor="post-kind">Post type</label>}
            help="Choose a wall for your post."
          />
          <select
            id="post-kind"
            value={kind}
            disabled={preparingPhoto || busy}
            onChange={(e) => {
              setKind(e.target.value as CommunityKind);
              setVoice(null);
              setPhotos([]);
              setRecord(false);
            }}
          >
            {types
              .filter((x) => canModerate || x.value !== 'announcement')
              .map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
          </select>
          <FieldHelp
            label={<label htmlFor="post-body">Your post</label>}
            help="Be kind and keep other people’s personal details private."
          />
          <textarea
            id="post-body"
            name="body"
            minLength={2}
            maxLength={2000}
            required={!attached}
          />
          {kind === 'rant' && (
            <>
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
                <p role="status">{photos.length === 1 ? 'Photo attached.' : `${photos.length} photos attached.`}</p>
              )}
              {!voice && !record && photos.length < 4 && (
                <>
                  <FieldHelp label={<label htmlFor="post-photo">{photos.length ? 'Add another photo' : 'Add a photo'}</label>}
                    help={`Up to 4 photos. People may recognise what’s in them.`} />
                  <input id="post-photo" className={s.file} type="file" accept="image/jpeg,image/png,image/webp" multiple
                    disabled={preparingPhoto || busy || posted.current}
                    onChange={async (event) => {
                      const input = event.currentTarget;
                      const files = Array.from(input.files ?? []);
                      if (!files.length) return;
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
                  {themed && <label htmlFor="post-photo" className={s.fileButton}>{preparingPhoto ? 'Preparing…' : 'Choose photos'}</label>}
                </>
              )}
              {!voice && !record && photos.length === 0 && (
                <Button variant="secondary" disabled={preparingPhoto || busy} onClick={() => setRecord(true)}>Record a voice rant</Button>
              )}
              {record && (
                <>
                  <p>People who know you may recognise your voice.</p>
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
            </>
          )}
          {canBeAnonymous && (
            <FieldHelp
              label={
                <label>
                  <input type="checkbox" name="anonymous" defaultChecked /> Post
                  anonymously
                </label>
              }
              help="Other members won’t see your name. Moderators can see it if they review your post."
            />
          )}
          <FieldHelp
            label={<label htmlFor="post-audience">Who can see it?</label>}
            help="Choose everyone in your Space or only your current family."
          />
          <select id="post-audience" name="audience">
            <option value="space">All of WMT</option>
            <option value="family">My family only</option>
          </select>
          {error && <p role="alert">{error}</p>}
          <Button disabled={busy || preparingPhoto || record} type="submit">
            {busy ? 'Posting…' : posted.current ? 'Attach photos' : 'Post'}
          </Button>
        </form>
      </div>
    </>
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
}: {
  detail: PostDetail;
  write: CommunityWrite;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  const [parent, setParent] = useState<CommunityReply | null>(null);
  const [id, setId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState('');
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
        <FeedCard post={detail.post} write={write} base={base} loadMedia={loadMedia} />
        <section>
          <h2>Replies</h2>
          {detail.replies.map((reply) => (
            <article
              key={reply.id}
              className={s.reply + (reply.parent_id ? ' ' + s.nested : '')}
            >
              <strong>{reply.author}</strong>
              <p>{reply.body}</p>
              <Button variant="soft" onClick={() => setParent(reply)}>
                Reply to {reply.author}
              </Button>
            </article>
          ))}
        </section>
        <form onSubmit={submit} className={s.form}>
          <FieldHelp
            label={
              <label htmlFor="reply-text">
                {parent ? 'Reply to ' + parent.author : 'Write a reply'}
              </label>
            }
            help="Keep your reply kind and relevant to the post."
          />
          <textarea
            id="reply-text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            required
            minLength={2}
            maxLength={1000}
          />
          {parent && (
            <Button variant="soft" onClick={() => setParent(null)}>
              Reply to the post instead
            </Button>
          )}
          {error && <p role="alert">Couldn’t send your reply.</p>}
          <Button type="submit" disabled={busy}>
            Send reply
          </Button>
        </form>
      </div>
    </>
  );
}

export function Post() {
  const { id } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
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
        <p className={s.body}>
          {query.isError ? 'This post is unavailable.' : <ScreenSkeleton label="Loading the post" hero={false} rows={3} />}
        </p>
      </>
    );
  return <DetailView detail={query.data} write={write} />;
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
        <p className={s.body}>
          {query.isError
            ? 'This queue is available to moderators.'
            : <ScreenSkeleton label="Loading reports" hero={false} rows={3} />}
        </p>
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
