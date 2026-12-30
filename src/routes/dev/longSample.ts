import type { QueryClient } from '@tanstack/react-query';

/**
 * NO-LIMITS: ?words on /dev/community, /dev/family, /dev/today/close and /dev/you puts about 1,200 characters wherever a person
 * writes in their own words; ?words=20000 is the most one box holds. Names, titles and numbers stay as they are.
 */
const asked = new URLSearchParams(window.location.search).get('words');
const PARTS = [
  'This week was hard, and I want to be honest about it. Work ran late three nights in a row, the generator was off twice, and by the time I got home I had nothing left for anyone.',
  'On Tuesday I sat in the car outside the house for ten minutes before going in. I wasn’t angry with anybody. I was only tired, and I didn’t want the children to see it on my face.',
  'What helped was small. I put the phone in the kitchen, made wudu while the water was still warm, and read two pages before sleeping. It wasn’t much, but I did it again the next night.',
];
function longText(): string {
  const most = Number(asked) || 1200;
  let text = '';
  for (let i = 0; text.length < most; i += 1) text += (i ? '\n\n' : '') + PARTS[i % PARTS.length];
  return text.slice(0, most);
}
export const LONG_WORDS = asked === null ? null : longText();

const WORDS = new Set(['body', 'reason', 'note', 'reflection', 'gratitude', 'description', 'message', 'feedback']);
/** The same sample with long words where a person wrote some. */
export function wordy<T>(value: T, key = ''): T {
  if (LONG_WORDS === null || value === null || value === undefined) return value;
  if (typeof value === 'string') return (WORDS.has(key) && value ? LONG_WORDS : value) as T;
  if (Array.isArray(value)) return value.map((x: unknown) => wordy(x, key === 'reasons' ? 'reason' : '')) as T;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, wordy(v as unknown, k)])) as T;
}
export function wordyClient(qc: QueryClient): QueryClient {
  if (LONG_WORDS !== null) for (const q of qc.getQueryCache().getAll()) if (!/coin/.test(String(q.queryKey[0]))) q.setData(wordy(q.state.data));
  return qc;
}
