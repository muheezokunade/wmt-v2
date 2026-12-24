import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileError, uploadFile, useFileLink } from '../../lib/files';
import { bailOutMissItem, missCard, submitMissItem, submitMissItemWhatsapp, type MissItem } from '../../lib/missed';
import { TEST_USER, renderApp } from '../../test/renderApp';
import { forgetNote } from '../../lib/keptNote';

// D-05: handing an item in from the screen, and what it says when that fails. The recorder itself
// needs a microphone, so here it is a button that sends a finished note, as the real one does.
const db = vi.hoisted(() => ({ item: vi.fn() }));
const seconds = vi.hoisted(() => ({ value: 300, asked: [0, 0] }));
vi.mock('../../components/VoiceRecorder', () => ({
  VoiceRecorder: ({ targetSeconds, minSeconds, onSend, audience, sendError }: {
    targetSeconds: number; minSeconds: number; audience?: string; sendError?: string | null;
    onSend: (r: { blob: Blob; seconds: number; type: string }) => Promise<void>;
  }) => {
    seconds.asked = [targetSeconds, minSeconds];
    return <>
      <p>{audience}</p>
      <button type="button" onClick={() => void onSend({ blob: new Blob(['note']), seconds: seconds.value, type: 'audio/ogg' }).catch(() => undefined)}>Send note</button>
      {sendError && <p role="alert">{sendError}</p>}
    </>;
  },
}));
vi.mock('../../lib/files', async (original) => {
  const real = await original<typeof import('../../lib/files')>();
  return { ...real, uploadFile: vi.fn(), useFileLink: vi.fn(real.useFileLink) };
});
vi.mock('../../lib/keptNote', () => ({ forgetNote: vi.fn(async () => undefined), forgetOldNotes: vi.fn(async () => undefined) }));
vi.mock('../../lib/missed', async (original) => ({ ...await original<typeof import('../../lib/missed')>(), submitMissItem: vi.fn(), submitMissItemWhatsapp: vi.fn(), bailOutMissItem: vi.fn() }));
// Only this screen's own read is answered; anything else behaves as in a test with no Supabase.
vi.mock('../../lib/supabase', async (original) => {
  const real = await original<typeof import('../../lib/supabase')>();
  return {
    ...real,
    supabase: () => ({
      from: (table: string) => {
        if (table !== 'miss_items' && table !== 'profiles') return real.supabase().from(table);
        const query = { select: () => query, eq: () => query, in: async () => ({ data: [], error: null }), maybeSingle: db.item };
        return query;
      },
      rpc: (name: string, args: Record<string, unknown>) => real.supabase().rpc(name, args),
    }),
  };
});

const item = (overrides: Partial<MissItem> = {}): MissItem => ({
  id: 'i1', space_id: 'space-wmt', owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-10', kind: 'reflection_note',
  due_at: '2027-03-11T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
  member: { first_name: 'Amina', gender: 'sister' }, ...overrides,
});
function open(data: MissItem) {
  const view = renderApp('/today/item/i1');
  view.queryClient.setQueryData(['miss-item', 'i1'], data);
  return view;
}
const donation = { kind: 'donation', min_seconds: null, amount_kobo: 500000 } as const;

beforeEach(() => {
  vi.mocked(uploadFile).mockResolvedValue({ id: 'file-1' } as Awaited<ReturnType<typeof uploadFile>>);
  vi.mocked(submitMissItem).mockResolvedValue(undefined);
  db.item.mockResolvedValue({ data: null, error: null });
});
afterEach(() => { vi.clearAllMocks(); onlineManager.setOnline(true); });

