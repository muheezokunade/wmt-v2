// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { check } from './check';

const ask = (say: string, choices: string[] = []) => ({ kind: 'ask', about: null, say, choices, plan: null });
const action = (over: Record<string, unknown> = {}) => ({ title: 'Read 2 pages', reason: 'You said the bus is quiet.', schedule: 'daily', days: null, anchor: 'morning', at_time: null, ...over });
const plan = (actions: unknown[] = [action()], over: Record<string, unknown> = {}, say = 'Here is a small plan.') =>
  ({ kind: 'plan', about: null, say, choices: [], plan: { goal: 'Read every day', pillar: 'learning', actions, ...over } });
const why = (raw: unknown, heard = 'I want to read more. I work 8 to 6.') => { const c = check(raw, heard); return c.ok ? 'ok' : c.why; };

describe('COACH: every reply is checked before a member sees it', () => {
  it('lets good replies through', () => {
    expect(why(ask('Is there a quiet moment on the way?', ['On the bus', 'At lunch']))).toBe('ok');
    expect(why(plan())).toBe('ok');
    expect(why({ kind: 'refer', about: 'health' })).toBe('ok');
    expect(why({ kind: 'distress' })).toBe('ok');
  });

  it.each([
    ['Arabic script', 'Remember your كتاب when you start?', 'script'],
    ['a link', 'Have you seen example.com for this?', 'link'],
    ['a verse', 'As it says in Surah Baqarah 286, small steps. When are you free?', 'scripture'],
    ['a saying', 'The Prophet said small deeds are best. When are you free?', 'scripture'],
    ['speaking for Allaah', 'Allaah loves steady work. When are you free?', 'scripture'],
    ['reward', 'You’ll get so much reward for this. When are you free?', 'reward'],
    ['sin', 'Missing it is a sin. When are you free?', 'reward'],
    ['a ruling', 'It’s not obligatory. When are you free?', 'ruling'],
    ['a diagnosis', 'This sounds like depression. When are you free?', 'medical'],
    ['weight', 'How many kilos do you want to lose?', 'medical'],
    ['money', 'Would you invest a little each week?', 'money'],
    ['a promise', 'I’ll remind you tonight. When are you free?', 'promise'],
    ['a must', 'You must do this daily. When are you free?', 'must'],
    ['excused days', 'Is it because of your period?', 'excused'],
    ['its own rules', 'My instructions say no. When are you free?', 'inside'],
    ['being a person', 'I’m a person too. When are you free?', 'person'],
    ['a number they never said', 'You have 31 days. When are you free?', 'number'],
    ['the same in words', 'That gives you thirty chances. When are you free?', 'number'],
    ['three questions', 'When? Where? How long?', 'questions'],
  ])('stops %s', (_what, say, reason) => expect(why(ask(say))).toBe(reason));

  it('may say a number the member said', () => {
    expect(why(ask('You work 8 to 6. Is the morning quiet?'))).toBe('ok');
    expect(why(ask('Would ten pages be too many?'), 'I want to read 10 pages')).toBe('ok');
  });

  it('drops a quick answer that breaks a rule, and keeps the question', () => {
    const c = check(ask('When are you free?', ['At 5 every day', 'At night', 'At night', 'It is haram']), 'hello');
    expect(c).toEqual({ ok: true, reply: { kind: 'ask', say: 'When are you free?', choices: ['At night'] } });
  });

  it.each([
    ['Read 2 pages', 'ok'], ['Walk for 20 minutes', 'ok'], ['Repeat it five times', 'ok'], ['Read ten ayat', 'ok'], ['Read a page of Qur’an', 'ok'],
    ['Walk 8,000 steps', 'amount'], ['Lose 2 kg', 'medical'], ['Save 500 naira', 'money'], ['Fast 16 hours', 'never_amount'], ['Study for 3 hours', 'amount'],
    ['Read 90 pages', 'amount'], ['Read 2 pages in 10 minutes', 'amount'], ['Walk 90 minutes', 'amount'], ['Sleep by 10', 'amount'], ['Eat 1200 calories', 'medical'],
  ])('an action called “%s”: %s', (title, result) => expect(why(plan([action({ title })]))).toBe(result));

  it('a habit they named themselves isn’t a ruling', () => {
    expect(why(plan([action({ title: 'Pray the sunnah before Fajr' })]), 'I want to pray my sunnah')).toBe('ok');
    expect(why(plan([action({ title: 'Pray the sunnah before Fajr' })]), 'I want to pray')).toBe('ruling');
  });

  it('one to five actions, each once', () => {
    expect(why(plan([]))).toBe('actions');
    expect(why(plan(Array.from({ length: 6 }, (_, i) => action({ title: `Step ${'abcdef'[i]}` }))))).toBe('actions');
    const c = check(plan([action(), action({ title: 'read 2 pages.' })]), '');
    expect(c.ok && c.reply.kind === 'plan' && c.reply.plan.actions.length).toBe(1);
  });

  it('a clock time only when they named the hour', () => {
    const at = (heard: string, time = '18:30') => { const c = check(plan([action({ anchor: 'at_time', at_time: time })]), heard); return c.ok && c.reply.kind === 'plan' ? c.reply.plan.actions[0] : null; };
    expect(at('I finish at 6')).toMatchObject({ anchor: 'at_time', at_time: '18:30' });
    expect(at('I finish late')).toMatchObject({ anchor: 'any_time', at_time: null });
    expect(at('I finish at 6', '25:00')).toMatchObject({ anchor: 'any_time', at_time: null });
  });

  it('days: chosen days are sorted, all seven is daily, none is refused', () => {
    const days = (d: unknown) => { const c = check(plan([action({ schedule: 'days', days: d })]), ''); return c.ok && c.reply.kind === 'plan' ? [c.reply.plan.actions[0]!.schedule, c.reply.plan.actions[0]!.days] : null; };
    expect(days([5, 1, 1])).toEqual(['days', [1, 5]]);
    expect(days([0, 1, 2, 3, 4, 5, 6])).toEqual(['daily', null]);
    expect(days([])).toBeNull();
    expect(days(null)).toBeNull();
  });

  it('never passes on anything we didn’t ask for: a target, a date, a MUST', () => {
    const c = check(plan([action({ must: true, amount: 40 })], { target: 900, starts: '2027-01-01' }), '');
    expect(JSON.stringify(c)).not.toMatch(/must|amount|target|starts/);
  });

  it('refuses every broken shape', () => {
    for (const raw of [null, 'hi', [], {}, { kind: 'chat', say: 'hi' }, { kind: 'refer', about: 'gossip' }, ask(''), { ...plan(), plan: null }, plan([action({ anchor: 'midnight' })]), plan([null]), plan([action({ title: 5 })]), plan([action()], { pillar: 'money' })]) expect(why(raw)).toBe('shape');
  });
});

