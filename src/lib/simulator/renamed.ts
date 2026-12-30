/** GOAL-SIM 2: the action's name, when "Apply to my goal" changes its amount. Only words: it reads and writes nothing. */

/** Words that go with a number in an action's name, one and many. */
const MANY: Record<string, string> = { page: 'pages', minute: 'minutes', min: 'mins', hour: 'hours', verse: 'verses', ayah: 'ayat', chapter: 'chapters', lesson: 'lessons', session: 'sessions', step: 'steps', lap: 'laps', mile: 'miles', time: 'times' };
const ONE = Object.fromEntries(Object.entries(MANY).map(([one, many]) => [many, one]));
/** A number after one of these is a place, a time or a name ("Surah 2", "at 10"), not how much. */
const NAMES = /(?:\b(?:at|by|before|after|around|about|until|till|from|to|or|and|of|than|surah|surat|juz|hizb|page|ayah|verse|chapter|lesson|part|book|level|unit|day|week|month|year|phase|stage|number|no)\.?|[#:/-])\s*$/i;
/** After a number: a time, a range or a share ("10 am", "10 to 15", "8 of 10"). */
const NOT_AMOUNT = /^\s*(?:(?:am|pm|a\.m|p\.m|o'?clock|to|or|of|and|out)\b|%|[-–/:.]\s*\d)/i;

/**
 * An action's name after its amount changed in the simulator: "Read 10 pages" becomes "Read 15 pages", so the name and what a
 * tick counts still agree. Only a number that is plainly the old amount changes. Anything less sure leaves their words alone.
 */
export function renamed(title: string, was: number, now: number): string {
  if (was === now) return title;
  const found = [...title.matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?![\d]|[.,]\d)/g)].filter((m) => Number(m[1]!.replace(/,/g, '')) === was);
  const at = found[0];
  // The same number twice: we can't tell which one is the amount.
  if (!at || found.length > 1) return title;
  const before = title.slice(0, at.index), after = title.slice(at.index + at[0].length);
  if (NAMES.test(before) || NOT_AMOUNT.test(after)) return title;
  const money = /[₦$£€]\s*$/.test(before);
  const word = /^(\s?)(\p{L}+)/u.exec(after);
  // "10k", "2nd", "3x": letters on the number are part of it, unless they're what's counted ("20mins").
  const known = word ? word[2]!.toLowerCase() in MANY || word[2]!.toLowerCase() in ONE : false;
  if (!money && (!word || (word[1] === '' && !known))) return title;
  if (money && word?.[1] === '') return title;
  let rest = after;
  if (!money && (was === 1 || now === 1)) {
    const other = (now === 1 ? ONE : MANY)[word![2]!];
    if (!other) return title;
    rest = `${word![1]}${other}${after.slice(word![0].length)}`;
  }
  const plain = at[1]!.length > 3 && !at[1]!.includes(',');
  const said = `${before}${plain ? now : now.toLocaleString('en-GB')}${rest}`;
  return said.length > Math.max(120, title.length) ? title : said;
}
