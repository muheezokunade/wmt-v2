import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonLink, FieldHelp, PostCard } from '../../components/ui';
import { initials } from '../../lib/families';
import {
  type CommunityFeed,
  type CommunityPost,
  type CommunityWrite,
} from '../../lib/community';
import { PostMedia } from './PostMedia';
import s from './Feed.module.css';

export function FeedCard({
  post,
  write,
  base = '/community',
  loadMedia,
}: {
  post: CommunityPost;
  write: CommunityWrite;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  const navigate = useNavigate();
  const [options, setOptions] = useState(false);
  const [report, setReport] = useState(false);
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
          : 'Couldn’t save that. Try again.',
      );
    } finally {
      setWorking(false);
    }
  }
  async function sendReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('reason');
    await submit(
      'report_community_post',
      { p_reason: reason },
      'Report sent to moderators.',
    );
    setReport(false);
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
  const meta =
    (post.repost ? 'Reposted · ' : '') + (post.family ? 'Family only · ' : '') +
    new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(
      new Date(post.created_at),
    );
  return (
    <div className={s.block}>
      {post.kind === 'announcement' ? (
        <article className={s.prompt}>
          <strong>Announcement · {post.author}</strong>
          <p>{post.body}</p>
          <ButtonLink variant="soft" to={to}>
            Open announcement
          </ButtonLink>
          <Button variant="soft" onClick={() => setOptions(!options)}>
            More options
          </Button>
        </article>
      ) : (
        <PostCard
          kind={post.kind}
          author={
            post.author
              ? { name: post.author, initials: initials(post.author) }
              : null
          }
          text={post.body}
          attachment={post.attachment && <PostMedia post={post.id} kind={post.attachment} count={post.images} load={loadMedia} />}
          meta={meta}
          reacted={post.reacted}
          othersCount={Math.max(0, post.reaction_count - Number(post.reacted))}
          replyCount={post.reply_count}
          onReact={() => {
            if (!working && !(post.kind === 'deeds' && post.reacted))
              void submit('react_community_post', { p_on: !post.reacted });
          }}
          onReply={() => navigate(to)}
          onViewReplies={() => navigate(to)}
          onShare={() => void share()}
          onMore={() => setOptions(!options)}
        />
      )}
      {options && (
        <div className={s.actions}>
          <Button
            variant="secondary"
            disabled={working}
            onClick={() => setReport(!report)}
          >
            Report post
          </Button>
          {post.kind === 'rant' && !post.repost && !post.me && (
            <Button variant="secondary" disabled={working} onClick={() => void submit('repost_community_post', {}, 'Reposted to Rant.')}>Repost</Button>
          )}
          {post.author && !post.me && (
            <>
              <Button
                variant="secondary"
                disabled={working}
                onClick={() =>
                  void submit('set_community_preference', {
                    p_preference: 'follow',
                    p_on: !post.followed,
                  })
                }
              >
                {post.followed ? 'Unfollow' : 'Follow'} {post.author}
              </Button>
              <Button
                variant="secondary"
                disabled={working}
                onClick={() =>
                  void submit(
                    'set_community_preference',
                    { p_preference: 'mute', p_on: true },
                    'Author muted.',
                  )
                }
              >
                Mute {post.author}
              </Button>
            </>
          )}
        </div>
      )}
      {report && (
        <form className={s.form} onSubmit={sendReport}>
          <FieldHelp
            label={
              <label htmlFor={'reason-' + post.id}>Reason for reporting</label>
            }
            help="Explain what the moderators should look at. Other members won’t see your report."
          />
          <textarea
            id={'reason-' + post.id}
            name="reason"
            minLength={2}
            maxLength={500}
            required
          />
          <Button type="submit" disabled={working}>
            Send report
          </Button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

const TAB_PROMPTS: Record<string, string | undefined> = {
  rant: 'What’s weighing on you today?',
  dua: 'What should your family and WMT make du’a for?',
  wins: 'What’s one win you want to remember?',
  deeds: 'What small kindness did you do today?',
};

export function FeedView({
  feed,
  write,
  page,
  onPage,
  base = '/community',
  loadMedia,
  kind,
}: {
  /** The wall on show; its own prompt replaces the general one. */
  kind?: string;
  feed: CommunityFeed;
  write: CommunityWrite;
  page: number;
  onPage: (page: number) => void;
  base?: string;
  loadMedia?: (post: string, n: number) => Promise<Blob>;
}) {
  return (
    <div className={s.body}>
      {/* UI audit finding 18: each wall asks its own question; moderation lives with the admin rows on You. */}
      {(kind ? TAB_PROMPTS[kind] : feed.prompt) && <p className={s.prompt}>{kind ? TAB_PROMPTS[kind] : feed.prompt}</p>}
      {feed.posts.length ? (
        feed.posts.map((post) => (
          <FeedCard key={post.id} post={post} write={write} base={base} loadMedia={loadMedia} />
        ))
      ) : (
        <p>Nothing has been posted here yet.</p>
      )}
      {(page > 1 || feed.more) && (
        <div className={s.actions}>
          <Button
            variant="secondary"
            disabled={page === 1}
            onClick={() => onPage(page - 1)}
          >
            Previous posts
          </Button>
          <Button
            variant="secondary"
            disabled={!feed.more}
            onClick={() => onPage(page + 1)}
          >
            Next posts
          </Button>
        </div>
      )}
    </div>
  );
}
