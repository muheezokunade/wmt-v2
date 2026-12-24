import s from './Feed.module.css';

const WALLS = [
  { id: 'all', label: 'All' },
  { id: 'rant', label: 'Rants' },
  { id: 'dua', label: "Du'a" },
  { id: 'wins', label: 'Wins' },
  { id: 'deeds', label: 'Deeds' },
];

/** Which kind of post the feed shows. */
export function WallFilter({ wall, onWall }: { wall: string; onWall: (wall: string) => void }) {
  return (
    <div className={s.wallsBox}><div className={s.walls} role="group" aria-label="Kind of post">
      {WALLS.map((w) => (
        <button key={w.id} type="button" className={s.wall} aria-pressed={w.id === wall} onClick={() => onWall(w.id)}>{w.label}</button>
      ))}
    </div></div>
  );
}
