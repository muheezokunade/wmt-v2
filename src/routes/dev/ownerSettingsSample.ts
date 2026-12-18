import type { QueryClient } from '@tanstack/react-query';
import { ownerSettingsFlagKey, ownerSettingsKey, type OwnerSettings } from '../../lib/ownerSettings';

/** MT-02, made-up data: /dev/you/space (?free: can't charge yet; ?waiting: asked for a price; ?new: no links, no changes; ?closed; ?admin). */
export function seedOwnerSettings(qc: QueryClient, space: string, params: URLSearchParams) {
  const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const fresh = params.has('new');
  const waiting = params.has('waiting');
  const sample: OwnerSettings = {
    name: 'Sample Circle', slug: 'sample-circle', charging: waiting ? 'waiting' : params.has('free') ? 'off' : 'allowed',
    takes_donations: !waiting && !params.has('free'),
    asked_fee_kobo: waiting ? 300_000 : null, asked_trial_days: waiting ? 7 : null,
    settings: {
      daily_standard_pct: 80, lock_time: '23:00', miss_reflection_note: true, miss_buddy_note: true, miss_pledge_kobo: waiting || params.has('free') ? null : 500_000, leave_credits_per_month: 1, slept_off: true,
      miss_notes_whatsapp: false, module_quran: true, module_courses: true, module_money: false, membership_fee_kobo: waiting || params.has('free') ? 0 : 500_000, trial_days: 10,
    },
    invites: fresh ? [] : [
      { id: 'i1', code: 'SampleInviteOne_', role: 'member', use_count: 12, max_uses: 30, expires_at: at(20), created_at: at(-10) },
      { id: 'i2', code: 'SampleInviteTwo_', role: 'admin', use_count: 0, max_uses: null, expires_at: null, created_at: at(-40) },
    ],
    changes: fresh ? [] : [
      { id: 'c1', at: at(-1), by: 'Muheez', action: 'space_settings.update', changed: { lock_time: { from: '22:00:00', to: '23:00:00' }, miss_pledge_kobo: { from: null, to: 500_000 } } },
      { id: 'c2', at: at(-10), by: 'Muheez', action: 'invite.made', changed: null },
      { id: 'c3', at: at(-30), by: null, action: 'space.updated', changed: { name: { from: 'Sample', to: 'Sample Circle' } } },
    ],
  };
  qc.setQueryData(ownerSettingsFlagKey(space), !params.has('closed'));
  qc.setQueryData(ownerSettingsKey(space), sample);
}
