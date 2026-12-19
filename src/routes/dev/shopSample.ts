import type { QueryClient } from '@tanstack/react-query';
import { adminShopKey, shopFlagKey, shopKey, type AdminRedemption, type AdminReward, type OpenShop, type Redemption } from '../../lib/shop';

/**
 * G-05, made-up rewards only: the real list and prices are Muheez's.
 * /dev/you/shop (enough coins for some), ?zero (0 coins, no belt), ?month (already redeemed), ?overdue, ?empty, ?closed, ?long; /dev/you/shop-admin (?empty, ?closed).
 * /dev/you?shop shows the row on You.
 */
const LONG = 'A sample reward with a very long name that has to wrap on a phone';

export function seedShop(qc: QueryClient, spaceId: string, userId: string, params: URLSearchParams) {
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const empty = params.has('empty');
  const reward = (id: string, name: string, coins: number, extra: Partial<AdminReward> = {}): AdminReward =>
    ({ id, name, coins, description: '', min_rank: 0, stock: 12, options: [], physical: true, shown: true, ...extra });
  const rewards = empty ? [] : [
    reward('w', 'Sample phone wallpaper', 150, { description: 'Placeholder. A set of three.', physical: false, stock: 100 }),
    reward('b', params.has('long') ? LONG : 'Sample bottle', 1000, { description: 'Placeholder. Steel, 600 ml.', stock: 3, options: ['Ivory', 'Dark green'] }),
    reward('t', 'Sample tote bag', 1200, { description: 'Placeholder. Cotton, with the WMT mark.' }),
    reward('m', 'Sample prayer mat', 1100, { description: 'Placeholder. Padded, with a travel sleeve.', min_rank: 2, stock: 5 }),
    reward('s', 'Sample tee', 900, { description: 'Placeholder.', stock: 0, options: ['S', 'M', 'L', 'XL'] }),
  ].sort((a, b) => a.coins - b.coins);
  const past = (id: string, reward_name: string, coins: number, status: Redemption['status'], d: number, extra: Partial<Redemption> = {}): Redemption =>
    ({ id, reward_name, coins, status, requested_at: day(d), option: null, delivery: null, note: null, ...extra });
  const mine = empty ? [] : [
    ...(params.has('month') ? [past('r1', 'Sample bottle', 1000, 'requested', -0.1, { option: 'Ivory', delivery: 'Sample address' })] : []),
    past('r2', 'Sample tote bag', 1200, 'handed_over', -40),
    past('r3', 'Sample tee', 900, 'declined', -70, { option: 'M', note: 'We ran out of this size.' }),
  ];
  const next = new Date();
  next.setUTCMonth(next.getUTCMonth() + 1, 1);
  const open: OpenShop = {
    open: true, coins: params.has('zero') ? 0 : params.has('month') ? 120 : 1120, rank: params.has('zero') ? 0 : 1, overdue: params.has('overdue'), used_this_month: params.has('month'),
    next_month: next.toISOString().slice(0, 10), rewards, mine,
  };
  qc.setQueryData(shopKey(spaceId, userId), params.has('closed') ? { open: false } : open);
  qc.setQueryData(shopFlagKey(spaceId), !params.has('closed'));
  const asked = (id: string, first_name: string, user_id: string, r: Redemption): AdminRedemption => ({ ...r, id, first_name, user_id });
  qc.setQueryData(adminShopKey(spaceId), {
    rewards: empty ? [] : [...rewards, reward('h', 'Sample hoodie', 2500, { shown: false, stock: 0, min_rank: 3 })],
    requests: empty ? [] : [
      asked('q1', 'Halimah', 'h', past('', 'Sample bottle', 1000, 'requested', -0.2, { option: 'Ivory', delivery: '5 Sample Street, Ikeja' })),
      asked('q2', 'Tunde', 't', past('', 'Sample tote bag', 1200, 'approved', -2, { delivery: 'At the Friday meeting' })),
      asked('q3', 'Muheez', userId, past('', 'Sample phone wallpaper', 150, 'requested', -1)),
      asked('q4', 'Zainab', 'z', past('', 'Sample tee', 900, 'declined', -9, { option: 'M', note: 'We ran out of this size.' })),
      asked('q5', 'Kareem', 'k', past('', 'Sample tote bag', 1200, 'handed_over', -20)),
    ],
  });
}
