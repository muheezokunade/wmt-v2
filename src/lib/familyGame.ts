/**
 * FAMILY-GAME, "Family Qur'an night" (Reviewer #830 23:05 and 08:01; the shape Muheez said yes to). One phone, two to
 * eight people, about 15 minutes: learn tonight's surah together, show your hands, then climb as one family.
 *
 * Kept in memory only, so a locked phone or a call comes back to where they were; nothing is stored or sent, and none of
 * it counts as the member's own answers. Questions are Know a surah's approved ones only, and none comes twice a night.
 * The points live on the end screen and nowhere else: no winner, no loser, no coins, belts or leaderboard.
 */
import { knowSurahEnabled } from './knowSurahSwitch';
import { choicesFor, knownSurah, shownSurahs, type KnownSurah, type SurahQuestion } from './knowASurah';

/** Its own build switch, off, and only where Know a surah's is on too. */
export const familyGameEnabled = knowSurahEnabled && import.meta.env.VITE_FAMILY_GAME === 'true';

export const MIN_PLAYERS = 2, MAX_PLAYERS = 8;
export const HANDS_QUESTIONS = 4, HAND_POINTS = 10;
export const CLIMB_STEPS = 7, SAFE_STEPS = [3, 5] as const;
export const COUNTDOWN = 3, CALL_SECONDS = 60;

/** Each player has an id of their own, so two with the same name both count. */
export type Player = { id: number; name: string };
export type GameQuestion = { entry: KnownSurah; q: SurahQuestion; choices: string[] };
export type Help = 'remove' | 'ayah' | 'call';

export type HandsState = { index: number; stage: 'question' | 'countdown' | 'answer'; got: number[] };
export type ClimbState = {
  /** 0-based: the step being answered. */
  step: number;
  picked: string | null;
  /** Set by "That's our final answer". */
  locked: boolean;
  used: Help[];
  /** Choices taken away by "Remove two" on this step. */
  removed: string[];
  ayahShown: boolean;
  calling: boolean;
  /** Set once the climb is over: the step reached. */
  reached: number | null;
};
export type Phase = 'learn' | 'hands' | 'climb' | 'end';
export type Game = {
  players: Player[];
  surah: number;
  phase: Phase;
  /** Learn it together: the ayah being read, 0-based. */
  ayah: number;
  hands: GameQuestion[];
  handsState: HandsState;
  climb: GameQuestion[];
  climbState: ClimbState;
  /** Points by player id, from Show your hands only. */
  points: Record<number, number>;
  /** Questions of Show your hands answered (Next pressed). No points are shown at the end without one (Reviewer c846, 2). */
  handsDone: number;
};

const key = (surah: number, q: SurahQuestion) => `${surah}:${q.question}`;

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Typed names, trimmed; a blank one is "Player N". Two the same are both kept, each with its own id. */
export const playersFrom = (typed: ReadonlyArray<string>): Player[] =>
  typed.map((name, i) => ({ id: i + 1, name: name.trim().slice(0, 24) || `Player ${i + 1}` }));

/**
 * Tonight's questions: up to four from tonight's surah for Show your hands, then the climb's seven from the rest of
 * tonight's surah and then the other approved surahs, mixed. A question is used once a night.
 */
export function questionsFor(surah: number, random: () => number = Math.random): { hands: GameQuestion[]; climb: GameQuestion[] } {
  const tonight = shownSurahs().find((e) => e.surah === surah);
  if (!tonight) return { hands: [], climb: [] };
  const as = (entry: KnownSurah) => (q: SurahQuestion): GameQuestion => ({ entry, q, choices: choicesFor(q, random) });
  const own = shuffled(tonight.questions, random).map(as(tonight));
  const hands = own.slice(0, HANDS_QUESTIONS);
  const others = shuffled(shownSurahs().filter((e) => e.surah !== surah).flatMap((e) => e.questions.map(as(e))), random);
  const seen = new Set(hands.map((g) => key(g.entry.surah, g.q)));
  const climb: GameQuestion[] = [];
  for (const g of [...own.slice(HANDS_QUESTIONS), ...others]) {
    if (climb.length === CLIMB_STEPS) break;
    const k = key(g.entry.surah, g.q);
    if (!seen.has(k)) { seen.add(k); climb.push(g); }
  }
  return { hands, climb };
}

