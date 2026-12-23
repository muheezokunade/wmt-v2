import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { AccountDeleting } from './Gate';

it('G-10: says the account is closed and will be deleted, with no day the nightly job might not keep', () => {
  const { container } = render(<MemoryRouter><AccountDeleting /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Your account is closed' })).toBeTruthy();
  expect(container.textContent).toContain("we'll delete it for good");
  expect(container.textContent).not.toMatch(/within|a day|being deleted/);
});
