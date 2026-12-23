import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

// The question loads when it's asked. With no connection its file can't come: say so, and leave the page as it is.
vi.mock('../today/SleptOffSheet', () => { throw new Error('no file'); });
import { SleptOffButton } from './SleptOffButton';

it('says so when the question can’t be opened', async () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><SleptOffButton spaceId="s" userId="u" day="2027-03-09" to="/x" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'I slept off' }));
  expect((await screen.findByRole('alert')).textContent).toBe("We couldn't open that. Check your connection and try again.");
  expect(screen.getByRole('button', { name: 'I slept off' })).toBeTruthy();
});
