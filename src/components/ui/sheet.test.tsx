import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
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
