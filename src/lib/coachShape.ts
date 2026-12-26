/**
 * COACH: the shape of everything the coach may say. The Worker (workers/coach) sends this and nothing else. It never holds a
 * target, a date or a MUST: those are the app's and the member's. (No imports: the Worker is built from this file too.)
 */
type Schedule = 'daily' | 'weekdays' | 'days';
type Anchor = 'any_time' | 'morning' | 'after_fajr' | 'after_zuhr' | 'after_asr' | 'after_maghrib' | 'after_isha' | 'evening' | 'at_time';
export type CoachAction = { title: string; reason: string; schedule: Schedule; days: number[] | null; anchor: Anchor; at_time: string | null };
/** `why` is made of the member's own words, or empty. */
export type CoachPlan = { goal: string; why: string; pillar: 'faith' | 'health' | 'learning' | 'work'; actions: CoachAction[] };
/** Why the coach leaves something to a person. The words the member reads are ours, in lib/coachWords.ts. */
export type CoachSubject = 'religion' | 'health' | 'law' | 'money' | 'other';
export type CoachReply =
  | { kind: 'ask'; say: string; choices: string[] }
  | { kind: 'plan'; say: string; plan: CoachPlan }
  /** COACH-BACK: the end of "Back on track". One step, for the member's own next day (`on`, from the database, never the model). */
  | { kind: 'step'; say: string; step: CoachAction; on: string }
  /** COACH-BACK: a few kind words and no step: somebody has died, or they're still ill. */
  | { kind: 'rest'; say: string }
  /** `refused`: Anthropic's own safety check wouldn't answer. The member also reads who to contact, in case they aren't safe. */
  | { kind: 'refer'; about: CoachSubject | 'refused' }
  /** All they typed was private (excused days): none of it was kept or sent. Never stored. */
  | { kind: 'private' }
  /** Nothing in it we could read, such as "." or an emoji. Never stored or sent. */
  | { kind: 'unread' }
  /** The model answered twice and our check refused both. Our own line moves them on. */
  | { kind: 'stuck' }
  /** They said they're under 18: the chat ends, and their agreement with it. */
  | { kind: 'minor' }
  | { kind: 'distress' };

/** The areas a member can pick, as the start of WMT names them (coachPlan.test.ts keeps the two the same). */
export const AREAS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'salah', label: 'Pray on time' }, { id: 'quran', label: "Qur'an" }, { id: 'fitness', label: 'Fitness' }, { id: 'study', label: 'Study' },
  { id: 'career', label: 'Career' }, { id: 'business', label: 'Business' }, { id: 'finances', label: 'Finances' }, { id: 'family', label: 'Family' },
  { id: 'sleep', label: 'Sleep' }, { id: 'character', label: 'Character' },
];

export const MOST_ACTIONS = 5;
/** COACH-CHANGE: what stands where a plan's goal would, in a chat about a goal they already have. The app shows the goal's own title. */
export const NEW_ACTIONS = 'New actions';
/** COACH-BACK: the same, in "Back on track". Never shown. */
export const ONE_STEP = 'One small step';
/** The longest message a member can send. */
export const LONGEST = 600;
