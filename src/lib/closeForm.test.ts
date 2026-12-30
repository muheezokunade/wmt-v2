// SECOND-CLOSE (#1064): what a form opened again shows, and what a second close says was changed.
import { describe, expect, it } from 'vitest';
import { EMPTY_FORM, closeForm, type CloseForm, type FormStep, type SavedEntry } from './closeForm';
import type { JournalEntry } from './journal';

const run = (...steps: FormStep[]) => steps.reduce(closeForm, EMPTY_FORM);
const open = (draft: Partial<JournalEntry> | null = null, waiting: JournalEntry | null = null): FormStep => ({ do: 'open', draft, waiting });
const SAVED: SavedEntry = { client_id: 's1', mood: 4, gratitude: 'Rain', reflection: 'Words', voice_file_id: 'v1', prompt: 'P1', share_with: ['buddy'] };
const saved = (more: Partial<SavedEntry> = {}): FormStep => ({ do: 'saved', entry: { ...SAVED, ...more } });
const edit = (to: Extract<FormStep, { do: 'edit' }>['to']): FormStep => ({ do: 'edit', to });
const WAITING: JournalEntry = {
  space_id: 's', day: '2027-03-10', client_id: 'w1', mood: 2, gratitude: 'Bread', reflection: '', voice_file_id: 'v9', prompt: 'P9', share_with: ['family'],
  changed: ['mood', 'gratitude', 'voice_file_id', 'share_with'], seen: ['s0'],
};
const answers = ({ mood, gratitude, reflection, share, voice }: CloseForm) => [mood, gratitude, reflection, share.join('+'), voice];

describe('what the form shows', () => {
  it('the saved entry, with nothing changed and nothing to keep as a draft', () => {
    const form = run(open(), saved());
    expect(answers(form)).toEqual([4, 'Rain', 'Words', 'buddy', 'v1']);
    expect(form).toMatchObject({ prompt: 'P1', changed: [], seen: ['s1'], edited: false });
  });

  it('what they typed before the saved entry came stays; the rest fills in', () => {
    const form = run(open(), edit({ gratitude: 'Sleep' }), saved());
    expect(answers(form)).toEqual([4, 'Sleep', 'Words', 'buddy', 'v1']);
    expect(form.changed).toEqual(['gratitude']);
  });

  it('typed and rubbed out before it came: they never saw the saved words, so those are shown', () => {
    const form = run(open(), edit({ gratitude: 'S' }), edit({ gratitude: '' }), saved());
    expect(form).toMatchObject({ gratitude: 'Rain', changed: [] });
  });

  it('cleared on purpose stays cleared when the same version is read again; a newer one from another phone is shown', () => {
    const cleared = run(open(), saved(), edit({ gratitude: '' }), saved());
    expect(cleared).toMatchObject({ gratitude: '', changed: ['gratitude'], seen: ['s1'] });
    expect(closeForm(cleared, saved({ client_id: 's2', gratitude: 'Newer', mood: 5 }))).toMatchObject({ gratitude: 'Newer', mood: 5, changed: [], seen: ['s1', 's2'] });
  });

  it('the entry waiting on the phone comes before the saved one, with what was changed in it and what it had seen', () => {
    const form = run(open(null, WAITING), saved());
    expect(answers(form)).toEqual([2, 'Bread', 'Words', 'family', 'v9']);
    expect(form.changed).toEqual(['mood', 'gratitude', 'share_with', 'voice_file_id']);
    expect(form.seen).toEqual(['s0', 'w1', 's1']);
    expect(form.edited).toBe(false);
  });

  it('words typed and not closed come first of all, and the waiting note still shows', () => {
    const form = run(open({ day: '2027-03-10', mood: 2, gratitude: 'Bread and tea', reflection: '', share_with: ['family'], changed: ['mood', 'gratitude', 'share_with'], seen: ['s0', 'w1'] }, WAITING));
    expect(answers(form)).toEqual([2, 'Bread and tea', '', 'family', 'v9']);
    expect(form).toMatchObject({ edited: true, prompt: 'P9' });
  });

  it('a draft or an entry kept by the app from before this: every answer in it is theirs, and a blank draft is no draft', () => {
    expect(run(open({ day: '2027-03-10', mood: null, gratitude: 'Tea', reflection: '', share_with: [] }), saved())).toMatchObject({ gratitude: 'Tea', reflection: 'Words', changed: ['gratitude'] });
    const old: JournalEntry = { ...WAITING, changed: undefined, seen: undefined };
    expect(run(open({ day: '2027-03-10', mood: null, gratitude: '', reflection: '', share_with: [] }, old))).toMatchObject({ gratitude: 'Bread', changed: ['mood', 'gratitude', 'share_with', 'voice_file_id'], edited: false });
  });

  it('midnight with the page open: yesterday’s saved answers don’t become today’s; what was typed stays', () => {
    const form = run(open(), saved(), edit({ mood: 1 }), open());
    expect(answers(form)).toEqual([1, '', '', '', null]);
    expect(form).toMatchObject({ changed: ['mood'], seen: [], prompt: null });
  });
});

describe('after a close', () => {
  it('nothing is left to keep as a draft, and this version counts as seen', () => {
    expect(run(open(), edit({ mood: 1 }), { do: 'queued', id: 'c1' })).toMatchObject({ edited: false, seen: ['c1'], changed: ['mood'] });
  });
  it('a note the server refused is let go', () => {
    expect(run(open(null, WAITING), { do: 'dropVoice' })).toMatchObject({ voice: null, changed: ['mood', 'gratitude', 'share_with'] });
  });
});
