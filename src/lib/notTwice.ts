/**
 * NOT-TWICE (Claude 7, 23 Dec): on a bad line a save can reach us while its answer is lost on the way back. The app says
 * there's no connection, they tap again, and there would be two. So a save that ended without an answer is remembered,
 * and the next tap for the same thing asks whether it's already there before it saves.
 */

/** No answer at all (0), or one from something in between (502 to 504): it may have been saved. */
export const mayHaveArrived = (status: number) => status === 0 || status >= 500;

/** What was sent and never answered, with anything needed to look for it. Kept until the app closes. */
export function lostSaves<T = true>() {
  const lost = new Map<string, T>();
  return {
    lost: (what: string, how: T = true as T) => void lost.set(what, how),
    unsure: (what: string): T | undefined => lost.get(what),
    settled: (what: string) => void lost.delete(what),
  };
}
