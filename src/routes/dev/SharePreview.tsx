import { useEffect, useState } from 'react';
import { beltCard, drawShareCard, monthCard, perfectDayCard, streakCard, wrappedCard } from '../../lib/shareCard';

/** /dev/share: the G-11 share cards as the images members share (1080 by 1920). */
export function Component() {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    let made: string[] = [];
    void Promise.all([perfectDayCard('2027-03-10', 8), streakCard(30), beltCard('Green', 'Blue', 9000), monthCard('March', 22, 28, 4, 3, 4), wrappedCard(2027, 280, 330, 41, 64)].map(drawShareCard)).then((blobs) => {
      made = blobs.map((b) => URL.createObjectURL(b));
      setUrls(made);
    });
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  return (
    <main style={{ padding: 16, display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
      <h1 style={{ gridColumn: '1 / -1', margin: 0, fontSize: 24 }}>Share cards</h1>
      {urls.map((u, i) => (
        <img key={u} src={u} alt={['Perfect day card', 'Streak card', 'Belt card'][i]} style={{ width: '100%', border: '1px solid var(--line)' }} />
      ))}
    </main>
  );
}
