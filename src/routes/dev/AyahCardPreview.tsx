import '../quran/quranFont.css';
import { useEffect, useState } from 'react';
import { SAMPLE_PERSON, samplePhoto } from './shareCardSamples';
import { CARD_SIZES, drawAyahCard, type CardSize } from '../../lib/ayahCard';

/**
 * /dev/ayah-card: the ayah share card (Muheez, 6 Dec) in both sizes, for a short ayah, the
 * design's sample (part of 13:11) and the longest one. ?photo=bright puts a stand-in photo behind it.
 * The Arabic is Quran.com's text_uthmani, unchanged. Nothing is uploaded or stored.
 */
const AYAT = {
  "112:1": {
    "arabic": " مكتبة حديقة تفاح جريدة",
    "translation": "Preview: the translation of 112:1 shows here.",
    "credit": "Abdel Haleem"
  },
  // The design's own sample (docs/design/share-cards-v2/07-ayah.jpg).
  "13:11": {
    "arabic": "تفاح جريدة سرير طاولة صيدلية مدينة بيت حليب صيدلية برتقال",
    "translation": "Preview: the translation of 13:11 shows here.",
    "credit": "Sahih International"
  },
  "2:282": {
    "arabic": "لوحة جسر دراجة نافذة هاتف رسالة صورة حديقة مكتبة مخبز مكتبة تفاح مطبخ دراجة كرة مجلة غرفة طريق كرة رسالة صباح تفاح تفاح دراجة بيت سرير كرسي مصباح معطف مكتب كرة كرة مدينة طالب طالب هاتف بيت سرير كرسي دفتر شاي كتاب شاي سرير قميص طريق شاي حديقة سرير مدرسة دراجة معطف حقيبة مكتب حليب طالب قلم متجر ملعب تفاح مجلة جسر هاتف برتقال خبز طريق جريدة مكتب هاتف مكتب حديقة كرة مجلة حاسوب نافذة صيدلية مدرسة كرة مخبز طريق قميص نافذة شاي ساعة صورة رسالة هاتف معطف زهرة سرير محطة تفاح بريد مكتب كتاب ملعب طريق تفاح متجر برتقال صورة قطار بريد مكتب مصباح مكتب شاشة رسالة نافذة سيارة كرة حقيبة غرفة كرة شاشة طريق دفتر حافلة طالب كرة سوق معطف طائرة تفاح مفتاح سيارة سوق قطار"
  }
} as Record<string, { arabic: string; translation?: string; credit?: string }>;

type Rendered = { id: string; key: string; size: CardSize; url?: string; tooLong?: boolean };

export function Component() {
  const [cards, setCards] = useState<Rendered[]>([]);
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    void (async () => {
      const out: Rendered[] = [];
      const photo = new URLSearchParams(window.location.search).get('photo') === 'bright' ? samplePhoto('bright') : null;
      for (const key of Object.keys(AYAT)) {
        for (const size of Object.keys(CARD_SIZES) as CardSize[]) {
          const ayah = AYAT[key]!;
          const result = await drawAyahCard({ key, arabic: ayah.arabic, translation: ayah.translation, credit: ayah.credit, size, person: SAMPLE_PERSON, photo });
          const id = `${key}-${size}`;
          if ('blob' in result) { const url = URL.createObjectURL(result.blob); urls.push(url); out.push({ id, key, size, url }); }
          else out.push({ id, key, size, tooLong: true });
        }
      }
      if (live) setCards(out);
    })();
    return () => { live = false; urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, []);
  return <main style={{ padding: 16, display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
    <h1 style={{ gridColumn: '1 / -1', fontSize: 20 }}>Ayah share cards</h1>
    {cards.map((card) => <figure key={card.id} data-card={card.id} style={{ margin: 0 }}>
      {card.url ? <img src={card.url} alt={`Card for ${card.key}, ${CARD_SIZES[card.size].label}`} style={{ width: '100%', height: 'auto', border: '1px solid #ececec' }} />
        : <p role="status">{card.key} is too long for one card at this size.</p>}
      <figcaption style={{ fontSize: 13 }}>{card.key} · {CARD_SIZES[card.size].label}</figcaption>
    </figure>)}
  </main>;
}
