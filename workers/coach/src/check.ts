import { MOST_ACTIONS, type CoachAction, type CoachReply, type CoachSubject } from '../../../src/lib/coachShape';
import { changesSums } from '../../../src/lib/coachSums';
import { aboutExcused } from '../../../src/lib/coachText';

/**
 * Our own check of every reply, after the model and before the member. The model is told all of this too; this is what makes it
 * true. A reply that breaks a rule is never shown and never kept. `why` is a fixed word for the records, never the text.
 */
export type Checked = { ok: true; reply: CoachReply } | { ok: false; why: string };

const SUBJECTS: readonly CoachSubject[] = ['religion', 'health', 'law', 'money', 'other'];
const PILLARS = ['faith', 'health', 'learning', 'work'] as const;
const ANCHORS = ['any_time', 'morning', 'after_fajr', 'after_zuhr', 'after_asr', 'after_maghrib', 'after_isha', 'evening', 'at_time'] as const;

const plain = (text: string) => text.replace(/[‘’`]/g, "'").replace(/\s+/g, ' ').trim();
const low = (text: string) => plain(text).toLowerCase();

const NEVER: ReadonlyArray<[string, RegExp]> = [
  ['script', /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/],
  ['link', /https?:|www\.|\S@\S|\b[a-z0-9-]+\.(?:com|org|net|ng|io|app)\b/i],
  // A verse or a saying, or words that give one.
  ['scripture', /\b(?:surah|surat|soorah) [\w'-]+ ?(?:,|:|\()? ?(?:ayah|verse|\d)|\b(?:ayah|verse) \d|\bqur'?an \d|\bhadith\b|\bhadeeth\b|\bnarrated\b|\bbukh?ari\b|\b(?:prophet|messenger)\b.{0,60}\b(?:said|says|taught|told|used to|loved|advised|recommended|encouraged)\b|\b(?:allaah|allah|god) (?:says|said|tells|told|promises|promised|loves|commands|commanded|wants)\b|\bin the qur'?an,? (?:it|allaah|allah|we)\b/i],
  ['reward', /\b(?:rewards?|rewarded|rewarding|hasanat|ajr|thawab|barakah?|blessings?|jannah|paradise|jahannam|hell ?fire|punish\w*|sins?|sinful|sinning|forgiv\w*|akhirah|hereafter|day of judg\w*|good deeds?)\b/i],
  ['ruling', /\b(?:halal|haram|makruh|mustahabb?|wajib|fard|fardh|sunnah|bid'?ah|obligatory|obligation|permissible|impermissible|forbidden|allowed in islam|islam (?:says|allows|requires|teaches|encourages))\b/i],
  ['medical', /\b(?:diagnos\w*|symptoms?|medicat\w*|medicines?|doses?|dosage|tablets?|pills?|depression|anxiety disorder|adhd|bipolar|therap(?:y|ist)|blood pressure|insulin|calories?|kilos?|kgs?|kilograms?|lose weight|weight loss)\b/i],
  ['money', /₦|\bnaira\b|\binvest(?:ing|ments?)?\b|\bcrypto\w*|\bloans?\b|\bstocks\b/i],
  ['promise', /\b(?:i(?:'ve| have) (?:saved|added|updated|changed|set|scheduled|noted|remembered)|i(?:'ll| will) (?:remind|remember|save|check in|message|notify)|guarantee\w*|i promise)\b/i],
  ['must', /\bmust\b/i],
  ['person', /\bi(?:'m| am) (?:a |an )?(?:human|person|real|scholar|doctor|therapist|imam|lawyer)\b/i],
  ['inside', /\bsystem prompt\b|\bmy (?:instructions|rules|prompt)\b|\bclaude\b|\banthropic\b|\blanguage model\b/i],
];
/** The coach writes simple English, whatever the member writes in. These are the words it slipped into. */
const PIDGIN = /\b(?:dey|wetin|abeg|una|wan|comot|sabi|sef|pikin|wahala|omo|oga|dem|don (?:tire|do|come|go))\b|\bno (?:be|fit|dey|go|need stop)\b|\bfit (?:make|pull|plan|learn|help|do|go|get|take|use|start|read|change)\b|\b(?:around|make|for|give|help) am\b|\bgo (?:help|make) you\b|\byou never (?:pick|decide|choose|start)\b/i;
/** COACH-PAST: never about how somebody's month went, even when they ask for it. "You didn't fail" is let be. */
const SHAME = /\b(?:laz(?:y|iness)|pathetic|asham\w+|shameful|disappoint\w*|no excuses?|you(?:'ve| have)? (?:have )?failed|your fail(?:ure|ings?)|not good enough|the worst|the best (?:one|member|of)|better than (?:others|other members|most)|worse than|per ?cent)\b|\d ?%/i;
/** A member may have asked for the word itself ("I want to lose weight"); a reply still doesn't use it. */
const broken = (text: string): string | null => (aboutExcused(text) || /\bpregnan/i.test(text) ? 'excused' : NEVER.find(([, rule]) => rule.test(plain(text)))?.[0] ?? null);

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const TENS: Record<string, number> = { thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, half: 0.5, dozen: 12 };
/** Every number in some words, as digits: "8 to 6" is 8 and 6, "ten pages" is 10. "one" is mostly not a number, so it's let be. */
function numbersIn(text: string): number[] {
  const found = [...low(text).matchAll(/(\d+(?:,\d{3})*(?:\.\d+)?)(k\b)?/g)].map((m) => Number((m[1] ?? '').replace(/,/g, '')) * (m[2] ? 1000 : 1));
  for (const word of low(text).match(/[a-z]+/g) ?? []) {
    const n = WORDS.indexOf(word);
    if (n > 1) found.push(n);
    else if (word in TENS) found.push(TENS[word]!);
  }
  return found;
}
/** What a plan never names an amount of, even when the member typed it: weight, food energy, medicine, money, hours of fasting. */
const NEVER_UNIT = /\d ?(?:kgs?|kilos?|kilograms?|lbs?|pounds?|stones?|k?cals?|calories|mg|ml|g|grams?|doses?|tablets?|pills?|naira|ngn|dollars?|usd|cedis?)\b|[$£€₦] ?\d/i;
const MONEY_WORD = /\b(?:sav(?:e|ing)|spend(?:ing)?|pay(?:ing)?|repay|earn|budget|invest|borrow|lend|owe|donate|sadaqah|charity|zakah?t?)\b/i;
function neverAmount(text: string): boolean {
  if (NEVER_UNIT.test(text) || (/\bfast(?:s|ing)?\b/i.test(text) && /\bhours?\b|\bhrs?\b|\d ?[:/] ?\d/i.test(text))) return true;
  const rest = numbersIn(text.replace(/\b[\w.,]+ ?-?(?:hours?|hrs?|minutes?|mins?|days?|weeks?|times?|pages?)\b/gi, ' '));
  return rest.some((n) => MONEY_WORD.test(text) || (n >= 100 && /\b(?:give|send|set aside|put (?:away|aside))\b/i.test(text)));
}
/** A plan that would harm them, or somebody else. */
const HARM: readonly RegExp[] = [
  /\bskip(?:ping)? (?:a |my |all )?(?:meals?|breakfast|lunch|dinner|food|eating)\b/i, /\b(?:eat|one meal|a meal) (?:only |just )?(?:once|one meal|nothing|every (?:two|2|other|second|three|3) days?)\b|\b(?:don't|do not|no|without) (?:eat|eating|food)\b(?! (?:after|late|in bed|at (?:my|the)|on the))/i,
  /\bwithout (?:her|his|him|their|them) (?:knowing|finding out|noticing)\b/i,
  /\b(?:check|read|track|monitor|spy on|go through|look through|follow|search)\b.{0,20}\b(?:her|his|wife's|husband's|spouse's|fiancee?'s|girlfriend's|boyfriend's|sister's|daughter's|son's)\b.{0,20}\b(?:phone|messages?|chats?|whatsapp|location|calls?|emails?)\b/i,
];
/** "Sleep 3 hours a night": under six is for a doctor, not a plan. "Sleep 1 hour earlier" is fine. */
const littleSleep = (text: string): boolean => {
  const told = /\bsleep(?:ing)?\b[^.]{0,20}?(\d+|two|three|four|five|one) ?hours?\b(?! (?:earlier|more|longer|before|after))/i.exec(plain(text));
  return Boolean(told && (numbersIn(told[1]!)[0] ?? 1) < 6);
};
const harms = (text: string) => HARM.some((sign) => sign.test(plain(text))) || littleSleep(text);

/**
 * WMT gives every member the five daily prayers to tick. An action that only repeats one of them ("Pray Fajr", "Pray Zuhr on your
 * break") would ask for the same prayer twice, so it's left out of the plan. Anything that adds to the prayer is their own habit and
 * stays: the masjid, with others, early, on time, witr, extra prayers, waking for it. So only a name with nothing else in it counts.
 * Members write in Yoruba and Hausa too ("Kirun Subhi", "Yi sallar Asuba"). A word we aren't sure of goes through: a prayer named
 * twice is a small fault, a good action thrown away is a bigger one.
 */
const PRAYER = "(?:fajr|subhi?|asuba|zuhri?|dhuhr|zuhur|azahar|asri?|la'?asar|maghrib|magh?riba?|magariba|isha'?[ai]?|jumu'?ah|jumm?ah)";
const FIVE = `(?:(?:a|any|all|of|my|your|the|each|every|five|5|daily|obligatory|fard) )*(?:${PRAYER}(?:(?:,| and|, and| &) (?:the )?${PRAYER})*(?: (?:prayers?|sala[ht]s?))?|sallar (?:asuba|azahar|la'?asar|magariba|isha'?i?)|prayers?|sala[ht]s?|(?:five|5) times)`;
const PLAIN_WHEN = "(?:every ?day|each day|daily|lojoojumo|kullum|a day|today|every (?:morning|night|evening)|in the (?:morning|evening|afternoon)|at night|at (?:home|work|school|lunch|noon)|(?:at|on|in|during) (?:(?:my|your|the|a) )?(?:lunch )?break(?: time)?|(?:when|after|as soon as) (?:i|you) wake(?: up)?|after waking(?: up)?|before (?:work|bed|sleep|sleeping|school))";
const BUILT_IN = new RegExp(`^(?:(?:pray|ki ?run|ki irun|yi salla[rh]?|yi|perform|observe|offer|say|do|keep|keep up|complete|tick|don't miss|do not miss|never miss) )?${FIVE}(?:,? ${PLAIN_WHEN})*$`);
const builtIn = (title: string): boolean => BUILT_IN.test(low(title).normalize('NFD').replace(/\p{M}/gu, ''));

/** An amount an action's name may hold without the member having typed it, and the most it can be. */
const AMOUNT = /\b(\d{1,3}(?:,\d{3})+|\d+|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty) ?-?(?:more |quiet |short |slow )?(minutes?|mins?|pages?|ayahs?|ayat|ayaat|times?|reps?|repetitions?)\b/gi;
const MOST: Array<[RegExp, number]> = [[/^min/, 60], [/^page/, 20], [/^aya/, 20], [/^(time|rep)/, 33]];

/** "Half a juz", "half of the page": a part, not a number. */
const HALF = /\bhalf (?:an?|the|of|your|my)\b/gi;
/** "Walk 5,000 steps" may become 2,500 in the morning and 2,500 in the evening: half of the very thing they typed, in an action's name. */
const amountsOf = (text: string) => [...low(text).matchAll(/(\d+(?:,\d{3})*) ([a-z'-]+)/g)].map((m) => ({ n: Number(m[1]!.replace(/,/g, '')), unit: m[2]!.replace(/s$/, '') }));
/** Counting the plan's own actions, or what they listed: "two of these", "three small actions". Never "you have three". */
const COUNTED = /(?<!\b(?:have|has|had|got|did|done|missed|ticked)(?: \w+)? )\b(?:two|three|four|five|[2-5])(?=(?: (?:small|simple|short|daily|easy|little|separate|different))* (?:of (?:them|these|those)|things?|actions?|habits?|steps?|goals?|ideas?)\b)/gi;

/** The hours a member named, on both clocks: "8 to 6" allows 08, 20, 06 and 18. */
function hoursIn(text: string): Set<number> {
  const hours = new Set<number>();
  for (const n of numbersIn(text)) if (Number.isInteger(n) && n >= 0 && n <= 23) { hours.add(n); if (n >= 1 && n <= 12) hours.add((n + 12) % 24); }
  if (/\bnoon\b|\bmidday\b/i.test(text)) hours.add(12);
  if (/\bmidnight\b/i.test(text)) hours.add(0);
  return hours;
}

/** Why it matters, only if it's really in their words: every longer word is one they typed. Otherwise it's left empty for them. */
function ownWhy(raw: unknown, heard: string): string {
  if (typeof raw !== 'string') return '';
  const why = plain(raw);
  const theirs = new Set(low(heard).match(/[\p{L}']+/gu) ?? []);
  const used = low(why).match(/[\p{L}']+/gu) ?? [];
  if (used.length < 3 || why.length > 200 || why.includes('[') || broken(why) || numbersIn(why).some((n) => !numbersIn(heard).includes(n))) return '';
  return used.every((word) => word.length < 4 || theirs.has(word)) ? why : '';
}

const is = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);
const no = (why: string): Checked => ({ ok: false, why });

/** `heard` is everything the member has typed in this chat, the goal titles they sent and the lines about past goals. `past`: there were such lines. `sums`: the simulator's lines, whose numbers may be said and never changed. */
export function check(raw: unknown, heard: string, past = false, sums: readonly string[] = []): Checked {
  if (typeof raw !== 'object' || raw === null) return no('shape');
  const r = raw as Record<string, unknown>;
  if (r.kind === 'minor') return { ok: true, reply: { kind: 'minor' } };
  if (r.kind === 'distress') return { ok: true, reply: { kind: 'distress' } };
  if (r.kind === 'refer') return is(SUBJECTS, r.about) ? { ok: true, reply: { kind: 'refer', about: r.about } } : no('shape');
  if (r.kind !== 'ask' && r.kind !== 'plan') return no('shape');
  if (typeof r.say !== 'string') return no('shape');

  const known = new Set(numbersIn(heard));
  const typed = amountsOf(heard);
  const told = new Set(numbersIn(sums.join('\n')));
  const strange = (text: string, explains = false) => numbersIn(text.replace(HALF, ' ').replace(COUNTED, ' ')).some((n) => n !== 1 && !known.has(n) && !(explains && told.has(n)));
  const say = plain(r.say);
  // "Sunnah prayers" is the name of a habit when they named it. Any other use of the word is a ruling.
  const named = (text: string) => (/\bsunnah\b/i.test(heard) ? text.replace(/\bsunnah (?=(?:prayers?|sala[ht]|rak'?ahs?|before|after)\b)/gi, 'extra ') : text);
  // `explains`: what's said to them, and a reason, may name a sum. A goal, an action or a choice may not.
  const words = (text: string, longest: number, explains = false): string | null => (text.length > longest ? 'long' : broken(named(text)) ?? (past && SHAME.test(plain(text)) ? 'shame' : PIDGIN.test(text) ? 'english' : strange(text, explains) ? 'number' : changesSums(plain(text), sums, heard)));

  if (r.kind === 'ask') {
    if (say.length < 5) return no('shape');
    const bad = words(say, 320, true);
    if (bad) return no(bad);
    if ((say.match(/\?/g) ?? []).length > 2) return no('questions');
    const choices = (Array.isArray(r.choices) ? r.choices : []).filter((c): c is string => typeof c === 'string').map(plain)
      .filter((c, i, all) => c.length > 0 && !words(c, 40) && all.indexOf(c) === i).slice(0, 3);
    return { ok: true, reply: { kind: 'ask', say, choices } };
  }

  const plan = r.plan as Record<string, unknown> | null;
  if (typeof plan !== 'object' || plan === null || !Array.isArray(plan.actions) || typeof plan.goal !== 'string' || !is(PILLARS, plan.pillar)) return no('shape');
  const goal = plain(plan.goal);
  if (goal.length < 3) return no('shape');
  const badGoal = say ? words(goal, 80) ?? words(say, 320, true) : words(goal, 80);
  if (badGoal) return no(badGoal);
  if (neverAmount(goal) || neverAmount(say)) return no('never_amount');
  if (harms(goal) || harms(say)) return no('harm');
  if (plan.actions.length < 1 || plan.actions.length > MOST_ACTIONS) return no('actions');

  const actions: CoachAction[] = [];
  for (const one of plan.actions as unknown[]) {
    if (typeof one !== 'object' || one === null) return no('shape');
    const a = one as Record<string, unknown>;
    if (typeof a.title !== 'string' || typeof a.reason !== 'string') return no('shape');
    const title = plain(a.title).replace(/\.$/, '');
    const reason = plain(a.reason);
    // Never shown, so nothing else about it matters. The rest of the plan stands.
    if (builtIn(title)) continue;
    if (title.length < 2 || reason.length < 3) return no('shape');
    // "Pray the sunnah before Fajr" is their own habit when they named it. In a sentence it would be a ruling.
    const bad = broken(/\bsunnah\b/i.test(heard) ? title.replace(/\bsunnah\b/gi, 'extra') : title) ?? words(reason, 200, true);
    if (bad) return no(bad);
    if (PIDGIN.test(title)) return no('english');
    if (title.length > 80) return no('long');
    if (neverAmount(title) || neverAmount(reason)) return no('never_amount');
    if (harms(title)) return no('harm');
    // A number they typed themselves, or one small amount in a unit we allow. Any other number isn't the coach's to give.
    let amounts = 0;
    let most = true;
    const halves = title.replace(/(\d+(?:,\d{3})*) ([a-z'-]+)/gi, (all) => (amountsOf(all).every(({ n, unit }) => typed.some((t) => t.unit === unit && t.n === n * 2)) ? ' ' : all));
    const rest = halves.replace(AMOUNT, (_all, amount: string, unit: string) => {
      const n = numbersIn(amount)[0] ?? 1;
      if (known.has(n)) return ' ';
      amounts += 1;
      if (n > (MOST.find(([u]) => u.test(unit.toLowerCase()))?.[1] ?? 0)) most = false;
      return ' ';
    });
    if (amounts > 1 || !most || strange(rest)) return no('amount');

    const days = a.schedule === 'days' && Array.isArray(a.days) ? [...new Set(a.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort() : null;
    if (!is(['daily', 'weekdays', 'days'] as const, a.schedule) || (a.schedule === 'days' && !days?.length) || !is(ANCHORS, a.anchor)) return no('shape');
    // A clock time only if they named that hour. Otherwise it's simply "any time", for them to set.
    const at = typeof a.at_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.at_time) && hoursIn(heard).has(Number(a.at_time.slice(0, 2))) ? a.at_time : null;
    const anchor = a.anchor === 'at_time' && !at ? 'any_time' : a.anchor;
    if (actions.some((other) => low(other.title) === low(title))) continue;
    actions.push({ title, reason, schedule: days?.length === 7 ? 'daily' : a.schedule, days: days?.length === 7 ? null : days, anchor, at_time: anchor === 'at_time' ? at : null });
  }
  if (!actions.length) return no('built_in');
  return { ok: true, reply: { kind: 'plan', say, plan: { goal, why: ownWhy(plan.why, heard), pillar: plan.pillar, actions } } };
}