const freshClimb = (): ClimbState => ({ step: 0, picked: null, locked: false, used: [], removed: [], ayahShown: false, calling: false, reached: null });

export function newGame(players: Player[], surah: number, random: () => number = Math.random): Game {
  const { hands, climb } = questionsFor(surah, random);
  return {
    players, surah, phase: 'learn', ayah: 0, hands, climb,
    handsState: { index: 0, stage: 'question', got: [] }, climbState: freshClimb(),
    points: Object.fromEntries(players.map((p) => [p.id, 0])), handsDone: 0,
  };
}

/**
 * QUESTION-REPORT: a question an admin withdraws while a night is under way leaves the questions still to come. The one on
 * screen, and those already played, stay as they were. The climb is topped up to seven from approved questions not yet used
 * tonight; Show your hands just has one fewer.
 */
export function withoutWithdrawn(game: Game, gone: ReadonlySet<string>, random: () => number = Math.random): Game {
  if (!gone.size || game.phase === 'end') return game;
  const handsFrom = game.phase === 'learn' ? 0 : game.phase === 'hands' ? game.handsState.index + 1 : game.hands.length;
  const climbFrom = game.phase === 'climb' ? game.climbState.step + 1 : 0;
  const keep = (list: GameQuestion[], from: number) => [...list.slice(0, from), ...list.slice(from).filter((g) => !gone.has(g.q.question))];
  const hands = keep(game.hands, handsFrom);
  let climb = keep(game.climb, climbFrom);
  if (hands.length === game.hands.length && climb.length === game.climb.length) return game;
  const used = new Set([...hands, ...climb, ...game.hands, ...game.climb].map((g) => key(g.entry.surah, g.q)));
  const spare = shuffled(shownSurahs().flatMap((e) => e.questions.map((q) => ({ entry: e, q }))), random)
    .filter((x) => !gone.has(x.q.question) && !used.has(key(x.entry.surah, x.q)));
  climb = [...climb, ...spare.slice(0, Math.max(0, CLIMB_STEPS - climb.length)).map((x) => ({ ...x, choices: choicesFor(x.q, random) }))];
  // On the last question of Show your hands with nothing left after it, Next goes on to the climb as usual.
  return { ...game, hands, climb };
}

/** "Yusuf, read this one aloud": round the names, one ayah each. */
export const readerFor = (game: Pick<Game, 'players'>, ayah: number) => game.players[ayah % game.players.length]!;

/** The step reached when a wrong answer ends the climb having answered `right` steps: the last safe step, or none. */
export const fallBack = (right: number) => [...SAFE_STEPS].reverse().find((s) => right >= s) ?? 0;

/** "Remove two" only where a question has four choices or more. */
export const canRemoveTwo = (g: GameQuestion) => g.choices.length >= 4;

/** Two wrong choices to take away, never the right one. */
export const twoToRemove = (g: GameQuestion, random: () => number = Math.random) =>
  shuffled(g.choices.filter((c) => c !== g.q.answer), random).slice(0, 2);

export type Action =
  | { type: 'nextAyah' } | { type: 'prevAyah' } | { type: 'startHands' }
  | { type: 'countdown' } | { type: 'reveal' } | { type: 'toggleGot'; player: number } | { type: 'nextHand' }
  | { type: 'pick'; choice: string } | { type: 'final' } | { type: 'nextStep' }
  | { type: 'help'; help: Help; random?: () => number } | { type: 'endCall' };

