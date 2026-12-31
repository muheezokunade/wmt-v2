// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LongText } from './LongText';
import { Fold } from './ui/Fold';

afterEach(cleanup);
const OVER = /^This holds up to 20,000 characters\. Yours is 1 over/;

describe('NO-LIMITS: a box for a person’s own words', () => {
  it('has no limit or counter, and past the ceiling it says so, keeps every word and stops its form', () => {
    const send = vi.fn((e: Event) => e.preventDefault());
    render(<form aria-label="f"><LongText aria-label="Note" name="note" defaultValue="Hello" aria-describedby="help" /></form>);
    const box = screen.getByLabelText<HTMLTextAreaElement>('Note');
    const form = screen.getByRole<HTMLFormElement>('form');
    form.addEventListener('submit', send);
    expect(box.hasAttribute('maxlength')).toBe(false);
    fireEvent.change(box, { target: { value: 'a'.repeat(20_000) } });
    expect(screen.queryByText(/characters/)).toBeNull();
    expect(form.checkValidity()).toBe(true);
    fireEvent.change(box, { target: { value: 'a'.repeat(20_001) } });
    const said = screen.getByText(OVER);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(box.getAttribute('aria-describedby')).toBe(`${said.parentElement!.id} help`);
    expect(box.value).toHaveLength(20_001);
    form.requestSubmit();
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: 'fits' } });
    expect(screen.queryByText(OVER)).toBeNull();
    expect(box.getAttribute('aria-describedby')).toBe('help');
    form.requestSubmit();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('no writing box in the app has a small limit again', () => {
    // The short things that stay: the coach's line, an address, where to bring a reward, and the website's feedback form, which
    // anybody can send without signing in (EVENT-RECORDING).
    const stay = ['CoachReport.tsx', 'Bag.tsx', 'shop/Shop.tsx', 'website/RecordingPage.tsx'];
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && !stay.some((x) => f.endsWith(x)) || f.endsWith('admin/Shop.tsx'));
    const limited = files.filter((f) => /<(?:textarea|LongText)\b(?:(?!\/>)[\s\S])*?maxLength/.test(readFileSync(join('src', f), 'utf8')));
    expect(files.length).toBeGreaterThan(100);
    expect(limited).toEqual([]);
  });
});

describe('NO-LIMITS: long words fold like the feed’s', () => {
  const height = (scroll: number) => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scroll);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(120);
  };
  afterEach(() => vi.restoreAllMocks());
  it('opens the rest in place', async () => {
    height(900);
    render(<p><Fold>Long words</Fold></p>);
    await userEvent.click(screen.getByRole('button', { name: '… see more' }));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Long words').hasAttribute('data-clamped')).toBe(false);
  });
  it('shows no button when all of it fits, and one when longer words arrive', () => {
    height(120);
    const view = render(<Fold>Short</Fold>);
    expect(screen.queryByRole('button')).toBeNull();
    height(900);
    view.rerender(<Fold>Much longer now</Fold>);
    expect(screen.getByRole('button', { name: '… see more' })).toBeTruthy();
  });
});
