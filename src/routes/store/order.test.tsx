import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it } from 'vitest';
import { StoreContext, type Order, type StoreApi } from '../../lib/store';
import { Component } from './Order';

const delivery = [
  { id: 'p', name: 'Pick up', price_kobo: 0, needs_address: false },
  { id: 'd', name: 'Delivery in Lagos', price_kobo: 300000, needs_address: true },
];
function show(delivery_name: string) {
  const order: Order = { code: 'ONE', status: 'sent', placed_at: '2026-12-21T23:32:00Z', items: [], delivery_name, delivery_kobo: 0, total_kobo: 800000, contribution_kobo: null };
  const api = { order: () => Promise.resolve(order), catalogue: () => Promise.resolve({ open: true, products: [], delivery }) } as unknown as StoreApi;
  render(
    <QueryClientProvider client={new QueryClient()}><StoreContext.Provider value={{ api, base: '/store' }}>
      <MemoryRouter initialEntries={['/store/order/ONE']}><Routes><Route path="/store/order/:code" element={<Component />} /></Routes></MemoryRouter>
    </StoreContext.Provider></QueryClientProvider>,
  );
}

it.each([
  ['Pick up', 'It’s ready to collect', 'Ready'],
  ['Delivery in Lagos', 'It’s on its way', 'On its way'],
  // Taken off the store since: nothing says which it was, so the words fit both.
  ['A way we no longer offer', 'It’s ready', 'Ready'],
])('%s, once sent, says "%s"', async (name, title, step) => {
  show(name);
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
  expect(screen.getByRole('list', { name: 'Where it is' }).querySelector('[aria-current="step"]')?.textContent).toBe(step);
});
