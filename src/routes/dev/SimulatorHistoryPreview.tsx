import { SubHeader } from '../../components/ui';
import type { Snapshot } from '../../lib/simulator/change';
import type { Projection } from '../../lib/simulator/projection';
import { HeadingChanges } from '../goals/HeadingChanges';
import { ShareFuture } from '../goals/ShareFuture';
import s from '../goals/Goals.module.css';

/**
 * GOAL-SIM 3, /dev/simulator-history: the month review's "Where you're heading" and the share card, with made-up goals.
 * ?none: no snapshot yet. Nothing is read, kept or sent.
 */
const PERSON = { name: 'Amina', meta: 'We Move Tomorrow', initials: 'A' };
type Made = { id: string; title: string; pillar: 'faith' | 'health' | 'learning' | 'work'; unit: string; then: [number, number, number, number]; now: [number, number, number, number]; activity?: Projection['activity'] };
// [logged, still to come, how often it's kept, how much a week]
const MADE: Made[] = [
  { id: 'g1', title: 'Read more', pillar: 'learning', unit: 'pages', then: [10, 1490, 0.8, 35], now: [180, 2150, 0.85, 56] },
  { id: 'g2', title: 'Learn to code', pillar: 'work', unit: 'minutes', then: [30, 8600, 0.8, 210], now: [450, 5050, 0.5, 210] },
  { id: 'g3', title: 'Walk after Asr', pillar: 'health', unit: 'walks', then: [1, 249, 0.8, 6], now: [17, 212, 0.8, 6] },
  { id: 'g4', title: 'Read Qur’an', pillar: 'faith', unit: 'pages', then: [4, 580, 0.8, 14], now: [58, 670, 1, 14], activity: 'quran-reading' },
  { id: 'g5', title: 'Save for a laptop', pillar: 'work', unit: '₦', then: [0, 0, 0.8, 0], now: [10_000, 220_000, 0.8, 5_000] },
];
const until = '2027-12-31';
const from = '2027-01-01';
const LINES: Projection[] = MADE.map((m) => ({
  v: 1, key: `goal:${m.id}`, goal: { id: m.id, title: m.title, pillar: m.pillar }, activity: m.activity ?? 'general', unit: m.unit, asOf: '2027-01-31', date: until,
  recorded: { amount: m.now[0], from }, projected: m.now[1], ifAll: m.now[1] / m.now[2], basis: 'own', rate: m.now[2], perWeek: m.now[3], capped: false,
  counts: [{ series: m.id, title: m.title, amount: m.now[3] / 7, schedule: { kind: 'daily' } }],
}));
const SNAPSHOTS: Snapshot[] = MADE.filter((m) => m.then[1] > 0).map((m) => ({
  goal: m.id, day: '2027-01-02', until, recorded: m.then[0], from, projected: m.then[1], activity: m.activity ?? 'general', unit: m.unit, basis: 'own', rate: m.then[2], perWeek: m.then[3],
  each: m.then[3] / 7, series: [m.id], engine: 1,
}));

export function Component() {
  const none = new URLSearchParams(window.location.search).has('none');
  return (
    <>
      <SubHeader title="Month review" subline="January 2027" backTo="/dev/goals" />
      <div className={s.body}>
        <HeadingChanges lines={LINES} snapshots={none ? [] : SNAPSHOTS} />
        <ShareFuture lines={LINES} today="2027-01-31" worshipHidden={false} sample={PERSON} />
      </div>
    </>
  );
}
