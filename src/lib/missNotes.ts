/**
 * NOTES-ON-WHATSAPP (Muheez, 25 Dec): for now, voice notes for missed days (her own and a buddy's) aren't recorded in the
 * app. They're sent in the WMT WhatsApp group, and an admin confirms them there. One line brings the recorder back: set this
 * to true. The recorder still shows when a Space doesn't allow WhatsApp notes (or that couldn't be read), and for a
 * recording already kept on this phone and not yet sent.
 */
export const RECORD_MISS_NOTES = false;
/** The word on buttons and lines for a voice note: "Record" while the app records them, "Send" while they go on WhatsApp. */
export const noteVerb = (record = RECORD_MISS_NOTES) => (record ? 'Record' : 'Send');
