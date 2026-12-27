import type { CoachSubject } from './coachShape';
import { LAST_STEP_WHATSAPP } from './whatsappLastStep';

/**
 * COACH: every fixed word the member reads that isn't the model's. The agreement has a version: change what is sent, to whom,
 * or how long it's kept, and the version goes up here and in the database (private.coach_settings.consent_version), so everyone agrees again.
 */
export const COACH_VERSION = '2026-12-28';

/** What the coach says when something is for a person. The model only names the subject. */
export const REFER: Record<CoachSubject, string> = {
  religion: 'That needs someone with knowledge, so I won’t answer it. Please ask a scholar or an imam you trust. I can still help you plan the small daily steps around it.',
  health: 'That’s for a doctor or a nurse, so I won’t advise on it. Please ask one before you change anything. I can still help you plan the small daily steps you’ve agreed with them.',
  law: 'That’s for a lawyer, so I won’t advise on it. I can still help you plan small daily steps for the rest.',
  money: 'I can’t advise on what to do with your money. Someone you trust who knows money can. I can still help you plan a small habit, like writing down what you spend.',
  other: 'I can only help you plan goals and small daily actions here. What would you like to work on?',
};

/** COACH-RAMADAN: fasting with an illness is for both of them. */
export const REFER_FASTING = 'That’s for your doctor and someone of knowledge, so I won’t advise on it. Please ask them before you change anything. I can still help you plan small daily steps around it.';

/** Anthropic's own safety check wouldn't answer. It may be someone in trouble whose words we didn't recognise, so the contact follows. */
export const REFUSED_CONTACT = 'If you’re not safe, or you’re thinking of hurting yourself, please contact:';

/** They typed only about excused days. We didn't keep it or send it, and the coach never asks. */
export const privateWords = (month: string) => `That’s private, so we didn’t keep it or send it. Your plan doesn’t need it. What would you like to work on in ${month}?`;

/** COACH-BACK: the same two, where the question is about tomorrow and never about why. */
export const PRIVATE_BACK = 'That’s private, so we didn’t keep it or send it. You don’t need to explain. What would help tomorrow?';
export const UNREAD_BACK = 'I couldn’t read that one. Tell me in words what would help tomorrow.';

/** Nothing in it we could read, such as "." or an emoji. */
export const unreadWords = (month: string) => `I couldn’t read that one. Tell me in words what you’d like to work on in ${month}.`;

/** The model answered twice and our own check refused both. */
export const STUCK = 'I couldn’t find a good answer to that. Try other words, or tell me one thing you want to do and when you’re usually free.';

/**
 * The person to contact when someone is in distress: Muheez's own choice (26 Dec), on the line new members already use. One person
 * can't answer at every hour, so danger now comes first on the screen. The WhatsApp link carries no words, theirs or ours.
 */
export const DISTRESS_CONTACT = { who: 'Muheez', whatsapp: `https://wa.me/${LAST_STEP_WHATSAPP}`, call: `tel:+${LAST_STEP_WHATSAPP}` };

/**
 * On every screen where the coach couldn't answer. Our own list hears plain words of distress before anything is sent; words that could
 * mean something else are left to the model, and these are the screens where the model wasn't there. So it's always the same line.
 */
export const QUIET = ['Going through something hard?', `You can talk to ${DISTRESS_CONTACT.who}.`] as const;
