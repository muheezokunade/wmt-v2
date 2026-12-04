import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { communityMedia } from '../../lib/files';
import type { CommunityAttachment } from '../../lib/community';
import s from './Feed.module.css';

export function PostMedia({ post, kind }: { post: string; kind: CommunityAttachment }) {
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
      setBlob(await communityMedia(post));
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

/** Re-encode even small photos so the posted image does not include camera/location metadata. */
export async function encodePostPhoto(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('unsupported_photo');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('photo_unavailable');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!photo) throw new Error('photo_unavailable');
    return photo;
  } finally {
    bitmap.close();
  }
}
