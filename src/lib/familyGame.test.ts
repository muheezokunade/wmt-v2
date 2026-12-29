// FAMILY-GAME, "Family Qur'an night" (Reviewer #830 08:01): the rules, with no screen.
import { describe, expect, it } from 'vitest';
import {
  canRemoveTwo, CLIMB_STEPS, endWords, fallBack, familyGameEnabled, newGame, play, playersFrom, pointsBoard, questionsFor,
  readerFor, type Action, type Game,
} from './familyGame';
import { knownSurah, shownSurahs } from './knowASurah';

const surah = shownSurahs().find((e) => e.questions.length > 4)!;
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const run = (game: Game, ...actions: Action[]) => actions.reduce(play, game);
const toHands = (game: Game) => run(game, ...Array.from({ length: knownSurah(game.surah)!.explanations.length }, (): Action => ({ type: 'nextAyah' })));
const toClimb = (game: Game) => {
  let g = toHands(game);
  while (g.phase === 'hands') g = run(g, { type: 'reveal' }, { type: 'nextHand' });
  return g;
};
const answerStep = (g: Game, right: boolean) => {
  const q = g.climb[g.climbState.step]!;
  return run(g, { type: 'pick', choice: right ? q.q.answer : q.q.wrong[0]! }, { type: 'final' });
};

describe('FAMILY-GAME: who is playing', () => {
  it('is off unless both switches are on', () => expect(familyGameEnabled).toBe(false));

  it('names as typed, "Player N" when blank, and two with the same name are two players', () => {
    expect(playersFrom(['Yusuf', '', 'Yusuf'])).toEqual([{ id: 1, name: 'Yusuf' }, { id: 2, name: 'Player 2' }, { id: 3, name: 'Yusuf' }]);
  });
});

describe('FAMILY-GAME: tonight\'s questions', () => {
  it('Show your hands: up to four, all from tonight\'s surah', () => {
    const { hands } = questionsFor(surah.surah, seeded());
    expect(hands).toHaveLength(Math.min(4, surah.questions.length));
    expect(hands.every((g) => g.entry.surah === surah.surah)).toBe(true);
  });

  it('the climb: the rest of tonight\'s surah first, then other approved surahs; no question twice a night', () => {
    for (const e of shownSurahs()) {
      const { hands, climb } = questionsFor(e.surah, seeded(e.surah));
      const all = [...hands, ...climb].map((g) => `${g.entry.surah}:${g.q.question}`);
      expect(new Set(all).size).toBe(all.length);
      expect(climb).toHaveLength(CLIMB_STEPS);
      const left = Math.max(0, e.questions.length - 4);
      expect(climb.slice(0, left).every((g) => g.entry.surah === e.surah)).toBe(true);
      expect(climb.slice(left).every((g) => g.entry.surah !== e.surah)).toBe(true);
    }
  });

  it('only approved questions: every one is in the file as it is', () => {
    const { hands, climb } = questionsFor(surah.surah, seeded());
    for (const g of [...hands, ...climb]) expect(knownSurah(g.entry.surah)!.questions).toContainEqual(g.q);
  });
});

describe('FAMILY-GAME: learn it together', () => {
  it('one ayah at a time, read aloud round the names, then Show your hands', () => {
    const game = newGame(playersFrom(['A', 'B', 'C']), surah.surah, seeded());
    expect([0, 3, 4].map((i) => readerFor(game, i).name)).toEqual(['A', 'A', 'B']);
    expect(run(game, { type: 'nextAyah' }).ayah).toBe(1);
    expect(toHands(game).phase).toBe('hands');
  });
});

describe('FAMILY-GAME: show your hands', () => {
  it('question, then 3 2 1, then the answer; nobody scores unless the host taps their name; 10 each', () => {
    let g = toHands(newGame(playersFrom(['Yusuf', 'Aisha', 'Yusuf']), surah.surah, seeded()));
    expect(run(g, { type: 'toggleGot', player: 1 }).handsState.got).toEqual([]); // not before the answer shows
    g = run(g, { type: 'countdown' });
    expect(g.handsState.stage).toBe('countdown');
    g = run(g, { type: 'reveal' }, { type: 'toggleGot', player: 1 }, { type: 'toggleGot', player: 3 }, { type: 'toggleGot', player: 2 }, { type: 'toggleGot', player: 2 });
    g = run(g, { type: 'nextHand' });
    expect(g.points).toEqual({ 1: 10, 2: 0, 3: 10 });
    expect(g.handsState).toEqual({ index: 1, stage: 'question', got: [] });
    g = run(g, { type: 'reveal' }, { type: 'nextHand' });
    expect(g.points).toEqual({ 1: 10, 2: 0, 3: 10 });
  });

  it('after the last question, the climb', () => expect(toClimb(newGame(playersFrom(['A', 'B']), surah.surah, seeded())).phase).toBe('climb'));
});