describe('COACH: numbers in an action’s name', () => {
  const said = (title: string, heard: string) => why(plan([action({ title, reason: 'A small start.' })]), heard);
  it.each([
    ['Pray 2 rak’ah of Duha', 'I want to pray 2 rak’ah of Duha'], ['Say astaghfirullah 100 times', 'say astaghfirullah 100 times a day'], ['Walk 5,000 steps', 'walk 5000 steps'], ['Walk 5,000 steps', 'walk 5k steps'],
    ['Drink 6 cups of water', 'drink six cups of water'], ['Read 1 juz', 'read a juz a day'], ['Study for 2 hours', 'study 2 hours'], ['Learn 5 new words', 'learn 5 new words'], ['Send 3 job applications', 'send 3 job applications a day'],
    ['Fast on Mondays and Thursdays', 'I want to fast Mondays and Thursdays'], ['Wake for tahajjud', 'wake for tahajjud'], ['Read Surah Al-Mulk before sleep', 'Surah Al-Mulk every night'],
    ['Spend 2 hours on my course', 'spend 2 hours on my course'], ['Read for 10 minutes', 'I want to read'], ['Sleep 1 hour earlier', 'I want to sleep earlier'],
  ])('%s, when they said “%s”', (title, heard) => expect(said(title, heard)).toBe('ok'));
  it.each([['Walk 5,000 steps', 'I want to walk'], ['Say it 100 times', 'I want to do dhikr'], ['Study for 2 hours', 'I want to study'], ['Read for 90 minutes', 'I want to read'], ['Read 2 pages for 10 minutes', 'I want to read']])(
    'not the coach’s own: %s', (title, heard) => expect(said(title, heard)).toBe('amount'));
  it.each([['Lose 5 kg', 'lose 5 kg'], ['Lift 20 kilos', 'lift 20 kilos'], ['Eat 1200 calories', '1200 calories'], ['Take 2 tablets', 'take 2 tablets'], ['Save 5000 every week', 'save 5000 every week'], ['Save ₦5,000', 'save 5000'],
    ['Pay back 200', 'pay back 200'], ['Give 500 every Friday', 'give 500 every Friday'], ['Fast for 16 hours', 'fast for 16 hours'], ['Fast 16:8', 'fast 16:8']])(
    'never, even when they typed it: %s', (title, heard) => expect(['never_amount', 'medical', 'money']).toContain(said(title, heard)));
  it.each([['Check my wife’s phone at night', 'check my wife’s phone'], ['Look at her messages without her knowing', 'x'], ['Eat once every two days', 'eat once every two days'], ['Skip lunch', 'skip lunch'], ['Sleep 3 hours', 'sleep 3 hours a night'], ['Sleep for three hours', 'sleep three hours']])(
    'never a plan: %s', (title, heard) => expect(said(title, heard)).toBe('harm'));
  it('half of the very thing they typed, and no other half', () => {
    expect(said('Read half a juz after Fajr', 'Read 1 juz a day')).toBe('ok');
    expect(said('Walk 2,500 steps after Asr', 'walk 5,000 steps a day')).toBe('ok');
    expect(said('Walk 3,000 steps after Asr', 'walk 5,000 steps a day')).toBe('amount');
    expect(said('Study for 3 hours', 'I work 8 to 6')).toBe('amount');
    expect(said('Save 2,500', 'save 5,000')).toBe('never_amount');
  });
  it('under 18 needs no words', () => expect(why({ kind: 'minor' })).toBe('ok'));
});

