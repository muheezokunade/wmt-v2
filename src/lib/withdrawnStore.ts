// QUESTION-REPORT: the questions an admin has withdrawn, by their words, for shownSurahs() to leave out everywhere (a surah's
// quiz, Practise, Today's five, Family Qur'an night). Kept in memory and filled by useWithdrawnQuestions; empty until the
// phone has read the list once (then every question shows).
let withdrawn: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export const withdrawnTexts = () => withdrawn;
export function setWithdrawnTexts(next: ReadonlySet<string>) {
  if (next.size === withdrawn.size && [...next].every((t) => withdrawn.has(t))) return;
  withdrawn = next;
  for (const listener of listeners) listener();
}
export function onWithdrawnChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
