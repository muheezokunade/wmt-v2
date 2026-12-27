import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TabHeader } from '../../components/ui';
import type { CommunityWrite } from '../../lib/community';
import { useNavigate } from 'react-router-dom';
import { FeedView, type PhotoPost } from '../feed/Feed';
import { ModerationView } from '../feed/Pages';

/** Drawn here, never a real photo: a made-up sky in any shape, with the photo's own number on it. */
export async function drawPhoto(post: string, n: number, size?: { w: number; h: number }): Promise<Blob> {
  const [width, height] = size ? [size.w, size.h] : [[800, 1000], [1200, 700], [600, 1300], [900, 900]][n % 4] as [number, number];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  const hue = ([...post].reduce((sum, c) => sum + c.charCodeAt(0), 0) * 47 + n * 70) % 360;
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, `hsl(${hue} 55% 28%)`);
  sky.addColorStop(0.7, `hsl(${(hue + 60) % 360} 60% 62%)`);
  sky.addColorStop(1, `hsl(${(hue + 90) % 360} 80% 78%)`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = `hsl(${hue} 40% 16%)`;
  for (let x = 0; x < 5; x++) ctx.fillRect(width * (0.1 + x * 0.18), height * (0.82 - (x % 3) * 0.05), width * 0.13, height);
  ctx.fillRect(0, height * 0.92, width, height);
  ctx.fillStyle = 'white';
  ctx.font = `${width * 0.2}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(String(n + 1), width / 2, height / 2);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('No photo')), 'image/png'));
}

const post = (id: string, extra: Partial<PhotoPost>): PhotoPost => ({
  id, kind: 'rant', author: 'Aisha', anonymous: false, family: false, body: '', attachment: 'post_image', images: 1,
  created_at: new Date(Date.now() - 3_700_000).toISOString(), me: false, followed: false,
  reaction_count: 14, reacted: false, reply_count: 5, ...extra,
});
const samples = (): PhotoPost[] => [
  // The family name and newest reply are sample data: the real feed doesn't send them yet.
  post('two', {
    images: 2, family_name: 'Falah family', newest_reply: { author: 'Muheez', body: 'May Allaah accept the effort. The view though, I would have stopped the car as well.' },
    body: 'Sat in traffic for 3 hours and missed Maghrib in the masjid. This was the view when I finally got out of the car and prayed by the side of the road. Tomorrow I leave an hour earlier. I have done this drive for two years and I still plan it as if the road will be empty. If you have a trick for praying on time on a long commute, please share it, I need it more than I thought. My plan for next week: leave before Asr, pray at the first masjid on the way, and keep my phone in the back seat so I stop checking the traffic map every two minutes. I will report back on Friday, in sha Allah, whether any of it worked.',
  }),
  post('one', { author: 'Yusuf', body: 'Gym was shut. Walked instead.', reaction_count: 9, reacted: true, reply_count: 1, created_at: '2026-12-03T12:00:00Z' }),
  post('text', { author: 'Maryam', attachment: null, images: 0, body: 'Work ate my whole day. Missed my walk again. Starting fresh tomorrow.', created_at: '2026-12-03T12:00:00Z' }),
  post('four', {
    author: null, anonymous: true, images: 4, reply_count: 0, reaction_count: 0, created_at: '2026-12-02T12:00:00Z',
    body: 'Four days of trying to fix this desk, one photo for each day, and it still leans to the left whenever I put a mug on it.',
  }),
];

/** /dev/community/photos: ?state=loading, ?state=error (opens on "Try again") or ?state=moderation. */
export function PhotoRantsPreview() {
  const navigate = useNavigate();
  const state = useSearchParams()[0].get('state');
  const [posts, setPosts] = useState(samples);
  const [tried, setTried] = useState<string[]>([]);
  const write: CommunityWrite = async (action, args) => {
    if (action === 'react_community_post')
      setPosts((all) => all.map((p) => p.id === args.p_post
        ? { ...p, reacted: !!args.p_on, reaction_count: p.reaction_count + (args.p_on ? 1 : -1) } : p));
  };
  const loadMedia = async (id: string, n: number) => {
    if (state === 'loading') return new Promise<Blob>(() => {});
    if (state === 'error' && !tried.includes(id + n)) {
      setTried((all) => [...all, id + n]);
      throw new Error('Sample failure');
    }
    return drawPhoto(id, n);
  };
  if (state === 'moderation') {
    return <ModerationView base="/dev/community" write={write}
      posts={[{ id: 'reported', body: 'A reported post', author: 'Sample member', anonymous: false, reasons: ['Possible personal details'], attachment: 'post_image', images: 2 }]} />;
  }
  return (
    <>
      <TabHeader title="Community" unread={0} />
      <FeedView kind="rant" feed={{ posts, more: false, can_moderate: false, prompt: '' }} write={write} page={1} onPage={() => {}}
        base="/dev/community" loadMedia={loadMedia}
        me={{ firstName: 'Aisha', initials: 'A' }} onCompose={(kind) => navigate('/dev/community/new' + (kind ? '?kind=' + kind : ''))} />
    </>
  );
}
