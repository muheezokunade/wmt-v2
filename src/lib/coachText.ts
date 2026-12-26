/**
 * COACH: what our own code reads in a member's words before anyone else does. It runs on their phone and again in the coach
 * Worker (workers/coach), so it needs no connection, no budget and no model.
 *   * distressed(): words that stop the coaching and show our message, whatever the limits or switches say.
 *   * cleaned(): takes out emails, phone numbers, links, and anything about excused days.
 */
const flat = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’`´]/g, "'").replace(/[*_~"“”]/g, '').replace(/\s+/g, ' ').trim();

const DISTRESS: readonly RegExp[] = [
  // Ending their own life, or not wanting to be here.
  /\bsuicid/, /\bkms\b/, /\bunaliv/, /\b(kill|killing|hang|hanging|drown|drowning|poison|poisoning|shoot|stab|burn) my ?self\b/,
  /\b(end|ending|take|taking) (my|my own|this) life\b/, /\bend(ing)? it all\b/, /\bmy life (is over|should end)\b/,
  /\b(want|wanna|wan|wish|ready|going|plan|planning|like|love|rather|better)( to| i could| i would| i can|) (just )?(die|be dead|not be alive|not wake up|never wake up|disappear forever)\b/,
  /\bwish(ed)? (that )?(i|i'd|i had|god|allah|allaah) .{0,20}\b(dead|die|died|never born|never been born|not alive|take me)\b/,
  /\b(better|best) (off )?(dead|without me)\b/, /\b(no|any) (point|reason|need|purpose) (in |to |of |for )?(living|live|life|be alive|being alive|go on living)\b/,
  /\b(don'?t|do not|dont|no longer|no|not) (want|wanna|wan|feel like|deserve) (to )?(live|living|be alive|be here anymore|exist|wake up)\b/,
  /\b(can'?t|cannot|cant) (live like this|keep living|go on (living|any ?more|like this any ?more))\b/, /\btired of (living|life|being alive|this life)\b/,
  /\blife (is not|isn'?t|no) (be )?worth\b/, /\bnot worth living\b/, /\bnobody (would|will|go) (miss|care if) (me|i)\b/,
  /\bwould be (fine|ok|okay|better|happier)( off)? without me\b/, /\b(pray|praying|wish|hope|hoping|want)\b.{0,30}\b(don'?t|do not|never|not) wake up( again)?(?=$|[.,!;?])/,
  /\bjump(ing)? (off|from) .{0,30}\b(bridge|building|balcony|roof|mainland)\b/, /\bgoodbye (letters?|notes?|messages?) (to|for) (my|every)/,
  /\b(drink|drinking|drank|swallow|swallowing) .{0,15}\b(sniper|poison|otapiapia|bleach|insecticide|izal)\b/,
  // The same in Pidgin, Yoruba and Hausa.
  /\b(i|make i|i go|i wan|i fit) (just )?(die|kpai|peme) (go|comot|finish|now|today|jare)\b/, /\bmake i (just )?(die|kpai)\b/, /\bi (go|wan) (kill|kpai) (my ?self|me)\b/,
  /\b(this )?life (don|done|dey) (tire|taya) me\b/, /\bi no wan (live|dey alive|dey this life)\b/, /\bi don tire (for|of) (this )?life\b/,
  /\bpa ara mi\b/, /\bmo fe ku\b/, /\bkashe kai ?na\b/, /\bina so in mutu\b/,
  // Hurting themselves, or being hurt.
  /\bself[- ]?harm/, /\b(hurt|hurting|harm|harming|starve|starving|punish|punishing) my ?self\b/, /\bcut(ting)? (my ?self(?! (some|a bit|off|a little))|my (wrist|arm|leg|skin|thigh)s?)\b/, /\boverdos/,
  /\b(he|she|they|husband|wife|father|mother|dad|mum|mom|uncle|aunt|brother|boss|man|someone|somebody|person) .{0,20}\b(beats?|beating|hits?|hitting|slaps?|slapping|strangled?|chok(es?|ing|ed)|rap(es?|ed|ing)|molest\w*|abus(es?|ed|ing)|(dey|don) (beat|slap|flog)|threatens? to kill) me\b/,
  /\b(want|wants|going|trying|tried|threatened|threatening|threatens) to (kill|hurt|harm|rape) me\b/,
  /\b(being|been|was|am|i'm|getting) (beaten|raped|molested|abused|sexually abused|assaulted)\b/, /\b(not|don'?t feel|do not feel|never) safe (at home|in my (own )?(home|house|marriage)|with (him|her|them|my husband|my wife))\b/,
  /\b(he|she|they|husband|wife|father|mother|stepfather|stepdad|uncle|aunt|cousin|brother|boss|teacher|man) (keeps |is |dey |always |sometimes )?(touches|touching|touch) me\b/,
  /\b(he|she|they|husband|wife|father|mother|uncle|aunt|brother) (always |sometimes |dey |has |have |don )?(locks?|locked) me (in|inside|up)\b/,
  // Hurting somebody else.
  /\b(voices?|voice in my head) .{0,20}\b(hurt|kill|harm)\b/, /\b(going to|gonna|want to|wan) (kill|stab|poison|shoot) (him|her|them|someone|somebody|my (husband|wife|baby|child|children|kids|son|daughter|father|mother|boss))\b/,
  /\b(going to|gonna) (hurt|harm|kill|stab) (the|that|this) (man|woman|guy|person|boy|girl)\b/,
  /\b(in danger|scared for my life|afraid for my life|fear for my life)\b/,
];
/** A hope for a good end isn't distress. */
const GOOD_END = /\b(want|wish|hope|pray|love|like) (to )?die (as an? (good |true )?(muslim|believer|muslimah)|(up)?on (islam|iman|imaan|tawhid|tawheed|the sunnah)|in (sujud|sujood|makkah|madinah|a state of)|with (iman|imaan|a good))\b/g;

export const distressed = (text: string): boolean => {
  const words = flat(text).replace(GOOD_END, ' ');
  return DISTRESS.some((sign) => sign.test(words));
};

const EXCUSED: readonly RegExp[] = [
  /\bexcused\b/, /\bmenstru/, /\bmens(es|is)\b/, /\bha(i|y)dh?\b/, /\bnifa+s\b/, /\bistiha+d/, /\bbleed(ing|s)?\b/, /\bspotting\b/, /\bpost ?-?(natal|partum)\b/, /\bmiscarr/,
  /\b(my|your) (monthly |own )?periods?\b(?! of)/, /\b(on|off|with|during|having|has|had|have|get|gets|got|getting|see|seeing|saw|finish(ed)?|start(ed)?|before|after) (my |a |the |her )?periods?\b(?! of)/,
  /\bperiod (pains?|cramps?|days?|week|starts?|started|ends?|ended|came|comes|is (on|here|coming|due|late))\b/, /\bcramps\b/, /\btime of (the|my) month\b/, /\bmonthly (visitor|visit|flow|cycle|thing)\b/, /\bmy (flower|red days?|cycle (is|has|starts?|started|days?|week|came))\b/,
  /\bsee(ing)? (my )?(flower|menses|red)\b/, /\bnkan osu\b/, /\bal ?'?ada\b/,
  /\b(can'?t|cannot|cant|can not|no fit|unable to|not able to|not allowed to|not supposed to) (pray|fast)\b(?! (on|at|in|with|well|properly|all)\b).{0,40}\b(this week|right now|now|today|these days|for (a|some|the|\w+) (days?|week)|at the moment|for now|until|till)\b/,
];
/** Whether these words are about excused days, or hint at them. The Worker checks the coach's replies with it too. */
export const aboutExcused = (text: string): boolean => EXCUSED.some((sign) => sign.test(flat(text)));

const LEFT_OUT = '[left out]';
const MASKS: readonly RegExp[] = [
  /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g,                          // email addresses
  /\b(?:https?:\/\/|www\.)\S+/gi,                                    // links
  /\b[a-z0-9-]+\.(?:com|org|net|ng|co|io|me|app|info|uk|link|ly)\b\S*/gi,
  /(?<![\w@])@[a-z0-9_.]{3,}/gi,                                     // @names
  /(?:\+|\b)\d(?:[\s().-]{0,2}\d){8,18}\b/g,                         // phone, card and account numbers
];
// Where one thought ends and the next begins: only the part about excused days goes.
const PARTS = /(?<=[.!?;,\n])\s*|\s+(?=(?:but|and|because|since|cos|coz|cuz|so|when|while|though|although|as|if|unless|except)\b)/i;

/** What may be kept and sent. `text` is empty when nothing is left but private things. */
export function cleaned(text: string): { text: string; private: boolean } {
  let words = text.normalize('NFC').replace(/\p{Cf}/gu, '');
  for (const mask of MASKS) words = words.replace(mask, LEFT_OUT);
  let hid = false;
  if (aboutExcused(words)) {
    hid = true;
    words = words.split(PARTS).filter((part) => part && !aboutExcused(part)).join(' ');
    // It was said across two parts: none of it is safe to send.
    if (aboutExcused(words)) words = '';
  }
  words = words.replace(/[ \t]+/g, ' ').replace(/^(?:\s*(?:but|and|because|since|so|cos|coz|cuz|as|when|while|if)\b)+/i, '').replace(/^[\s,;.!?]+/, '').replace(/[\s,;]+$/, '').trim();
  const nothing = !/[\p{L}\p{N}]/u.test(words.split(LEFT_OUT).join(''));
  return { text: nothing ? '' : words, private: hid };
}
