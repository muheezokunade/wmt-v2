import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});
afterEach(() => rpc.mockReset());

const storeAdmin = (open: boolean) => ({
  open, buyers: false, orders: [], delivery: [], products: [],
  contributed: { quarters: [], undecided: 0, total_kobo: 0 },
});
function answers(open: boolean) {
  rpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'store_admin' ? storeAdmin(open) : null, error: null }));
}
const visit = () => renderApp('/admin/store', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });

describe('/admin/store while the merch store is switched off (Reviewer, 18 Dec)', () => {
  it('says so plainly and offers nothing the database would refuse', async () => {
    answers(false);
    visit();
    expect(await screen.findByText('The store is switched off. Muheez turns it on when it’s ready.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /add a product/i })).toBeNull();
    expect(screen.queryByText(/no products yet/i)).toBeNull();
    expect(screen.queryByRole('heading', { name: /orders to do|products|delivery/i })).toBeNull();
    expect(document.querySelector('form, input, select, textarea')).toBeNull();
  });

  it('switched on, the store’s admin page is all there', async () => {
    answers(true);
    visit();
    expect(await screen.findByRole('button', { name: /add a product/i })).toBeTruthy();
    expect(screen.queryByText(/switched off/i)).toBeNull();
  });
});
