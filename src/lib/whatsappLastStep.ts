import { WHATSAPP_NUMBER } from './support';

/**
 * WHATSAPP-LAST-STEP (Muheez, #830 26 Dec 09:12): the old app's sign-up ended with a WhatsApp message, so each new person could be
 * added to the WMT WhatsApp community. Ours does the same, as the last page of Welcome, for newcomers only.
 * ONBOARDING-NOTICE (Reviewer, #830 29 Dec 11:38): it now goes to the WMT line in support.ts (one constant, not a copy), where the
 * community assistant answers. Someone in distress never reaches it: coachWords.ts has its own number for that.
 */
export const lastStepWords = (name: string) =>
  `Assalamu alaykum, my WMT username is ${name.trim()}. I’ve finished my onboarding. Please add me to the community.`;

/** WhatsApp with the words already written. */
export const lastStepUrl = (name: string) => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lastStepWords(name))}`;

/** "Need help?" on Welcome's steps: these words only. No step, name or anything else goes in the address. */
export const HELP_WORDS = 'Assalamu alaykum, I need help joining WMT.';
export const helpUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(HELP_WORDS)}`;
