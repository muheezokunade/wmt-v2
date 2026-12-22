import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { FieldError } from './FieldError';
import { errorId, useFormErrors } from './formErrors';

function Form({ onSubmit }: { onSubmit: () => void }) {
  const { errors, form } = useFormErrors();
  return (
    <form {...form} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <label htmlFor="town">Town</label>
      <input id="town" required aria-describedby="town-hint" />
      <p id="town-hint">Where you live now</p>
      <FieldError id={errorId('town')}>{errors.town}</FieldError>
      <button type="submit">Save</button>
    </form>
  );
}

it('N-08: a field keeps its own description while an error shows, and after it clears', async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  render(<Form onSubmit={onSubmit} />);
  const town = screen.getByLabelText('Town');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Fill this in.')).toBeTruthy();
  expect(town.getAttribute('aria-describedby')).toBe('town-error town-hint');
  expect(town.getAttribute('aria-invalid')).toBe('true');
  await user.type(town, 'Ibadan');
  expect(screen.queryByText('Fill this in.')).toBeNull();
  expect(town.getAttribute('aria-describedby')).toBe('town-hint');
  expect(town.getAttribute('aria-invalid')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSubmit).toHaveBeenCalledOnce();
});