describe('FAMILY-GAME: the climb', () => {
  const start = () => toClimb(newGame(playersFrom(['A', 'B']), surah.surah, seeded()));
  const climbTo = (right: number) => {
    let g = start();
    for (let i = 0; i < right; i += 1) g = run(answerStep(g, true), { type: 'nextStep' });
    return g;
  };

  it('falls back to 3, 5 or none', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(fallBack)).toEqual([0, 0, 0, 3, 3, 5, 5]);
    for (const right of [0, 2, 3, 4, 5, 6]) {
      const g = answerStep(climbTo(right), false);
      expect(g.climbState.reached).toBe(fallBack(right));
      expect(run(g, { type: 'nextStep' }).phase).toBe('end');
    }
  });

  it('all seven right reaches the top', () => {
    expect(answerStep(climbTo(6), true).climbState.reached).toBe(7);
    expect(endWords(7, 'Al-‘Asr')).toBe('The top! Maa shaa Allaah');
    expect(endWords(5, 'Al-‘Asr')).toBe('Your family reached step 5 of 7');
    // c840, 5: never "step 0".
    expect(endWords(0, 'Al-‘Asr')).toBe('You learned Al-‘Asr together');
    expect(endWords(null, 'Al-‘Asr')).toBe('You learned Al-‘Asr together');
  });

  it('nothing counts until "That\'s our final answer", and the answer can\'t change after', () => {
    let g = start();
    const q = g.climb[0]!;
    g = run(g, { type: 'pick', choice: q.q.wrong[0]! }, { type: 'pick', choice: q.q.answer });
    expect(g.climbState.reached).toBeNull();
    g = run(g, { type: 'final' }, { type: 'pick', choice: q.q.wrong[0]! });
    expect(g.climbState.picked).toBe(q.q.answer);
    expect(run(g, { type: 'nextStep' }).climbState.step).toBe(1);
  });

  it('three helps, once each in the whole climb; Remove two takes two wrong ones', () => {
    let g = start();
    const q = g.climb[0]!;
    if (canRemoveTwo(q)) {
      g = run(g, { type: 'help', help: 'remove', random: seeded(3) });
      expect(g.climbState.removed).toHaveLength(2);
      expect(g.climbState.removed).not.toContain(q.q.answer);
      expect(run(g, { type: 'pick', choice: g.climbState.removed[0]! }).climbState.picked).toBeNull();
    }
    g = run(g, { type: 'help', help: 'ayah' }, { type: 'help', help: 'call' });
    expect(g.climbState.ayahShown && g.climbState.calling).toBe(true);
    g = run(answerStep(g, true), { type: 'nextStep' });
    const again = run(g, { type: 'help', help: 'ayah' }, { type: 'help', help: 'call' });
    expect(again.climbState.ayahShown || again.climbState.calling).toBe(false);
  });

  it('Remove two is hidden under four choices', () => {
    const g = start();
    const three = { ...g.climb[0]!, choices: g.climb[0]!.choices.slice(0, 3) };
    expect(canRemoveTwo(three)).toBe(false);
    expect(run({ ...g, climb: [three, ...g.climb.slice(1)] }, { type: 'help', help: 'remove' }).climbState.used).toEqual([]);
  });
});

describe('FAMILY-GAME: the end', () => {
  it('points by name, highest first; a tie keeps the order they were named in; the same name twice is two rows', () => {
    const players = playersFrom(['Yusuf', 'Aisha', 'Yusuf', 'Bilal']);
    expect(pointsBoard({ players, points: { 1: 10, 2: 30, 3: 10, 4: 0 } }).map((r) => `${r.name} ${r.points}`))
      .toEqual(['Aisha 30', 'Yusuf 10', 'Yusuf 10', 'Bilal 0']);
  });
});

describe('FAMILY-GAME with QUESTION-REPORT: withdrawn mid-night', () => {
  it('leaves the questions still to come; the one on screen and those played stay; the climb is topped up to seven', async () => {
    const { withoutWithdrawn } = await import('./familyGame');
    let g = toHands(newGame(playersFrom(['A', 'B']), surah.surah, seeded()));
    const onScreen = g.hands[0]!.q.question, later = g.hands[1]!.q.question, climbing = g.climb[2]!.q.question;
    g = withoutWithdrawn(g, new Set([onScreen, later, climbing]), seeded(5));
    expect(g.hands[0]!.q.question).toBe(onScreen);
    expect(g.hands.map((x) => x.q.question)).not.toContain(later);
    expect(g.climb.map((x) => x.q.question)).not.toContain(climbing);
    expect(g.climb).toHaveLength(CLIMB_STEPS);
    const all = [...g.hands, ...g.climb].map((x) => `${x.entry.surah}:${x.q.question}`);
    expect(new Set(all).size).toBe(all.length);
  });

  it('nothing withdrawn, or the night over: unchanged', async () => {
    const { withoutWithdrawn } = await import('./familyGame');
    const g = newGame(playersFrom(['A', 'B']), surah.surah, seeded());
    expect(withoutWithdrawn(g, new Set())).toBe(g);
    const over = { ...g, phase: 'end' as const };
    expect(withoutWithdrawn(over, new Set([g.climb[0]!.q.question]))).toBe(over);
  });
});
