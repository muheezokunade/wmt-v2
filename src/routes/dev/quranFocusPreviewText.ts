import type { MushafVerse } from '../../lib/quranReader';

// Pages 1 and 604 for the Focus preview. QURAN-TEXT-OUT (Reviewer, #830 27 Dec 15:00): stand-ins, not the Qur'an: plain everyday words, and the app reads the real text from
// the Qur'an Worker only.
export const focusPreviewPages: Record<number, MushafVerse[]> = {
  1: [
    { key: "1:1", text: "شاشة سرير محطة كرسي", audio: null },
    { key: "1:2", text: "طريق جسر طاولة لوحة", audio: null },
    { key: "1:3", text: "محطة كرسي", audio: null },
    { key: "1:4", text: "محطة مفتاح ملعب", audio: null },
    { key: "1:5", text: "بيت ساعة طالب مجلة", audio: null },
    { key: "1:6", text: "خبز قلم صباح", audio: null },
    { key: "1:7", text: "متجر جسر حافلة جريدة مكتبة طريق جريدة كرة حافلة", audio: null },
  ],
  604: [
    { key: "112:1", text: "شاشة سرير محطة كرسي مكتبة حديقة تفاح جريدة", audio: null },
    { key: "112:2", text: "تفاح حليب", audio: null },
    { key: "112:3", text: "مفتاح معطف قهوة كرسي", audio: null },
    { key: "112:4", text: "قهوة هاتف شارع خبز طريق", audio: null },
    { key: "113:1", text: "شاشة سرير محطة كرسي مكتبة معطف طائرة مدينة", audio: null },
    { key: "113:2", text: "مكتب كرة صيدلية طاولة", audio: null },
    { key: "113:3", text: "مطبخ كرة غرفة نافذة مفتاح", audio: null },
    { key: "113:4", text: "مطبخ كرة حليب مساء تفاح", audio: null },
    { key: "113:5", text: "مطبخ كرة صورة نافذة قميص", audio: null },
    { key: "114:1", text: "شاشة سرير محطة كرسي مكتبة معطف طائرة خبز", audio: null },
    { key: "114:2", text: "ملعب خبز", audio: null },
    { key: "114:3", text: "مجلة خبز", audio: null },
    { key: "114:4", text: "مكتب كرة متجر رسالة", audio: null },
    { key: "114:5", text: "بيت نافذة مساء دراجة خبز", audio: null },
    { key: "114:6", text: "برتقال قميص معطف", audio: null },
  ],
};
