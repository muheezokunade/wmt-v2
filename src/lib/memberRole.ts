import { supabase } from './supabase';
import type { AdminMember } from './adminMembers';

/** ADMIN-ROLE (admin gap 2, #27 22 Dec): the owner changes a member's role (A-07's set_member_role: owner only, audited). */
export type Role = AdminMember['role'];
export type GivableRole = Extract<Role, 'member' | 'moderator' | 'admin'>;

export const ROLE_WORD: Record<Role, string> = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator', mentor: 'Mentor', member: 'Member' };
/** Mentor isn't offered: it gives no rights anywhere (a support plan's mentor is chosen on the plan). */
export const GIVABLE: GivableRole[] = ['member', 'moderator', 'admin'];

export async function setMemberRole(spaceId: string, userId: string, role: GivableRole): Promise<void> {
  const { error } = await supabase().rpc('set_member_role', { p_space: spaceId, p_user: userId, p_role: role });
  if (error) throw new Error(error.message);
}

const LIVE = ['trialing', 'active', 'past_due', 'blocked', 'paused'];

/** What the change does, as the owner reads it before saying yes. */
export function roleEffects(m: Pick<AdminMember, 'first_name' | 'role' | 'subscription_status'>, to: GivableRole): string[] {
  const name = m.first_name ?? 'This member';
  const out: string[] = [];
  if (to === 'admin') {
    out.push(`${name} can run the group: members, families, payments, missed days and reports.`);
    out.push(`${name} sets up an authenticator app before opening an admin page for the first time.`);
    out.push(m.subscription_status && LIVE.includes(m.subscription_status)
      ? 'Admins pay no fee, so the membership ends now. Time already paid for isn’t given back, even if you change this later.'
      : 'Admins pay no fee.');
  } else {
    if (m.role === 'admin') out.push(`${name} loses the admin pages straight away.`);
    if (to === 'moderator') out.push(`${name} can answer reports and hide posts in Community.`);
    else if (m.role === 'moderator') out.push(`${name} can no longer answer reports.`);
    // Dec-46: an admin's membership ended, and nothing restarts one but a payment (or a first trial).
    if (m.role === 'admin') out.push(m.subscription_status
      ? 'The fee doesn’t restart by itself. Ask them to pay on You › Membership.'
      : 'They pay as a member from now on, after a free trial if your group has one.');
    else out.push('The membership fee doesn’t change.');
  }
  out.push('WMT doesn’t send a message about this, so tell them yourself.');
  return out;
}

export function roleMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (message.includes('not_allowed')) return 'Only the group’s owner can change a role.';
  if (message.includes('not_a_member')) return 'That member is no longer in this group.';
  if (message.includes('owner_not_here')) return 'The owner’s role can’t be changed here.';
  if (/network|fetch|timeout/i.test(message)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong on our side. Please try again.';
}