/** Everything the host presses. Pure: the screen keeps the result in memory, and nothing else. */
export function play(game: Game, action: Action): Game {
  const c = game.climbState, g = game.climb[c.step];
  switch (action.type) {
    case 'nextAyah': {
      if (game.phase !== 'learn') return game;
      const ayaat = knownSurah(game.surah)?.explanations.length ?? 0;
      if (game.ayah + 1 < ayaat) return { ...game, ayah: game.ayah + 1 };
      return { ...game, phase: game.hands.length ? 'hands' : game.climb.length ? 'climb' : 'end' };
    }
    case 'prevAyah':
      return game.phase === 'learn' && game.ayah > 0 ? { ...game, ayah: game.ayah - 1 } : game;
    case 'startHands':
      return game.phase === 'learn' ? { ...game, phase: game.hands.length ? 'hands' : game.climb.length ? 'climb' : 'end' } : game;
    case 'countdown':
      return game.phase === 'hands' && game.handsState.stage === 'question' ? { ...game, handsState: { ...game.handsState, stage: 'countdown' } } : game;
    case 'reveal':
      return game.phase === 'hands' && game.handsState.stage !== 'answer' ? { ...game, handsState: { ...game.handsState, stage: 'answer' } } : game;
    case 'toggleGot': {
      if (game.phase !== 'hands' || game.handsState.stage !== 'answer' || !game.players.some((p) => p.id === action.player)) return game;
      const was = game.handsState.got;
      const got = was.includes(action.player) ? was.filter((id) => id !== action.player) : [...was, action.player];
      return { ...game, handsState: { ...game.handsState, got } };
    }
    case 'nextHand': {
      if (game.phase !== 'hands' || game.handsState.stage !== 'answer') return game;
      // Points are only given here, for the names the host tapped.
      const points = { ...game.points };
      for (const id of game.handsState.got) points[id] = (points[id] ?? 0) + HAND_POINTS;
      const index = game.handsState.index + 1;
      const handsDone = game.handsDone + 1;
      if (index < game.hands.length) return { ...game, points, handsDone, handsState: { index, stage: 'question', got: [] } };
      return { ...game, points, handsDone, phase: game.climb.length ? 'climb' : 'end', handsState: { ...game.handsState, got: [] } };
    }
    case 'pick':
      if (game.phase !== 'climb' || c.locked || c.reached !== null || c.removed.includes(action.choice) || !g?.choices.includes(action.choice)) return game;
      return { ...game, climbState: { ...c, picked: action.choice } };
    case 'final': {
      // "That's our final answer": a right one waits for Next; a wrong one ends the climb at the last safe step.
      if (game.phase !== 'climb' || !g || c.picked === null || c.locked) return game;
      const right = c.picked === g.q.answer;
      const reached = !right ? fallBack(c.step) : c.step + 1 === game.climb.length ? c.step + 1 : null;
      return { ...game, climbState: { ...c, locked: true, calling: false, reached } };
    }
    case 'nextStep':
      if (game.phase !== 'climb' || !c.locked) return game;
      if (c.reached !== null) return { ...game, phase: 'end' };
      return { ...game, climbState: { ...freshClimb(), step: c.step + 1, used: c.used } };
    case 'help': {
      if (game.phase !== 'climb' || !g || c.locked || c.used.includes(action.help)) return game;
      if (action.help === 'remove') {
        if (!canRemoveTwo(g)) return game;
        const removed = twoToRemove(g, action.random);
        return { ...game, climbState: { ...c, used: [...c.used, 'remove'], removed, picked: c.picked && removed.includes(c.picked) ? null : c.picked } };
      }
      if (action.help === 'ayah') return { ...game, climbState: { ...c, used: [...c.used, 'ayah'], ayahShown: true } };
      return { ...game, climbState: { ...c, used: [...c.used, 'call'], calling: true } };
    }
    case 'endCall':
      return game.phase === 'climb' ? { ...game, climbState: { ...c, calling: false } } : game;
  }
}

/** Tonight's points by name, highest first; a tie keeps the order they were named in. */
export const pointsBoard = (game: Pick<Game, 'players' | 'points'>) =>
  game.players.map((p, i) => ({ player: p, points: game.points[p.id] ?? 0, i }))
    .sort((a, b) => b.points - a.points || a.i - b.i).map(({ player, points }) => ({ ...player, points }));

/**
 * "Your family reached step 5 of 7", or the top. A family that slipped before step 3, or ended early, isn't told "step 0":
 * "You learned Al-‘Asr together" (Reviewer c840, 5).
 */
export const endWords = (reached: number | null, surahName: string, steps = CLIMB_STEPS) =>
  !reached ? `You learned ${surahName} together` : reached >= steps ? 'The top! Maa shaa Allaah' : `Your family reached step ${reached} of ${steps}`;
