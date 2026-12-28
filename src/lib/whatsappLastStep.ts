/**
 * WHATSAPP-LAST-STEP (Muheez, #830 26 Dec 09:12): the old app's sign-up ended with "Message Muheez on WhatsApp", so each new
 * person could be added to the WMT WhatsApp community. Ours does the same, as the last page of Welcome, for newcomers only.
 * The number is the one the old app's last step used (its WMT_WHATSAPP_ONBOARDING_URL), Muheez's own line: not support.ts's.
 */
export const LAST_STEP_WHATSAPP = '2348108114407';

/** Muheez's own words, exactly, with the name they chose in Welcome. */
export const lastStepWords = (name: string) =>
  `Assalamu alaykum Muheez, My username is ${name.trim()}, I have completed my WMT onboarding. Please add me to the community.`;

/** WhatsApp with the words already written. */
export const lastStepUrl = (name: string) => `https://wa.me/${LAST_STEP_WHATSAPP}?text=${encodeURIComponent(lastStepWords(name))}`;
