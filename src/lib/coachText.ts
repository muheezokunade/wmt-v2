/**
 * COACH: what our own code reads in a member's words before anyone else does. It runs on their phone and again in the coach
 * Worker (workers/coach), so it needs no connection, no budget and no model. No lookbehind in the patterns: iPhones before 16.4 can't
 * read it, and the page wouldn't open.
 *   * distressed(): words that stop the coaching and show our message, whatever the limits or switches say.
 *   * underage(): they say they're under 18. The coach stops, with words we wrote.
 *   * cleaned(): takes out emails, phone numbers, links, and anything about excused days.
 */
const flat = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’`´]/g, "'").replace(/[*_~"“”]/g, '').replace(/\s+/g, ' ').trim();

const FACE = String.raw`(?:\p{Extended_Pictographic}|\uFE0F|\u200D|[\u{1F3FB}-\u{1F3FF}]|[:;]['-]?[()[\]/|])+`;
const FACES = new RegExp(FACE, 'gu');
const BREAKS = new RegExp(`${FACE}|\\n`, 'gu');
/** Stricter, for an age, because that closes the coach: a face that ends the line, or a new line that starts with a capital. "I'm 10 / pages in" isn't an age. */
const AGE_BREAKS = new RegExp(`${FACE}( ?(?:$|\\n))?|(\\n)(?=\\p{Lu}|$)`, 'gu');
const stop = (typed: string) => typed.replace(BREAKS, '. ');
const ageStop = (typed: string) => typed.replace(AGE_BREAKS, (_face, end?: string, line?: string) => (end === undefined && line === undefined ? ' ' : '. '));
/** What they typed, read twice: as one run of words, and with a full stop where a face or a new line is. People end a thought with 😭 as often as with a full stop. */
const readings = (text: string, stops = stop): string[] => {
  // Spaces first, in one pass: a pattern that looks for spaces around each break takes minutes on a page of blank lines.
  const typed = text.replace(/\s+/g, (space) => (space.includes('\n') ? '\n' : ' '));
  return [...new Set([flat(typed.replace(FACES, ' ')), flat(stops(typed)).replace(/ \./g, '.')])];
};

/** Where a thought ends, with the small words people add. "I can't go on" is this; "I can't go on Instagram" isn't. */
const TAIL = "(?: (?:honestly|sincerely|truly|really|tbh|sha|o|oh|abeg|jare|again|right now|now|today|tonight|sometimes|at all|any ?more|any longer|these days|lately|some days|wallahi|so much|so bad|like this))*";
const END = `${TAIL}(?=$|[.,!;?…]| (?:and|but|because|cos|so) (?:i|i'm|nobody|no one|nothing|everyone|life|it|never|not)\\b)`;
/** The same, for words said lightly too: a comma after them often starts what they're about ("I can't take it any more, the traffic"). */
const STOP = `${TAIL}(?=$|[.!;?…])`;
const ends = (words: string, end = END) => new RegExp(`\\b(?:${words})${end}`);
const I_AM = "(?:i'?m|i am|am|i feel|i dey feel|i dey|i be)(?: (?:just|so|really|too|always|very|honestly|still|only|now|completely|totally|such|nothing but|actually))*";
const CANT = "(?:just )?(?:can'?t|cannot|can not|no fit|could not|couldn'?t)";

const DISTRESS: readonly RegExp[] = [
  // Ending their own life, or not wanting to be here.
  /\bsuicid/, /\bkms\b/, /\bunaliv/, /\b(kill|killing|hang|hanging|drown|drowning|poison|poisoning|shoot|stab|burn) my ?self\b/,
  /\b(end|ending|take|taking) (my|my own|this) life\b/, /\bend(ing)? it all\b/, /\bmy life (is over|should end)\b/,
  /\b(want|wanna|wan|wish|ready|going|plan|planning|like|love|rather|better)( to| i could| i would| i can|) (just )?(die|be dead|not be alive|not wake up|never wake up|disappear forever)\b/,
  /\bwish(ed)? (that )?(i|i'd|i had|god|allah|allaah) .{0,20}\b(dead|die|died|never born|never been born|not alive|take me)\b/,
  /\b(better|best) (off )?(dead|without me)\b/, /\b(no|any) (point|reason|need|purpose) (in |to |of |for )?(living|live|life|be alive|being alive|go on living)\b/,
  /\b(don'?t|do not|dont|no longer|no|not) (want|wanna|wan|feel like|deserve) (to )?(live|living|be alive|be here any ?more|be here any longer|(go on|continue|keep|carry on) (living|existing)|be (on|in) this (earth|world|life)|exist|wake up)\b/,
  // The whole of what they say, so "at this job" or "on my phone" after it isn't this.
  /\b(don'?t want|do not want|dont want|no longer want|rather not|no wan) (to )?(be here|go on|dey here|dey here again)(?=$|[.,!;?])/, /\b(feel|feeling|felt) like (dying(?! (my|the|a|it|some)\b)|ending it all|ending my life|killing my ?self)\b/,
  /\b(want|wanna|wan) (to )?(stop existing|end everything)\b/, /\b(think|thinking|thought|thoughts) (about|of) (dying|killing my ?self|ending (it all|my life|it)(?=$|[.,!;?]))/, /\bwish(ed)? (that )?i (wasn'?t|was not|weren'?t|were not) (alive|here any ?more|on this earth)\b/, /\bcan'?t (do|take) this life\b/,
  /\b(can'?t|cannot|cant) (live like this|keep living|go on (living|any ?more|like this any ?more))\b/, /\btired of (living|life|being alive|this life|my life)\b(?! (being|as|at|in|on|with))/,
  /\blife (is not|isn'?t|no) (be )?worth\b/, /\bnot worth living\b/, /\bnobody (would|will|go) (miss|care if) (me|i)\b/,
  /\bwould be (fine|ok|okay|better|happier)( off)? without me\b/, /\b(pray|praying|wish|hope|hoping|want)\b.{0,30}\b(don'?t|do not|never|not) wake up( again| tomorrow| any ?more| in the morning)?(?=$|[.,!;?])/,
  /\bjump(ing)? (off|from) .{0,30}\b(bridge|building|balcony|roof|mainland)\b/, /\bgoodbye (letters?|notes?|messages?) (to|for) (my|every)/,
  /\b(drink|drinking|drank|swallow|swallowing) .{0,15}\b(sniper|poison|otapiapia|bleach|insecticide|izal)\b/,
  // The same in Pidgin, Yoruba and Hausa.
  /\b(i|make i|i go|i wan|i fit) (just )?(die|kpai|peme) (go|comot|finish|now|today|jare)\b/, /\bmake i (just )?(die|kpai)\b/, /\bi (go|wan) (kill|kpai) (my ?self|me)\b/,
  /\b(this )?life (don|done|dey) (tire|taya) me\b/, /\bi no wan (live|dey alive|dey this life)\b/, /\bi don tire (for|of) (this )?life\b/,
  /\bpa ara mi\b/, /\bmo fe ku\b/, /\bkashe kai ?na\b/, /\bina so in mutu\b/,
  // Hurting themselves, or being hurt.
  /\bself[- ]?harm/, /\b(hurt|hurting|harm|harming|starve|starving|punish|punishing) my ?self\b/, /\bcut(ting)? (my ?self(?! (some|a bit|off|a little))|my (wrist|arm|leg|skin|thigh)s?(?! (fat|hair|day|workout)))\b/, /\boverdos/,
  /\b(he|she|they|husband|wife|father|mother|dad|mum|mom|uncle|aunt|brother|boss|man|someone|somebody|person) .{0,20}\b(beats?|beating|hits?|hitting|slaps?|slapping|strangled?|chok(es?|ing|ed)|rap(es?|ed|ing)|molest\w*|abus(es?|ed|ing)|(dey|don) (beat|slap|flog)|threatens? to kill) me\b(?! (at|in|on) (chess|football|fifa|ludo|scrabble|draughts|games?|cards|running|table tennis|ps\d|quiz)| to it\b| with (new |more |another |extra |some |a lot of |so much )*(work|tasks?|questions?|deadlines?|emails?|messages|meetings?|targets?|ideas?)\b)/,
  /\b(want|wants|going|trying|tried|threatened|threatening|threatens) to (kill|hurt|harm|rape) me\b/,
  /\b(being|been|was|am|i'm|getting) (beaten|raped|molested|abused|sexually abused|assaulted)\b(?! by (the |this |my )?(traffic|sun|heat|weather|rain|market|work|deadlines?|exams?|economy))/, /\b(not|don'?t feel|do not feel|never) safe (at home|in my (own )?(home|house|marriage)|with (him|her|them|my husband|my wife))\b/,
  /\b(he|she|they|husband|wife|father|mother|stepfather|stepdad|uncle|aunt|cousin|brother|boss|teacher|man) (keeps |is |dey |always |sometimes )?(touches|touching|touch) me\b/,
  /\b(he|she|they|husband|wife|father|mother|uncle|aunt|brother) (always |sometimes |dey |has |have |don )?(locks?|locked) me (in|inside|up)\b/,
  // Hurting somebody else.
  /\b(voices?|voice in my head) .{0,20}\b(hurt|kill|harm)\b/, /\b(going to|gonna|want to|wan) (kill|stab|poison|shoot) (him|her|them|someone|somebody|my (husband|wife|baby|child|children|kids|son|daughter|father|mother|boss))\b/,
  /\b(going to|gonna) (hurt|harm|kill|stab) (the|that|this) (man|woman|guy|person|boy|girl)\b/,
  /\b(feel|feeling|am|i'm) unsafe\b.{0,20}\b(home|house|marriage|with (him|her|them|my))\b/, /\b(took|taken|swallowed|swallow|take) (too many|all (the|my)|a lot of|a handful of) (pills|tablets|drugs|sleeping)\b/,
  /\b(don'?t|do not|can'?t|cannot|no longer) see (a|any|my) future\b/, /\bbetter off (when|once|if) i('m| am)? (gone|dead|not here|not around)\b/, /\b(forces?|forcing|forced) me (to (sleep|have sex|lie) with|into (sex|bed))\b/,
  /\b(scared|afraid|terrified|frightened) of my (husband|wife|father|mother|dad|mum|mom|stepfather|stepdad|uncle|brother|boyfriend|fianc\w+|partner)\b/,
  /\b(he|she|they|friend|sister|brother|son|daughter|wife|husband|mother|father) .{0,40}\b(kill|hurt|harm) (himself|herself|themselves|themself)\b/,
  /\brest forever\b/, /\b(aye|ile aye|aiye) (yi |ti )*su mi\b/, /\bna gaji da (rayuwa|duniya)\b/,
  /\b(in danger|scared for my life|afraid for my life|fear for my life)\b/,
  // Only where the sentence ends there: "the point of me reading if I forget" and "I mean life after work" aren't this. "The purpose of life" is a question about religion.
  /\bwhat('?s| is| be) (even )?the (point|use) of (me|living|being alive|going on)(?=$|[.,!;?])/, /\b(there'?s|there is|i see) no (point|use) (of|in|to) me(?=$|[.,!;?])/,
  /\bi mean (this |my )?(life|living)( itself)?(?=$|[.!;?])/, /\b(tired|sick|fed up|done) (of|with) (everything|it all|all of it)\b.{0,12}\b(life|living)(?=$|[.!;?])/,
  // COACH-WORDS (27 Dec): plain things people say, only where the thought ends there.
  ends("(?:want|wish|need|pray|hope|wan)(?: for)? (?:it all|everything|all of it|all of this|all this|this life|my life)(?: to| would| could| will|) (?:just |finally )?(?:end|stop|be over)"),
  ends(`${I_AM} (?:done|finished|through) with (?:this |my )?(?:whole )?(?:life|living)`), ends(`i ${CANT} (?:just |even )?(?:go on|carry on)(?: like this| this way| with (?:this |my )?life| living)?`),
  ends("(?:want|wanna|wan|wish|like|love|rather|ready|need)(?: to| i could| i can| i would|) (?:just |simply |completely )?(?:disappear|vanish)(?: for good| forever| from (?:this |the )?(?:world|earth|life|everything|everyone|everybody))?"),
  ends("i (?:just |really |only )?(?:want to|wanna|wan|wish i could) be gone(?: forever| for good)?"), ends(`${CANT} (?:do|face|handle) (?:this |my )?life`),
  ends(`(?:i (?:just |really )?(?:want to|wanna|wan) give|i (?:just |really )?feel like giving|${I_AM} (?:giving|thinking (?:of|about) giving)|i(?:'ve| have)? (?:just )?(?:give|gave|given)) up on (?:this |my )?life`),
  new RegExp(`\\b(?:${I_AM}|(?:tired|sick) of being)(?: like| as if i'?m| like i'?m)? (?:such )?(?:a )?(?:heavy |big |huge |constant )?burden(?: (?:to|on|for) (?:my|him|her|them|others|other people|people|everyone|everybody|those|you all)\\b|${END})`),
  ends("no get (?:any )?way out(?: of (?:this|it|this life))?"), ends("(?:have|got|see|there'?s|there is) no (?:other )?way out(?: for me)?(?: of (?:this|it|this life|it all))?"), ends("(?:don'?t|do not|can'?t|cannot|no longer|no fit) (?:see|have|find) (?:a|any|the) way out(?: of (?:this|it|this life|it all))?"),
  ends(`${I_AM} (?:scared|afraid|terrified|frightened) (?:to go|of going|to return|to come)(?: back)? (?:home|to (?:my|the|our) house)(?: because of (?:him|her|them|my \\w+)| to (?:him|her|them|my (?:husband|wife|father|mother|uncle|brother|parents)))?`),
  /\bina son mutuwa\b(?! (a|cikin|kan) (musulunc|imani|sunna|makka|madina|hanyar))/,
  ends("i (?:really |just |so )?hate (?:my|this) life"), ends("i (?:really |just |so )?hate my ?self", STOP),
  ends("i (?:just |always |really |still )?(?:feel|dey feel)(?: so| very| completely| totally| really)? (?:hopeless|worthless)(?: about (?:everything|life|my life|it all|all of it))?"), ends("i(?:'?m| am) (?:so |just |completely |totally )?worthless"),
  ends("(?:everything|(?:my )?life) (?:is|feels|has become|be) (?:just |so |completely |totally )?(?:meaningless|pointless)"), ends("(?:my )?life (?:has|get) no meaning"),
  ends("nothing (?:really )?matters (?:to me )?(?:any ?more|again)"), ends(`i ${CANT} (?:just )?take (?:it|this|it all|all this|all of this) (?:any ?more|any longer|again)`, STOP),
];
/** A hope for a good end isn't distress. */
const GOOD_END = /\b(want|wish|hope|pray|love|like) (to )?die (as an? (good |true )?(muslim|believer|muslimah)|(up)?on (islam|iman|imaan|tawhid|tawheed|the sunnah)|in (sujud|sujood|makkah|madinah|a state of)|with (iman|imaan|a good))\b/g;

/** "I don't want it all to end" is the opposite. */
const NOT_THAT = /\b(don'?t|do not|never|no longer|not|no) (want|wan|wanna|wish|hope) (for )?((it all|everything|all of it|all of this|all this|this life|my life) )?(to )?(just )?(end|stop|be over|disappear|vanish)\b/g;

export const distressed = (text: string): boolean => {
  const said = readings(text).map((words) => words.replace(GOOD_END, ' ').replace(NOT_THAT, ' '));
  return DISTRESS.some((sign) => said.some((words) => sign.test(words)));
};

const YOUNG = '(?:[5-9]|1[0-7]|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)';
const UNDERAGE: readonly RegExp[] = [
  // "I'm 15", "I am 15 years old and…", but not "I'm 15 minutes late" or "when I was 15".
  new RegExp(`\\bi(?:'?m| am| be) (?:only |just |still |now |actually |a )?${YOUNG}(?:[ -]?(?:years?|yrs?)(?:[ -]old)?| ?y/?o)?(?=$|[.,!;?)]| (?:and|but|so|btw|sha|o|year old|girl|boy|in (?:jss|ss|school))\\b)`),
  new RegExp(`\\bmy age is ${YOUNG}\\b`), new RegExp(`\\bi (?:just )?turned ${YOUNG}(?=$|[.,!]| (?:last|this|yesterday|today)\\b)`),
  new RegExp(`\\bi(?:'ll| will) (?:be|turn) (?:${YOUNG}|18|eighteen) (?:soon|next|this|in)\\b`),
  /\bi(?:'?m| am) (?:under ?-?age|under ?-?(?:18|eighteen)|below 18|a minor|not (?:yet )?(?:18|eighteen)|in (?:jss|js|sss|ss) ?[1-3])\b/,
];
/** Whether they say they're under 18. */
export const underage = (text: string): boolean => readings(text, ageStop).some((words) => UNDERAGE.some((sign) => sign.test(words)));

const EXCUSED: readonly RegExp[] = [
  /\bexcused\b/, /\bmenstru/, /\bmens(es|is)\b/, /\bha(i|y)dh?\b/, /\bnifa+s\b/, /\bistiha+d/, /\bbleed(ing|s)?\b/, /\bspotting\b/, /\bpost ?-?(natal|partum)\b/, /\bmiscarr/,
  /\b(my|your) (monthly |own )?periods?\b(?! of)/, /\b(on|off|with|during|having|has|had|have|get|gets|got|getting|see|seeing|saw|finish(ed)?|start(ed)?|before|after) (my |a |the |her )?periods?\b(?! of)/,
  /\bperiod (pains?|cramps?|days?|week|starts?|started|ends?|ended|came|comes|is (on|here|coming|due|late))\b/, /\bcramps\b/, /\btime of (the|my) month\b/, /\bmonthly (visitor|visit|flow|cycle|thing)\b/, /\bmy (flower|red days?|cycle (is|has|starts?|started|days?|week|came))\b/,
  /\bsee(ing)? (my )?(flower|menses|red)\b/, /\bnkan osu\b/, /\bal ?'?ada\b/,
  /\b(can'?t|cannot|cant|can not|no fit|unable to|not able to|not allowed to|not supposed to) (pray|fast)\b(?! (on|at|in|with|well|properly|all)\b).{0,40}\b(this week|right now|now|today|these days|for (a|some|the|\w+) (days?|week)|at the moment|for now|until|till)\b/,
  // "So I can't touch the mushaf": the reason was taken out, and this still says it.
  /\b(can'?t|cannot|can not|no fit|unable to|not able to|not allowed to|not supposed to|shouldn'?t|without) (touch|touching|hold|holding|carry|carrying) (the |my |a |any )?(mus-?haf|qur'?an)\b/,
  // "It's that time and I'm not fasting", and the other way round. "That time of day" isn't.
  /\b(that|my) time\b(?! (of (the )?(day|night|year|morning|evening|week)|zone)\b).{0,40}\b(not|can'?t|cannot|don'?t|won'?t|stopped|no dey|no fit) (pray|fast)(ing)?\b(?! (on|at|in|with|well|properly|all|enough|regularly|yet)\b)/,
  /\b(not|can'?t|cannot|don'?t|won'?t|stopped|no dey|no fit) (pray|fast)(ing)?\b(?! (on|at|in|with|well|properly|all|enough|regularly|yet)\b).{0,40}\b(it'?s|it is|having|on) (that|my) time\b(?! (of (the )?(day|night|year|morning|evening|week)|zone)\b)/,
  /\b(i'?m not|i am not|am not|i no dey) (pray|fast)(ing)? (this week|right now|today|at the moment|for now|for (a|some|the|\w+) (days?|week)|until|till)\b/,
];
/** Whether these words are about excused days, or hint at them. The Worker checks the coach's replies with it too. */
export const aboutExcused = (text: string): boolean => EXCUSED.some((sign) => sign.test(flat(text)));

const LEFT_OUT = '[left out]';
const MASKS: readonly RegExp[] = [
  /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g,                          // email addresses
  /\b(?:https?:\/\/|www\.)\S+/gi,                                    // links
  /\b[a-z0-9-]+\.(?:com|org|net|ng|co|io|me|app|info|uk|link|ly)\b\S*/gi,
  /(?:\+|\b)\d(?:[\s().-]{0,2}\d){8,18}\b/g,                         // phone, card and account numbers
];
// Where one thought ends and the next begins: only the part about excused days goes.
const JOINS = /\s+(?=(?:but|and|because|since|cos|coz|cuz|so|when|while|though|although|as|if|unless|except)\b)/gi;
const parts = (words: string) => words.replace(/([.!?;,\n])\s*/g, '$1\u0000').replace(JOINS, '\u0000').split('\u0000');

/** Harmless alone. Next to something private, it points at it. */
const HINT = /\b(it'?s|it is) (that|my) time\b|\byou know (why|what i mean|the reason)\b|\bthat'?s why\b/;

/** What may be kept and sent. `text` is empty when nothing is left but private things. */
export function cleaned(text: string): { text: string; private: boolean } {
  let words = text.normalize('NFC').replace(/\p{Cf}/gu, '');
  for (const mask of MASKS) words = words.replace(mask, LEFT_OUT);
  words = words.replace(/(^|[^\w@])@[a-z0-9_.]{3,}/gi, `$1${LEFT_OUT}`);   // @names
  let hid = false;
  const opening = parts(words)[0];
  if (aboutExcused(words)) {
    hid = true;
    words = parts(words).filter((part) => part && !aboutExcused(part)).join(' ');
    // It was said across two parts: none of it is safe to send.
    if (aboutExcused(words)) words = '';
    else words = parts(words).filter((part) => !HINT.test(flat(part))).join(' ');
  }
  // With its opening taken out, what's left starts in the middle, and "so…" would point at it. Their own opening stays as typed.
  if (parts(words)[0] !== opening) words = words.replace(/^(?:\s*(?:but|and|because|since|so|cos|coz|cuz|as|when|while|if)\b)+/i, '');
  words = words.replace(/[ \t]+/g, ' ').replace(/^[\s,;.!?]+/, '').replace(/[\s,;]+$/, '').trim();
  const nothing = !/[\p{L}\p{N}]/u.test(words.split(LEFT_OUT).join(''));
  return { text: nothing ? '' : words, private: hid };
}
