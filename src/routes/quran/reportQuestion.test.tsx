// QUESTION-REPORT (Reviewer #830 09:32): "Something wrong with this question?" under every answered question.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownSurah } from '../../lib/knowASurah';
import type { readerContent } from '../../lib/quranReader';
import { PractiseQuiz } from './KnowASurah';
import { practiseItems } from '../../lib/practise';
import { ReportSendContext } from './ReportQuestion';

afterEach(cleanup);
const load = vi.fn(async <T,>() => ({ page: 601, juz: 30, verses: [] }) as T) as unknown as typeof readerContent;
const shown = (send: React.ContextType<typeof ReportSendContext>) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <ReportSendContext.Provider value={send}><PractiseQuiz items={practiseItems('103')} title="Al-‘Asr" load={load} /></ReportSendContext.Provider>
</MemoryRouter></QueryClientProvider>);

describe('QUESTION-REPORT: the sheet', () => {
  it('only once a question is answered; a choice before Send; the note goes with it; then thank you', async () => {
    const send = vi.fn(async () => 'sent' as const);
    const user = userEvent.setup();
    shown(send);
    expect(screen.queryByRole('button', { name: 'Something wrong with this question?' })).toBeNull();
    const q = practiseItems('103')[0]!.q;
    await user.click(screen.getByRole('button', { name: q.answer }));
    await user.click(screen.getByRole('button', { name: 'Something wrong with this question?' }));
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('radio', { name: 'The question isn’t clear' }));
    await user.type(screen.getByRole('textbox', { name: 'A note, if you like' }), 'Two answers could fit');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(send).toHaveBeenCalledWith('', 103, q, 'unclear', 'Two answers could fit');
    expect(await screen.findByText('Thank you. We’ll look at it.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    // The quiz carries on where it was.
    expect(screen.getByRole('button', { name: /Next question/ })).toBeTruthy();
  });

  it('one open report a question: "You\'ve told us about this one. Thank you."', async () => {
    const user = userEvent.setup();
    shown(vi.fn(async () => 'already' as const));
    await user.click(screen.getByRole('button', { name: knownSurah(103)!.questions[0]!.answer }));
    await user.click(screen.getByRole('button', { name: 'Something wrong with this question?' }));
    await user.click(screen.getByRole('radio', { name: 'The answer is wrong' }));
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('You’ve told us about this one. Thank you.')).toBeTruthy();
  });

  it('after 20 in a day: "That\'s 20 reports today. Thank you. You can send more tomorrow." (c840, 2)', async () => {
    const user = userEvent.setup();
    shown(vi.fn(async () => 'limit' as const));
    await user.click(screen.getByRole('button', { name: knownSurah(103)!.questions[0]!.answer }));
    await user.click(screen.getByRole('button', { name: 'Something wrong with this question?' }));
    await user.click(screen.getByRole('radio', { name: 'Something else' }));
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('That’s 20 reports today. Thank you. You can send more tomorrow.')).toBeTruthy();
  });

  it('when it can\'t send: says so, and Send can be pressed again', async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('sent');
    shown(send);
    await user.click(screen.getByRole('button', { name: knownSurah(103)!.questions[0]!.answer }));
    await user.click(screen.getByRole('button', { name: 'Something wrong with this question?' }));
    await user.click(screen.getByRole('radio', { name: 'Something else' }));
    await user.type(screen.getByRole('textbox', { name: 'A note, if you like' }), 'Kept');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('That didn’t send. Your words are still here. Try again.')).toBeTruthy();
    // Their choice and note are still there (Reviewer 14:31).
    expect(screen.getByRole('radio', { name: 'Something else' }).getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('textbox', { name: 'A note, if you like' }) as HTMLTextAreaElement).value).toBe('Kept');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Thank you. We’ll look at it.')).toBeTruthy();
  });
});
