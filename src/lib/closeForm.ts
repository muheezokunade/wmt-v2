import { draftShare, type Answer, type JournalEntry, type Mood, type ShareTarget } from './journal';

/**
 * SECOND-CLOSE (#1064): what's on the Close your day form, and what the member did to it. Opened a second time, it shows what
 * they already wrote, and a second close changes only what they changed. The database keeps the rest (`changed`, and `seen`:
 * the versions of the saved entry this form has shown).
 */
export type CloseForm = {
  mood: Mood | null;
  gratitude: string;
  reflection: string;
  share: ShareTarget[];
  /** The note that's already with the entry, waiting or saved. */
  voice: string | null;
  /** The question the reflection answered. */
  prompt: string | null;
  changed: Answer[];
  seen: string[];
  /** Something typed or tapped since the last close: worth keeping as a draft. */
  edited: boolean;
};

export type SavedEntry = {
  client_id: string;
  mood: Mood | null;
  gratitude: string | null;
  reflection: string | null;
  voice_file_id: string | null;
  prompt: string | null;
  share_with: ShareTarget[];
};

export const EMPTY_FORM: CloseForm = {
  mood: null, gratitude: '', reflection: '', share: [], voice: null, prompt: null, changed: [], seen: [], edited: false,
};

const blank = (value: unknown) => (typeof value === 'string' ? !value.trim() : value === null || value === undefined);
const WORDS = ['mood', 'gratitude', 'reflection'] as const;

/** An entry kept before this said nothing about what was changed: every answer in it was the member's. */
function changedIn(entry: Partial<JournalEntry>): Answer[] {
  if (entry.changed) return entry.changed;
  const answers: Answer[] = WORDS.filter((a) => !blank(entry[a]));
  if (draftShare(entry).length) answers.push('share_with');
  if (entry.voice_file_id) answers.push('voice_file_id');
  return answers;
}

export type FormStep =
  /** The day's form opens: words typed and not closed yet, or else the entry still waiting on the phone. */
  | { do: 'open'; draft: Partial<JournalEntry> | null; waiting: JournalEntry | null }
  /** The saved entry came: it fills what the member hasn't changed. */
  | { do: 'saved'; entry: SavedEntry }
  | { do: 'edit'; to: Partial<Pick<CloseForm, 'mood' | 'gratitude' | 'reflection' | 'share'>> }
  | { do: 'queued'; id: string }
  | { do: 'dropVoice' };

export function closeForm(form: CloseForm, step: FormStep): CloseForm {
  switch (step.do) {
    case 'open': {
      const { draft, waiting } = step;
      const typed = draft && changedIn(draft).length > 0 ? draft : null;
      const from = typed ?? waiting;
      const seen = [...new Set([...(from?.seen ?? []), ...(waiting?.seen ?? []), ...(waiting ? [waiting.client_id] : [])])];
      const voice = waiting?.voice_file_id ?? null;
      if (!from) {
        // Nothing here for this day. What another day's saved entry had put in the boxes goes; what they typed themself stays.
        const own = <T,>(answer: Answer, value: T, empty: T) => (form.changed.includes(answer) ? value : empty);
        return {
          ...EMPTY_FORM, changed: form.changed, edited: form.edited, mood: own('mood', form.mood, null), gratitude: own('gratitude', form.gratitude, ''),
          reflection: own('reflection', form.reflection, ''), share: own('share_with', form.share, []),
        };
      }
      return {
        mood: from.mood ?? null, gratitude: from.gratitude ?? '', reflection: from.reflection ?? '', share: draftShare(from),
        voice, prompt: from.prompt ?? waiting?.prompt ?? null, seen, edited: typed !== null,
        changed: [...changedIn(from).filter((a) => a !== 'voice_file_id'), ...(waiting && voice && changedIn(waiting).includes('voice_file_id') ? ['voice_file_id' as const] : [])],
      };
    }
    case 'saved': {
      const { entry } = step;
      const known = form.seen.includes(entry.client_id);
      // Rubbed out before this version was on the screen: they hadn't seen what they'd be clearing, so it's shown.
      const kept = form.changed.filter((a) => known || !(WORDS as readonly Answer[]).includes(a) || !blank(form[a as (typeof WORDS)[number]]));
      const mine = (answer: Answer) => kept.includes(answer);
      return {
        ...form,
        changed: kept,
        seen: known ? form.seen : [...form.seen, entry.client_id],
        mood: mine('mood') ? form.mood : entry.mood,
        gratitude: mine('gratitude') ? form.gratitude : (entry.gratitude ?? ''),
        reflection: mine('reflection') ? form.reflection : (entry.reflection ?? ''),
        share: mine('share_with') ? form.share : draftShare({ share_with: entry.share_with }),
        voice: mine('voice_file_id') ? form.voice : entry.voice_file_id,
        prompt: mine('reflection') ? form.prompt : entry.prompt,
      };
    }
    case 'edit': {
      const answers = (Object.keys(step.to) as Array<keyof typeof step.to>).map((k): Answer => (k === 'share' ? 'share_with' : k));
      return { ...form, ...step.to, edited: true, changed: [...new Set([...form.changed, ...answers])] };
    }
    case 'queued':
      return { ...form, edited: false, seen: [...new Set([...form.seen, step.id])] };
    case 'dropVoice':
      return { ...form, voice: null, changed: form.changed.filter((a) => a !== 'voice_file_id') };
  }
}