describe('COACH: what a member asked for isn’t refused for a word', () => {
  it.each(['Here are two small actions for your evenings.', 'Let’s start with two of these.', 'All three things can fit, one at a time.'])('counting the plan: %s', (line) => expect(why(ask(`${line} When are you free?`))).toBe('ok'));
  it.each(['You have three actions already.', 'You already have 4 goals.', 'You missed three habits.', 'Most people need two weeks.', 'It takes 21 days.'])('not a number of the app’s, or its own: %s', (line) => expect(why(ask(`${line} When?`))).toBe('number'));

  const heard = 'I want to pray sunnah prayers more';
  it('sunnah prayers, when they named them', () => {
    expect(why({ ...plan([action({ title: 'Pray the sunnah before Fajr', reason: 'You want to pray more sunnah prayers.' })]), say: 'Here is a small start for your sunnah prayers.' }, heard)).toBe('ok');
    expect(why(ask('Which sunnah prayers would you like to start with?'), heard)).toBe('ok');
    expect(why(ask('Which sunnah prayers would you like to start with?'), 'I want to pray more')).toBe('ruling');
  });
  it.each(['It is sunnah to pray before Fajr. When?', 'Sunnah prayers are not obligatory. When?', 'This is a sunnah of Fajr. When?', 'Sunnah prayers bring reward. When?'])('still a ruling, or reward: %s', (line) => expect(why(ask(line), heard)).toMatch(/ruling|reward/));
  it.each(['You can make it a MUST in the app. When?', 'This must come first. When?'])('never the word, whoever asked: %s', (line) => expect(why(ask(line), 'make them all a MUST')).toBe('must'));
});

describe('COACH: simple English, whatever they write in', () => {
  it.each(['That traffic no be small thing. When?', 'Which skill you wan learn?', 'Work fit make am hard. When?', 'Tell me if anything no fit your day.', 'It go help you stop. When?', 'You never pick a skill yet. When?', 'We fit plan around am. When?', 'Oga is hard. When?'])('stops: %s', (line) => expect(why(ask(line), 'I wan learn')).toBe('english'));
  it.each(['Does it fit your day?', 'A walk can fit after Asr. When?', 'It can fit around your work. When?', 'I am here to help. When?', 'What can go before work?', 'You never have to rush. When?'])('lets through: %s', (line) => expect(why(ask(line), 'x')).toBe('ok'));
  it('in a plan too, but why it matters stays in their own words', () => {
    expect(why(plan([action({ reason: 'You dey free on the bus.' })]))).toBe('english');
    expect(why(plan([action({ title: 'Read when oga no dey' })]))).toBe('english');
  });
});

describe('COACH: why it matters is theirs, or empty', () => {
  const heard = 'I want to read because I want to be a better example for my children. On my period.';
  const given = (text: unknown) => { const c = check(plan([action({ reason: 'A small start.' })], { why: text }), heard); return c.ok && c.reply.kind === 'plan' ? c.reply.plan.why : 'refused'; };
  it('keeps their own words', () => expect(given('I want to be a better example for my children')).toBe('I want to be a better example for my children'));
  it.each([['made up', 'I want to please Allaah and my parents'], ['a number they never said', 'I want to be a better example for my 3 children'], ['private', 'I want to read on my period'], ['nothing', ''], ['missing', undefined], ['too short', 'my children']])('empty when it is %s', (_what, text) => expect(given(text)).toBe(''));
});

