import { useEffect, useState } from 'react';
import { Button, VoiceNotePlayer } from '../../components/ui';
import { communityMedia } from '../../lib/files';
import type { CommunityAttachment } from '../../lib/community';
import s from './Feed.module.css';

/** A Rant's voice note, or its photos (Dec-54: up to 4), loaded only when the reader asks. */
export function PostMedia({ post, kind, count = 1, load = communityMedia }: {
  post: string;
  kind: CommunityAttachment;
  count?: number;
  load?: (post: string, n: number) => Promise<Blob>;
}) {
  const [blobs, setBlobs] = useState<Blob[]>([]);
  const [urls, setUrls] = useState<string[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const photo = kind === 'post_image';
  const total = photo ? Math.min(4, Math.max(1, count)) : 1;

  useEffect(() => {
    if (!blobs.length) return;
    const objectUrls = blobs.map((blob) => URL.createObjectURL(blob));
    setUrls(objectUrls);
    return () => objectUrls.forEach((url) => URL.revokeObjectURL(url));
  }, [blobs]);

  async function open() {
    setStatus('loading');
    try {
      setBlobs(await Promise.all(Array.from({ length: total }, (_, n) => load(post, n))));
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  if (urls.length) {
    if (!photo) return <div className={s.media}><VoiceNotePlayer src={urls[0] ?? ''} label="voice rant" /></div>;
    if (urls.length === 1) return <img className={s.media} src={urls[0]} alt="Photo attached to this Rant" />;
    return (
      <div className={s.gallery} data-count={urls.length}>
        {urls.map((url, n) => (
          <img key={url} className={s.galleryPhoto} src={url}
            alt={`Photo ${n + 1} of ${urls.length} attached to this Rant`} />
        ))}
      </div>
    );
  }
  return (
    <>
      <Button variant="secondary" disabled={status === 'loading'} onClick={() => void open()}>
        {status === 'loading' ? 'Opening…' : !photo ? 'Load voice rant' : total === 1 ? 'Show photo' : `Show ${total} photos`}
      </Button>
      {status === 'error' && <p role="status">This attachment couldn’t be opened.</p>}
    </>
  );
}
