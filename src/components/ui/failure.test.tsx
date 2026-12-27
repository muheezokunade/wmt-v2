// FAILURE-FOCUS (Reviewer, 24 Dec): a message that something couldn't be saved or sent takes the keyboard's place, so it's said
// and Tab carries on from it.
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Failure } from './Failure';

function Form({ fail }: { fail: () => string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <input aria-label="Title" />
      {/* A browser drops the focus of a button that's disabled while it works (jsdom doesn't, so it's done here). */}
      <button type="button" disabled={busy} onClick={(e) => { setError(''); setBusy(true); e.currentTarget.blur(); setTimeout(() => { setBusy(false); setError(fail()); }); }}>Save</button>
      {error && <Failure>{error}</Failure>}
      <button type="button">After</button>
    </>
  );
}

it('takes the focus when it appears, is said as an alert, and Tab carries on from it', async () => {
  const user = userEvent.setup();
  render(<Form fail={() => 'Couldn’t save. Try again.'} />);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Couldn’t save. Try again.');
  expect(document.activeElement).toBe(alert);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));
});

it('takes it again when it fails a second time', async () => {
  const user = userEvent.setup();
  let n = 0;
  render(<Form fail={() => (n++ ? 'Still no connection.' : 'No connection.')} />);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('No connection.');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const again = await screen.findByText('Still no connection.');
  expect(document.activeElement).toBe(again);
});

it('words with a button inside take the focus, and the button is the next Tab', async () => {
  const user = userEvent.setup();
  render(<Failure>No connection. <button type="button">Try again</button></Failure>);
  expect(document.activeElement).toBe(screen.getByRole('alert'));
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try again' }));
});

it('where the screen already put the keyboard on purpose (a refused Save, on the wrong field), it stays there', () => {
  const { rerender } = render(<input aria-label="Title" />);
  screen.getByRole('textbox', { name: 'Title' }).focus();
  rerender(<><input aria-label="Title" /><Failure as="div"><ul><li>Give it a title.</li></ul></Failure></>);
  expect(screen.getByRole('alert').tagName).toBe('DIV');
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Title' }));
});

it('is brought into view only as far as needed, not by the browser’s own scroll on focus', async () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  (document.activeElement as HTMLElement | null)?.blur?.();
  render(<Failure>Not sent.</Failure>);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
  focus.mockRestore();
});
