import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, FieldHelp, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  communityRpc,
  useCommunityWrite,
  type CommunityKind,
  type CommunityReply,
  type CommunityWrite,
  type PostDetail,
  type ReviewPost,
} from '../../lib/community';
import { FeedCard } from './Feed';
import s from './Feed.module.css';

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
  base = '/community',
}: {
  space: string;
  canModerate: boolean;
  save: CommunityWrite;
  base?: string;
}) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [kind, setKind] = useState<CommunityKind>(
    () =>
      types.find(
        (x) => x.value === search.get('kind') && x.value !== 'announcement',
      )?.value ?? 'rant',
  );
  const [id] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canBeAnonymous = kind === 'rant' || kind === 'dua';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      await save('create_community_post', {
        p_space: space,
        p_id: id,
        p_kind: kind,
        p_body: data.get('body'),
        p_anonymous: canBeAnonymous && data.has('anonymous'),
        p_family: data.get('audience') === 'family',
      });
      navigate(base + '/post/' + id, { replace: true });
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'family_unavailable'
          ? 'Join a family before posting to it.'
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
            onChange={(e) => setKind(e.target.value as CommunityKind)}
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
            required
          />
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
          <Button disabled={busy} type="submit">
            {busy ? 'Posting…' : 'Post'}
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
}: {
  detail: PostDetail;
  write: CommunityWrite;
  base?: string;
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
        <FeedCard post={detail.post} write={write} base={base} />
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
          {query.isError ? 'This post is unavailable.' : 'Loading post…'}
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
            : 'Loading reports…'}
        </p>
      </>
    );
  return <ModerationView posts={query.data} write={write} />;
}