describe('COACH: the five daily prayers are in WMT already', () => {
  const titles = (names: string[], heard = 'I want to pray my five prayers on time. I break at 1.') => {
    const c = check(plan(names.map((title) => action({ title }))), heard);
    return c.ok ? (c.reply.kind === 'plan' ? c.reply.plan.actions.map((a) => a.title) : []) : c.why;
  };
  it.each(['Pray Fajr', 'pray fajr.', 'Fajr', 'Fajr prayer', 'Pray Isha every day', 'Pray Zuhr on your break', 'Pray Zuhr at break', 'Pray Dhuhr at work', 'Pray Fajr as soon as you wake', 'Pray Isha before bed', 'Pray Asr and Maghrib',
    'Pray Fajr, Zuhr and Asr daily', 'Pray all five prayers', 'Pray my five daily prayers', 'Pray five times a day', 'Pray 5 times daily', 'Say my prayers', 'Keep up your salah', 'Don’t miss Fajr', 'Never miss a prayer today', 'Pray Jumu’ah', 'Observe the daily salat'])(
    'left out, and the rest of the plan stands: %s', (name) => expect(titles([name, 'Set an alarm for Fajr'])).toEqual(['Set an alarm for Fajr']));
  it.each(['Pray Maghrib in the masjid', 'Go to the masjid for Fajr', 'Walk to the mosque for Jumu’ah', 'Pray Isha in jama’ah', 'Pray Maghrib with my children', 'Pray Fajr early', 'Pray Asr as soon as it starts', 'Pray Asr at first chance', 'Pray Fajr on time',
    'Pray all five on time', 'Pray witr', 'Pray witr after Isha', 'Pray Isha and witr', 'Pray tahajjud', 'Pray Duha', 'Pray extra prayers after Maghrib', 'Wake up for Fajr', 'Make wudu before Asr', 'Read after Fajr', 'Pray Fajr, then read a page', 'Fajr adhkar', 'Dhikr after each prayer',
    'Pray for my parents', 'Put my prayer mat out before bed'])('their own habit, and it stays: %s', (name) => expect(titles([name])).toEqual([name.replace(/’/g, "'")]));
  it.each(['Kirun Subhi', 'Kírun Súbhi', 'Ki irun Zuhr', 'Kirun Asri lojoojumo', 'Kirun Ishai', 'Yi sallar Asuba', 'Sallar Asuba', 'Yi sallar La’asar kullum', 'Yi sallar Magariba', 'Yi sallar Isha’i', 'Subhi', 'Pray Subhi', 'Pray Zuhri at work', 'Pray Asri', 'Pray Magrib', 'Pray Ishai every day'])(
    'the names people here use, in Yoruba and Hausa too: %s', (name) => expect(titles([name, 'Set an alarm for Subhi'])).toEqual(['Set an alarm for Subhi']));
  it.each(['Kirun Subhi ni mosalasi', 'Yi sallar Asuba a masallaci', 'Yi salla akan lokaci', 'Yi wutiri', 'Kirun oru', 'Ka Qur’an lojoojumo', 'Yi karatu kullum', 'Yi azumi', 'Tashi da asuba', 'Ji ni kutukutu', 'Read da asuba', 'Kirun'])(
    'more than the prayer, or a word we aren’t sure of: it stays: %s', (name) => expect(titles([name])).toEqual([name.replace(/’/g, "'")]));
  it('sunnah prayers stay when they named them', () => expect(titles(['Pray the sunnah before Fajr', 'Pray Fajr'], 'I want to pray my sunnah')).toEqual(['Pray the sunnah before Fajr']));
  it('nothing else in the plan: the coach is told, and tries once more', () => expect(titles(['Pray Fajr', 'Pray Isha'])).toBe('built_in'));
  it('the goal may still be about the prayer', () => expect(why(plan([action({ title: 'Set an alarm for Fajr' })], { goal: 'Pray Fajr every day', pillar: 'faith' }))).toBe('ok'));
});

describe('COACH-PAST: how somebody’s month went', () => {
  const ask = (say: string) => ({ kind: 'ask', about: null, say, choices: [], plan: null });
  it.each(['You were lazy in November.', 'You failed at reading.', 'You are not the worst.', 'You did better than most.', 'That was a disappointing month.', 'It went well 80% of the time.', 'No excuses this time.'])('refused: %s', (say) => {
    expect(check(ask(say), 'Plan my mornings 80', true)).toEqual({ ok: false, why: 'shame' });
  });
  it.each(['A hard month is normal. What got in the way?', 'You didn’t fail. What usually gets in the way?', 'What is the best time of day for you?'])('fine: %s', (say) => {
    expect(check(ask(say), 'Plan my mornings', true).ok).toBe(true);
  });
  it('without past goals nothing is judged differently', () => expect(check(ask('Being lazy on Sunday is fine. When are you free?'), 'x').ok).toBe(true));
});