describe('D-05: sending a voice note', () => {
  it.each([
    ['reflection_note', 300, TEST_USER.id],
    ['buddy_note', 120, 'u2'],
  ] as const)('a %s is asked for at its full length, uploaded as that kind, handed in, and returns to Today', async (kind, length, member) => {
    const user = userEvent.setup();
    seconds.value = length;
    const view = open(item({ kind, min_seconds: length, member_id: member }));
    // The whole Space can play it, so the recorder says so first, and only then is it sent that way.
    expect(await screen.findByText('Everyone in WMT can hear this.')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Send note' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(seconds.asked).toEqual([length, length]);
    expect(uploadFile).toHaveBeenCalledWith({ spaceId: 'space-wmt', kind, blob: expect.any(Blob), seconds: length, visibility: 'space' });
    expect(submitMissItem).toHaveBeenCalledWith('i1', 'file-1');
  });

  it('stays on the page with the recording when the upload or the hand-in fails, then sends on a retry', async () => {
    const user = userEvent.setup();
    const view = open(item());
    vi.mocked(uploadFile).mockRejectedValueOnce(new FileError('network'));
    await user.click(await screen.findByRole('button', { name: 'Send note' }));
    expect((await screen.findAllByRole('alert'))[0]!.textContent).toBe('No connection. Your recording is still here; try again.');
    expect(submitMissItem).not.toHaveBeenCalled();
    vi.mocked(submitMissItem).mockRejectedValueOnce(new Error('file_already_used'));
    await user.click(screen.getByRole('button', { name: 'Send note' }));
    await waitFor(() => expect(screen.getAllByRole('alert')[0]!.textContent).toBe('That file was already sent for another missed day. Please send a new one.'));
    expect(view.router.state.location.pathname).toBe('/today/item/i1');
    await user.click(screen.getByRole('button', { name: 'Send note' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  // TRUE-WORDS (Reviewer, #830, 24 Dec): a fault on our side keeps the recording too, and says so, once, at the recorder.
  it('a fault on our side says the recording is kept, and only at the recorder, not under the coins', async () => {
    const user = userEvent.setup();
    open(item());
    vi.mocked(uploadFile).mockRejectedValueOnce(new FileError('server'));
    await user.click(await screen.findByRole('button', { name: 'Send note' }));
    await waitFor(() => expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['Something went wrong on our side. Your recording is still here; try again.']));
    expect(screen.getByRole('heading', { name: 'Or pay with coins' })).toBeTruthy();
    vi.mocked(submitMissItem).mockRejectedValueOnce(new Error('upstream timed out'));
    await user.click(screen.getByRole('button', { name: 'Send note' }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong on our side. Your recording is still here; try again.');
  });

  it('coins that fail say so once, in their sheet, not at the recorder behind it too', async () => {
    const user = userEvent.setup();
    open(item());
    vi.mocked(bailOutMissItem).mockRejectedValueOnce(new Error('not_enough_coins'));
    await user.click(await screen.findByRole('button', { name: 'Use 100 coins instead' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Use 100 coins instead?' })).getByRole('button', { name: 'Use 100 coins' }));
    await waitFor(() => expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(["You don't have enough coins for that bail-out."]));
  });
});

describe('D-05c: "I sent it on WhatsApp"', () => {
  const waiting = { status: 'submitted', submitted_via: 'whatsapp', submitted_at: '2027-03-11T06:00:00Z' } as const;
  const openWith = (data: MissItem, on = true) => {
    const view = open(data);
    view.queryClient.setQueryData(['miss-notes-whatsapp', 'space-wmt'], on);
    return view;
  };

  it('asks first, sends no file, and then says it waits for an admin', async () => {
    const user = userEvent.setup();
    vi.mocked(submitMissItemWhatsapp).mockResolvedValue(undefined);
    const view = openWith(item());
    await user.click(await screen.findByRole('button', { name: 'I sent it on WhatsApp' }));
    const sheet = screen.getByRole('dialog', { name: 'Sent on WhatsApp?' });
    expect(sheet.textContent).toContain("Confirm you've sent your voice note in the WMT WhatsApp group. An admin will check it.");
    // TICKS-WHILE-CHECKED: nothing waits for the admin.
    expect(sheet.textContent).toContain("This note doesn't pause your ticking while they do");
    expect(submitMissItemWhatsapp).not.toHaveBeenCalled();
    vi.mocked(submitMissItemWhatsapp).mockRejectedValueOnce(new Error('whatsapp_off'));
    await user.click(screen.getByRole('button', { name: "Yes, I've sent it" }));
    expect((await screen.findByRole('alert')).textContent).toContain('turned off here now');
    const { member: _member, ...row } = item(waiting);
    void _member;
    db.item.mockResolvedValue({ data: row, error: null });
    await user.click(screen.getByRole('button', { name: "Yes, I've sent it" }));
    expect(await screen.findByText('Waiting for admin check')).toBeTruthy();
    expect(submitMissItemWhatsapp).toHaveBeenLastCalledWith('i1');
    expect(uploadFile).not.toHaveBeenCalled();
    expect(view.router.state.location.pathname).toBe('/today/item/i1');
    expect(screen.queryByRole('button', { name: 'I sent it on WhatsApp' })).toBeNull();
  });

  it('a tap by mistake: she can still record it here, or use her coins', async () => {
    const user = userEvent.setup();
    const view = openWith(item(waiting));
    expect(await screen.findByRole('heading', { name: 'Or record it here instead' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use 100 coins instead' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Send note' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(submitMissItem).toHaveBeenCalledWith('i1', 'file-1');
  });

  it('isn’t offered when the Space has it off, or for a donation', async () => {
    openWith(item(), false);
    expect(await screen.findByRole('button', { name: 'Send note' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I sent it on WhatsApp' })).toBeNull();
  });

  it('a donation still asks for its proof', async () => {
    openWith(item(donation));
    expect(await screen.findByRole('button', { name: 'Send proof' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I sent it on WhatsApp' })).toBeNull();
  });

  it('never pauses Today while an admin checks it, past the deadline or before it', () => {
    const before = Date.parse('2027-03-11T07:00:00Z');
    const after = Date.parse('2027-03-11T09:00:00Z');
    expect(missCard([item(waiting)], 'Africa/Lagos', before)).toBeNull();
    expect(missCard([item(waiting)], 'Africa/Lagos', after)).toBeNull();
    expect(missCard([item({ ...waiting, held: true })], 'Africa/Lagos', after)).toBeNull();
    expect(missCard([item({ ...waiting, submitted_via: 'app' })], 'Africa/Lagos', after)).toBeNull();
    expect(missCard([item({ ...waiting, status: 'confirmed' })], 'Africa/Lagos', after)).toBeNull();
    // What they still owe does.
    expect(missCard([item(waiting), item({ id: 'i2', kind: 'donation', amount_kobo: 500000 })], 'Africa/Lagos', after)).toMatchObject({ to: '/today/item/i2', blocked: true });
  });
});

describe('hearing the note that was sent', () => {
  const buddyNote = { kind: 'buddy_note', min_seconds: 120, owner_id: 'u2', member_id: TEST_USER.id, file_id: 'f1' } as const;

  it('the member a buddy note is for can play it, and is never asked to record it', async () => {
    const view = open(item({ ...buddyNote, status: 'submitted' }));
    view.queryClient.setQueryData(['file-link', 'f1'], 'https://files.example.test/f1');
    expect(await screen.findByRole('button', { name: 'Play the voice note' })).toBeTruthy();
    expect(screen.getByText('From your buddy')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send note' })).toBeNull();
    expect(screen.queryByText(/An admin will confirm it/)).toBeNull();
  });

  it('before it is sent, says so', async () => {
    open(item({ ...buddyNote, file_id: null }));
    expect(await screen.findByText("Your buddy hasn't sent it yet.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send note' })).toBeNull();
  });

  it('an older, private note says it is private instead of failing', async () => {
    vi.mocked(useFileLink).mockReturnValue({ data: undefined, isPending: false, isFetching: false, error: new FileError('not_allowed') } as unknown as ReturnType<typeof useFileLink>);
    open(item({ ...buddyNote, status: 'confirmed' }));
    expect(await screen.findByText('This voice note is private.')).toBeTruthy();
  });
});

describe('D-05: sending the donation proof', () => {
  const choose = (view: ReturnType<typeof open>) =>
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(['%PDF-'], 'receipt.pdf', { type: 'application/pdf' })] } });

  it('uploads it as a donation proof, hands it in, and returns to Today', async () => {
    const user = userEvent.setup();
    const view = open(item(donation));
    await screen.findByRole('heading', { name: 'Upload the proof' });
    choose(view);
    await user.click(screen.getByRole('button', { name: 'Send proof' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(uploadFile).toHaveBeenCalledWith({ spaceId: 'space-wmt', kind: 'donation_proof', blob: expect.any(File) });
    expect(submitMissItem).toHaveBeenCalledWith('i1', 'file-1');
  });

  it('a failed upload talks about the file, not a recording, and keeps it chosen', async () => {
    const user = userEvent.setup();
    const view = open(item(donation));
    await screen.findByRole('heading', { name: 'Upload the proof' });
    choose(view);
    vi.mocked(uploadFile).mockRejectedValueOnce(new FileError('network'));
    await user.click(screen.getByRole('button', { name: 'Send proof' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No connection. Your file is still here; try again.');
    expect(screen.getByText('receipt.pdf')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send proof' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('D-05: an item that can’t be loaded', () => {
  it('says it may still be due and loads on a retry, instead of saying it was dealt with', async () => {
    const user = userEvent.setup();
    db.item.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    renderApp('/today/item/i1');
    expect((await screen.findByRole('alert')).textContent).toContain('It may still be due.');
    expect(screen.queryByText(/dealt with already/)).toBeNull();
    const { member: _member, ...row } = item();
    void _member;
    db.item.mockResolvedValue({ data: row, error: null });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('You missed a day')).toBeTruthy();
  });

  it('says the same when there is no connection at all', async () => {
    onlineManager.setOnline(false);
    renderApp('/today/item/i1');
    expect((await screen.findByRole('alert')).textContent).toContain('It may still be due.');
  });

  it('still says so when the item really is gone', async () => {
    renderApp('/today/item/i1');
    expect(await screen.findByText(/It may have been dealt with already/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('TEN-MINUTES: a missed day settled another way', () => {
  it.each([
    ['confirmed (WhatsApp checked, or a note an admin heard)', { status: 'confirmed', submitted_via: 'whatsapp' }],
    ['paid with coins', { status: 'bailed_out' }],
    ['cleared by an admin', { status: 'void' }],
  ] as const)('%s: the note kept on this phone for it goes', async (_, settled) => {
    open(item(settled as Partial<MissItem>));
    await waitFor(() => expect(forgetNote).toHaveBeenCalledWith(`${TEST_USER.id} i1`));
  });

  it.each([
    ['still open', {}],
    ['waiting for an admin to check WhatsApp', { status: 'submitted', submitted_via: 'whatsapp', submitted_at: '2027-03-11T06:00:00Z' }],
  ] as const)('%s: the kept note stays', async (_, still) => {
    open(item(still as Partial<MissItem>));
    expect(await screen.findByText('Everyone in WMT can hear this.')).toBeTruthy();
    expect(forgetNote).not.toHaveBeenCalled();
  });
});
