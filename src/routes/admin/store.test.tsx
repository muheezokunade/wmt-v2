import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
function answers(open: boolean, more: object = {}) {
  rpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'store_admin' ? { ...storeAdmin(open), ...more } : null, error: null }));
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

describe('UX-ADMIN: orders and stock (N-126)', () => {
  const order = (code: string, status: string, delivery_name: string, buyer: object | null) => ({
    id: code, code, status, placed_at: '2026-12-21T23:32:00Z', items: [{ name: 'Sample tote', detail: 'Ivory', quantity: 2, price_kobo: 800000 }],
    delivery_name, delivery_kobo: 0, total_kobo: 1600000, contribution_kobo: null, note: null, buyer,
  });
  const buyer = (address: string) => ({ name: 'Sample Buyer', email: 'buyer@example.test', phone: '0800 000 0000', address });
  const delivery = [{ id: 'p', name: 'Pick up', price_kobo: 0, needs_address: false }, { id: 'd', name: 'Delivery in Lagos', price_kobo: 300000, needs_address: true }];
  const card = async (code: string) => within(await screen.findByRole('region', { name: `Order ${code}` }));

  it('starts with the buyer, whose number can be tapped, and ends with the reference', async () => {
    answers(true, { delivery, orders: [order('ONE', 'paid', 'Delivery in Lagos', buyer('5 Sample Street, Ikeja'))] });
    visit();
    const one = await card('ONE');
    expect(one.getByText('5 Sample Street, Ikeja').tagName).toBe('P');
    expect(one.getByRole('link', { name: '0800 000 0000' }).getAttribute('href')).toBe('tel:08000000000');
    expect(one.getByText('₦16,000 · Delivery in Lagos · 22 Dec, 12:32am')).toBeTruthy();
    const text = screen.getByRole('region', { name: 'Order ONE' }).textContent!;
    expect(text.startsWith('TO PACKSample Buyer')).toBe(true);
    expect(text.endsWith('Order ONE')).toBe(true);
  });

  it('never says a pick-up order is on its way', async () => {
    answers(true, { delivery, orders: [order('TWO', 'sent', 'Pick up', null), order('THREE', 'packed', 'Pick up', null), order('FOUR', 'sent', 'Delivery in Lagos', null), order('FIVE', 'delivered', 'Pick up', buyer(''))] });
    visit();
    const two = await card('TWO');
    expect(two.getByText('READY TO COLLECT')).toBeTruthy();
    expect((await card('THREE')).getByRole('button', { name: 'Mark as ready to collect' })).toBeTruthy();
    expect((await card('FOUR')).getByRole('button', { name: 'Mark as delivered' })).toBeTruthy();
    expect(screen.getByText('COLLECTED')).toBeTruthy();
    expect(screen.getByText('Sample Buyer')).toBeTruthy();
    await userEvent.setup().click(two.getByRole('button', { name: 'Mark as collected' }));
    expect(rpc).toHaveBeenCalledWith('move_store_order', { p_order: 'TWO', p_status: 'delivered', p_note: null });
  });
});
