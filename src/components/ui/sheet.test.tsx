import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Sheet } from './Sheet';

it('Tab in a sheet passes over a button that is switched off, and stays in the sheet', async () => {
  const user = userEvent.setup();
  render(<Sheet title="Place them" onClose={() => {}} closeLabel="Done"><input aria-label="Family" /><button disabled>Place</button></Sheet>);
  screen.getByLabelText('Family').focus();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }));
  await user.tab();
  expect(document.activeElement).toBe(screen.getByLabelText('Family'));
});

// Reviewer, #27, 23 Dec: a sheet is drawn on document.body, so a page column that is a size container can't hold it.
// React events still bubble through a portal, so a tap or a key in the sheet must stop at its edge.
it('is drawn on document.body, and taps and keys in it never reach the page behind', async () => {
  const user = userEvent.setup();
  const pageClick = vi.fn();
  const pageKey = vi.fn();
  const closed = vi.fn();
  const { container } = render(
    <div onClick={pageClick} onKeyDown={pageKey}>
      <Sheet title="Clear what's owed" onClose={closed} closeLabel="Cancel"><button>Inside</button></Sheet>
    </div>,
  );
  const dialog = screen.getByRole('dialog', { name: "Clear what's owed" });
  expect(container.contains(dialog)).toBe(false);
  expect(dialog.parentElement?.parentElement).toBe(document.body);
  await user.click(screen.getByRole('button', { name: 'Inside' }));
  await user.keyboard('a');
  expect(pageClick).not.toHaveBeenCalled();
  expect(pageKey).not.toHaveBeenCalled();
  expect(closed).not.toHaveBeenCalled();
  // A tap outside (on the backdrop) closes it, and still doesn't reach the page.
  await user.click(dialog.parentElement!);
  expect(closed).toHaveBeenCalledTimes(1);
  expect(pageClick).not.toHaveBeenCalled();
  // Escape closes it too.
  screen.getByRole('button', { name: 'Inside' }).focus();
  await user.keyboard('{Escape}');
  expect(closed).toHaveBeenCalledTimes(2);
  expect(pageKey).not.toHaveBeenCalled();
});
