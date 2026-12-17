import type { QueryClient } from '@tanstack/react-query';
import { platformFlagKey, platformKey, type PlatformSpace } from '../../lib/platform';

/** MT-05, made-up Spaces: /dev/you/platform (?closed: switched off; ?admin: not WMT's owner). */
export function seedPlatform(qc: QueryClient, params: URLSearchParams) {
  const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const space = (id: string, name: string, extra: Partial<PlatformSpace>): PlatformSpace => ({
    id, name, slug: id, status: 'active', created_at: at(-30), paused_at: null, is_wmt: false, owner: { first_name: 'Sample', email: `${id}@example.test` },
    members: 12, active_week: 9, paying: 0, deciding: 0, notice_days: 30, charging: 'off', fee_kobo: 0, asked_fee_kobo: null, asked_trial_days: null, plan: null, last: null, ...extra,
  });
  qc.setQueryData(platformFlagKey, !params.has('closed'));
  qc.setQueryData(platformKey, [
    space('wmt', 'We Move Tomorrow', { is_wmt: true, members: 214, active_week: 180, paying: 171, charging: 'allowed', fee_kobo: 500_000, plan: 'exempt', created_at: at(-200) }),
    space('asking', 'Sample Circle', { charging: 'waiting', asked_fee_kobo: 300_000, asked_trial_days: 7, plan: 'starter · trialing' }),
    space('paused', 'Sample Sisters with a much longer name than the others', { status: 'suspended', paused_at: at(-2), members: 41, active_week: 0, last: { action: 'platform.paused', reason: 'Checking a report', at: at(-2) } }),
    space('paid', 'Sample Academy', { charging: 'allowed', fee_kobo: 200_000, paying: 8, deciding: 3, last: { action: 'platform.charging_allowed', reason: 'Spoke to the owner', at: at(-9) } }),
    space('free', 'Sample Friends', { members: 3, active_week: 1, owner: null }),
  ]);
}
