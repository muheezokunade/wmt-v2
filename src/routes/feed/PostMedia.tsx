import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { communityMedia } from '../../lib/files';
import type { CommunityAttachment } from '../../lib/community';
import s from './Feed.module.css';

export function PostMedia({ post, kind, load = communityMedia }: {
  post: string;
  kind: CommunityAttachment;
  load?: (post: string) => Promise<Blob>;
}) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const photo = kind === 'post_image';

  useEffect(() => {
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  async function open() {
    setStatus('loading');
    try {
      setBlob(await load(post));
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  if (url) {
    return photo
      ? <img className={s.media} src={url} alt="Photo attached to this Rant" />
      : <audio className={s.media} controls src={url} aria-label="Voice rant" />;
  }
  return (
    <>
      <Button variant="secondary" disabled={status === 'loading'} onClick={() => void open()}>
        {status === 'loading' ? 'Loading…' : photo ? 'Show photo' : 'Load voice rant'}
      </Button>
      {status === 'error' && <p role="status">This attachment couldn’t be opened.</p>}
    </>
  );
}
