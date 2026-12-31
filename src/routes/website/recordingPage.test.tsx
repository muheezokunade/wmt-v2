import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecordingView } from './RecordingPage';
import { sampleEvent } from '../dev/eventsFixture';
import { checkFeedback, emptyFeedback, eventSummary, recordingEmbed, rememberRecording, rememberedRecording, submitEventFeedback, type FeedbackForm } from '../../lib/events';
import { APP_ORIGIN, whereItOpens } from '../../lib/mainAddress';

/** EVENT-RECORDING (Muheez, 31 Dec): the questions first, then the recording with the way to join. Made-up people only. */
const URL_ = 'https://youtu.be/AAAAAAAAAAA';
const event = { ...sampleEvent, ended: true, status: 'past' as const, has_recording: true };
const page = (send = vi.fn((form: FeedbackForm) => Promise.resolve({ recording_url: form ? URL_ : '' })), start: Parameters<typeof RecordingView>[0]['start'] = null) => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><RecordingView event={event} send={send} start={start} /></MemoryRouter></QueryClientProvider>);
  return send;
};
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const type = (name: string | RegExp, value: string) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open the recording' }));
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; });
afterEach(cleanup);

describe('the recording page', () => {
  it('has no player and no link to the recording before the answers', () => {
    page();
    expect(document.querySelector('iframe')).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/youtu/);
    expect(screen.queryByRole('group', { name: 'How was it?' })).toBeNull();
  });
  it('says what is missing and sends nothing', () => {
    const send = page();
    open();
    expect(screen.getByText('Tell us if you were there.')).toBeTruthy();
    expect(screen.getByText('Add your first name.')).toBeTruthy();
    expect(document.activeElement?.id).toBe('feedback-there');
    pick('I was there');
    open();
    expect(screen.getByText('Tell us how it was.')).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
  it('opens the recording for someone who wants to join, with the way in, and remembers it here', async () => {
    const send = page();
    pick('I was there'); pick('Loved it'); pick('Not yet, but I want to');
    type(/taking with you/, 'Start small.'); type('First name', ' Aisha '); type('Email', 'aisha@example.com');
    open();
    await waitFor(() => expect(document.querySelector('iframe')?.src).toBe('https://www.youtube-nocookie.com/embed/AAAAAAAAAAA?rel=0&playsinline=1'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Here you go, Aisha');
    expect(screen.getByRole('link', { name: /Join WMT 2027/ }).getAttribute('href')).toBe('/join/2027');
    expect(send).toHaveBeenCalledTimes(1);
    expect(rememberedRecording(event.key)).toEqual({ url: URL_, name: 'Aisha', wmt: 'want' });
  });
  it('has the summary to read beside the recording, only for an event that has one', () => {
    page();
    expect(screen.queryByRole('link', { name: 'Read the summary (PDF)' })).toBeNull();
    cleanup();
    page(undefined, { url: URL_, name: 'Umar', wmt: 'want' });
    const file = screen.getByRole('link', { name: 'Read the summary (PDF)' }).getAttribute('href');
    expect(readFileSync('public' + file).subarray(0, 5).toString()).toBe('%PDF-');
    expect(eventSummary('another-event')).toBeNull();
    expect(eventSummary('constructor')).toBeNull();
  });
  it('sends a member to the app, not to Join', () => {
    page(undefined, { url: URL_, name: 'Umar', wmt: 'in' });
    expect(screen.getByRole('link', { name: 'Open WMT' }).getAttribute('href')).toBe(APP_ORIGIN + '/goals');
    expect(screen.queryByRole('link', { name: 'Join WMT 2027' })).toBeNull();
  });
  it('keeps the answers when sending fails', async () => {
    page(vi.fn(async () => { throw new Error('registration_unavailable'); }));
    pick('I missed it'); pick('Not right now'); type('First name', 'Aisha'); type('Email', 'aisha@example.com');
    open();
    expect((await screen.findByRole('alert')).textContent).toMatch(/couldn’t send your answers/);
    expect((screen.getByRole('textbox', { name: 'First name' }) as HTMLInputElement).value).toBe('Aisha');
  });
});

describe('what is sent and kept', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('leaves out what was said about the night when they missed it', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://register.example.test');
    const send = vi.fn<typeof fetch>(async () => Response.json({ recording_url: URL_ }));
    await submitEventFeedback(event.key, { there: 'no', rating: '4', takeaway: 'x', better: 'y', wmt: 'not_now', firstName: 'A  B', email: ' A@Example.com ' }, send);
    expect(send.mock.calls[0]?.[0]).toBe('https://register.example.test/v1/events/feedback');
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({ event: event.key, firstName: 'A B', email: 'a@example.com', wasThere: false, rating: null, takeaway: '', better: '', wmt: 'not_now' });
  });
  it('asks for a rating only from people who were there', () => {
    expect(checkFeedback({ ...emptyFeedback, there: 'no' }).rating).toBeUndefined();
    expect(checkFeedback({ ...emptyFeedback, there: 'yes' }).rating).toBeTruthy();
  });
  it('plays YouTube links only', () => {
    for (const link of [URL_, 'https://www.youtube.com/watch?v=AAAAAAAAAAA&t=3', 'https://youtube.com/live/AAAAAAAAAAA']) expect(recordingEmbed(link)).toContain('/embed/AAAAAAAAAAA?');
    for (const link of ['http://youtu.be/AAAAAAAAAAA', 'https://youtube.com.example.test/watch?v=AAAAAAAAAAA', 'javascript:alert(1)', 'https://youtu.be/"><script>', '']) expect(recordingEmbed(link)).toBeNull();
  });
  it('says there is no recording when the server says so', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://register.example.test');
    for (const status of [404, 409]) {
      await expect(submitEventFeedback(event.key, { ...emptyFeedback, there: 'no' }, vi.fn<typeof fetch>(async () => Response.json({}, { status })))).rejects.toThrow('no_recording');
    }
  });
  it('forgets a kept link that is not one', () => {
    rememberRecording(event.key, { url: 'https://example.test/x', name: 'A', wmt: 'in' });
    expect(rememberedRecording(event.key)).toBeNull();
  });
  it('opens on the main address', () => {
    expect(whereItOpens(new URL('https://wemovetomorrow.com/events/goal-setting-night-2027/recording'))).toBeNull();
    expect(whereItOpens(new URL('https://wemovetomorrow.com/events/a/b'))).not.toBeNull();
  });
});
