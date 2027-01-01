import type { AdminMember } from './adminMembers';
import { familyName } from './families';
import { memberChoice, nearlySameName } from './nearNames';

/** What typed letters are matched with, and how the one found is shown. */
export type Findable = { name: string; family?: string };
export type Person = Findable & { id: string; label: () => string };

/** Lower case, without accents, apostrophes or hyphens, so "naimah" finds "Na'imah" and "al noor" finds "Al-Noor". */
const plain = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f'’‘`ʼʿʾ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * FIND-MEMBER: who a few typed letters could mean, best first: names that start with them, then names with them inside or a
 * family that starts with them, then names a letter or two away ("Zainab" also finds "Zaynab"). Every word typed has to
 * fit, so "aisha noor" is Aisha in Noor. Nothing typed finds nobody. The order given is kept within each.
 */
export function findMembers<M extends Findable>(typed: string, members: M[]): M[] {
  const words = plain(typed).split(' ').filter(Boolean);
  if (!words.length) return [];
  const rank = (m: M): number => {
    const name = plain(m.name);
    const family = plain(m.family ?? '');
    const starts = (text: string, word: string) => ` ${text}`.includes(` ${word}`);
    if (starts(name, words.join(' '))) return 1;
    if (words.every((w) => name.includes(w) || starts(family, w))) return words.some((w) => starts(name, w)) ? 1 : 2;
    // From four letters: shorter ones are a letter or two away from too many names.
    if (words.every((w) => name.includes(w) || starts(family, w) || (w.length >= 4 && nearlySameName(name, w)))) return 3;
    return 0;
  };
  const ranked = members.map((m) => ({ m, at: rank(m) })).filter((x) => x.at > 0);
  return ranked.sort((a, b) => a.at - b.at).map((x) => x.m);
}

/** A member to find: by name or family, shown with what tells two alike apart, and any words of the list's own after. */
export const toFind = (m: AdminMember, all: AdminMember[], after = ''): Person => ({
  id: m.user_id,
  name: m.first_name ?? 'A member',
  family: m.family_name ? familyName(m.family_name) : m.solo ? 'solo' : 'no family',
  label: () => memberChoice(m, all) + after,
});
