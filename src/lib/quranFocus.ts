export type FocusMode = 'verses' | 'pages' | 'minutes';
export type FocusGoal = { mode: FocusMode; amount: number };
export type FocusPosition = { page: number; index: number };
export type FocusSession = {
  id: string; startedAt: number; goal: FocusGoal;
  startPage: number; position: FocusPosition;
  verses: string[]; pages: number[]; fullPages: number[];
};
export type FocusSummary = {
  seconds: number; verses: number; pages: number; khatm_page: number; reached: boolean;
};
export type FocusDraft = { goal: FocusGoal; session?: FocusSession; pending?: FocusSession };

export const goalLimit = (mode: FocusMode) => ({ verses: 6236, pages: 604, minutes: 180 })[mode];
export const focusSeconds = (startedAt: number, now: number) => Math.max(0, Math.floor((now - startedAt) / 1000));

export function focusProgress(session: FocusSession, seconds: number) {
  switch (session.goal.mode) {
    case 'verses': return session.verses.length;
    case 'pages': return session.fullPages.length;
    case 'minutes': return Math.floor(seconds / 60);
  }
}

export function countAyah(session: FocusSession, key: string, finalOnPage: boolean): FocusSession {
  const { page } = session.position;
  return {
    ...session,
    verses: session.verses.includes(key) ? session.verses : [...session.verses, key],
    pages: session.pages.includes(page) ? session.pages : [...session.pages, page],
    fullPages: !finalOnPage || session.fullPages.includes(page) ? session.fullPages : [...session.fullPages, page],
  };
}

export function loadFocusDraft(key: string): FocusDraft {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return JSON.parse(saved) as FocusDraft;
  } catch { /* A browser can block local storage. */ }
  return { goal: { mode: 'verses', amount: 10 } };
}

export function storeFocusDraft(key: string, draft: FocusDraft) {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function formatFocusTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
}
