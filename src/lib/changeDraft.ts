import type { Action } from './goals';
import type { ChangeKind } from './actionRequests';
import { readKept, writeKept } from './goalDrafts';

/**
 * REQUEST-KEPT (Reviewer, #830, 24 Dec): what someone typed on "Request a change" and hasn't sent, so Back or a reload
 * never loses it. On this phone only, each member's, group's and action's apart, in the same place as goal drafts, so
 * signing out clears it too. It goes when the request is sent. A photo isn't kept: it's chosen again.
 */
type Kept = { change: { kind: ChangeKind; draft: Action | null; reason: string; from: string } };
export type ChangeDraft = { kind: ChangeKind; draft: Action | null; reason: string };

export const changeDraftKey = (userId: string, spaceId: string, taskId: string) => `${userId}|${spaceId}|change:${taskId}`;
/** The action as it was when they began. Changed since (approved, or changed in the window), what was kept is let go. */
const asItWas = (action: Action) => JSON.stringify(action);

export function keptChange(key: string, action: Action): ChangeDraft | null {
  const all = readKept();
  const kept = (all[key] as Partial<Kept> | undefined)?.change;
  if (!kept || (kept.kind !== 'edit' && kept.kind !== 'delete') || typeof kept.reason !== 'string') return null;
  if (kept.from !== asItWas(action)) {
    dropChange(key);
    return null;
  }
  return { kind: kept.kind, draft: kept.draft ?? null, reason: kept.reason };
}

export function keepChange(key: string, action: Action, change: ChangeDraft): void {
  const all = readKept();
  // Nothing typed yet is nothing to keep, whichever of the two is chosen.
  if (!change.draft && !change.reason.trim()) {
    if (key in all) dropChange(key);
    return;
  }
  writeKept({ ...all, [key]: { change: { ...change, from: asItWas(action) } } satisfies Kept });
}

export function dropChange(key: string): void {
  const { [key]: gone, ...rest } = readKept();
  if (gone) writeKept(rest);
}
