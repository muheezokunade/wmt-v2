import { goalDraftKey, readKept, writeKept } from './goalDrafts';

/**
 * WELCOME-KEEPS (Reviewer, #27, 23 Dec): what someone has chosen or typed on a welcome step and hasn't saved, so neither
 * "Write my own", "Save and finish later" nor a reload loses it. It's kept beside the goal drafts: on this phone only, each
 * member's and each group's apart, and gone when they sign out. A step's part goes once that step is saved.
 */
export type WelcomeDraft = {
  name?: string; gender?: 'brother' | 'sister'; adult?: boolean; zone?: string;
  focus?: string[]; blockers?: string[]; plan?: string[];
  /** FREE-NAME: the name they typed and the one offered for it, so after a reload the next offer starts from what they typed. */
  offer?: { name: string; free: string | null };
};
/** What each step asks for. The rules and the family consent aren't kept: each needs its own tap. */
const STEP_PARTS: Record<number, Array<keyof WelcomeDraft>> = { 1: ['name', 'gender', 'adult', 'zone', 'offer'], 2: ['focus'], 3: ['blockers'], 4: ['plan'] };

const keyFor = (userId: string, spaceId: string) => goalDraftKey(userId, spaceId, 'welcome');

export const keptWelcome = (userId: string | null, spaceId: string): WelcomeDraft =>
  (userId ? (readKept()[keyFor(userId, spaceId)] as WelcomeDraft | undefined) : undefined) ?? {};

export function keepWelcome(userId: string | null, spaceId: string, part: WelcomeDraft): void {
  if (userId) writeKept({ ...readKept(), [keyFor(userId, spaceId)]: { ...keptWelcome(userId, spaceId), ...part } });
}

export function dropWelcomeStep(userId: string | null, spaceId: string, step: number): void {
  if (!userId) return;
  const { [keyFor(userId, spaceId)]: mine, ...rest } = readKept();
  if (!mine) return;
  const left = Object.fromEntries(Object.entries(mine).filter(([part]) => !STEP_PARTS[step]?.includes(part as keyof WelcomeDraft)));
  writeKept(Object.keys(left).length ? { ...rest, [keyFor(userId, spaceId)]: left } : rest);
}
