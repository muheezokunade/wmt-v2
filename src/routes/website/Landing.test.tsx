import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Landing } from './Landing';

vi.mock('react-router-dom', () => {
  throw new Error('The first visit must not load the member router');
});

it('offers native links and a dismissible menu without a router', () => {
  render(<Landing />);
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
  const menu = screen.getByRole('dialog');
  expect(menu.querySelector('a[href="/signin"]')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});
