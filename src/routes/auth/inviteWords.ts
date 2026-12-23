import type { JoinFailure } from '../../lib/spaces';

/** Why an invite link didn't work, on the invite screen and on sign-in. */
export const WHY: Record<JoinFailure, string> = {
  invite_not_found: "We couldn't find this invite. Check the link, or ask the person who sent it for a new one.",
  invite_expired: 'This invite has expired. Ask the person who sent it for a new link.',
  invite_used_up: 'This invite has been used as many times as it allows. Ask for a new link.',
  space_closed: 'This group is not open right now.',
  space_full: "This group is full right now. Tell the person who sent the link, so they can make room.",
  space_plan_ended: "This group can't take new members right now. Speak to the person who sent the link.",
  removed: "You were removed from this group, so this link can't add you back. Speak to the group's admins.",
  deactivated: "Your membership here is inactive, so this link can't switch it back on. Contact WMT and an admin will.",
  network: 'No connection. Check your internet and try again.',
  unknown: 'Something went wrong on our side. Please try again in a moment.',
};
