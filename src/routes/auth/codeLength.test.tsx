import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';

vi.mock('./signInMessages', async (original) => ({
  ...await original<typeof import('./signInMessages')>(), CODE_LENGTH: 8,
}));

it('describes the configured email code length before the member requests one', async () => {
  renderApp('/signin', { auth: { status: 'signed-out', user: null } });
  await screen.findByRole('heading', { name: 'As salaamu alaykum' });
  expect(screen.getByRole('main').textContent).toMatch(/8-digit code/);
});
