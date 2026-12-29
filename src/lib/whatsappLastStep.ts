import { WHATSAPP } from './support';

/**
 * WHATSAPP-LAST-STEP (Muheez, #830 26 Dec 09:12): the old app's sign-up ended with a WhatsApp message, so each new person could be
 * added to the WMT WhatsApp community. Ours does the same, as the last page of Welcome, for newcomers only.
 * WMT-LINE (Muheez, 29 Dec): it goes to WMT's own line (support.ts), which Moon answers, no longer to Muheez's.
 */
export const lastStepWords = (name: string) =>
  `Assalamu alaykum, my WMT username is ${name.trim()}. I’ve finished my onboarding. Please add me to the community.`;

/** WhatsApp with the words already written. */
export const lastStepUrl = (name: string) => `${WHATSAPP}?text=${encodeURIComponent(lastStepWords(name))}`;

/** ONBOARDING-NOTICE: "Need help?" on Welcome's steps, to the same line, with these words only. No step or name goes in the address. */
export const HELP_WORDS = 'Assalamu alaykum, I need help joining WMT.';
export const helpUrl = `${WHATSAPP}?text=${encodeURIComponent(HELP_WORDS)}`;
