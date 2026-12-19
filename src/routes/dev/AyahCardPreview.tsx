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
    "arabic": " قُلْ هُوَ ٱللَّهُ أَحَدٌ",
    "translation": "Say, ‘He is God the One,",
    "credit": "Abdel Haleem"
  },
  // The design's own sample (docs/design/share-cards-v2/07-ayah.jpg).
  "13:11": {
    "arabic": "إِنَّ ٱللَّهَ لَا يُغَيِّرُ مَا بِقَوْمٍ حَتَّىٰ يُغَيِّرُوا۟ مَا بِأَنفُسِهِمْ",
    "translation": "Indeed, Allah will not change the condition of a people until they change what is in themselves.",
    "credit": "Sahih International"
  },
  "2:282": {
    "arabic": "يَـٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُوٓا۟ إِذَا تَدَايَنتُم بِدَيْنٍ إِلَىٰٓ أَجَلٍ مُّسَمًّى فَٱكْتُبُوهُ ۚ وَلْيَكْتُب بَّيْنَكُمْ كَاتِبٌۢ بِٱلْعَدْلِ ۚ وَلَا يَأْبَ كَاتِبٌ أَن يَكْتُبَ كَمَا عَلَّمَهُ ٱللَّهُ ۚ فَلْيَكْتُبْ وَلْيُمْلِلِ ٱلَّذِى عَلَيْهِ ٱلْحَقُّ وَلْيَتَّقِ ٱللَّهَ رَبَّهُۥ وَلَا يَبْخَسْ مِنْهُ شَيْـًٔا ۚ فَإِن كَانَ ٱلَّذِى عَلَيْهِ ٱلْحَقُّ سَفِيهًا أَوْ ضَعِيفًا أَوْ لَا يَسْتَطِيعُ أَن يُمِلَّ هُوَ فَلْيُمْلِلْ وَلِيُّهُۥ بِٱلْعَدْلِ ۚ وَٱسْتَشْهِدُوا۟ شَهِيدَيْنِ مِن رِّجَالِكُمْ ۖ فَإِن لَّمْ يَكُونَا رَجُلَيْنِ فَرَجُلٌ وَٱمْرَأَتَانِ مِمَّن تَرْضَوْنَ مِنَ ٱلشُّهَدَآءِ أَن تَضِلَّ إِحْدَىٰهُمَا فَتُذَكِّرَ إِحْدَىٰهُمَا ٱلْأُخْرَىٰ ۚ وَلَا يَأْبَ ٱلشُّهَدَآءُ إِذَا مَا دُعُوا۟ ۚ وَلَا تَسْـَٔمُوٓا۟ أَن تَكْتُبُوهُ صَغِيرًا أَوْ كَبِيرًا إِلَىٰٓ أَجَلِهِۦ ۚ ذَٰلِكُمْ أَقْسَطُ عِندَ ٱللَّهِ وَأَقْوَمُ لِلشَّهَـٰدَةِ وَأَدْنَىٰٓ أَلَّا تَرْتَابُوٓا۟ ۖ إِلَّآ أَن تَكُونَ تِجَـٰرَةً حَاضِرَةً تُدِيرُونَهَا بَيْنَكُمْ فَلَيْسَ عَلَيْكُمْ جُنَاحٌ أَلَّا تَكْتُبُوهَا ۗ وَأَشْهِدُوٓا۟ إِذَا تَبَايَعْتُمْ ۚ وَلَا يُضَآرَّ كَاتِبٌ وَلَا شَهِيدٌ ۚ وَإِن تَفْعَلُوا۟ فَإِنَّهُۥ فُسُوقٌۢ بِكُمْ ۗ وَٱتَّقُوا۟ ٱللَّهَ ۖ وَيُعَلِّمُكُمُ ٱللَّهُ ۗ وَٱللَّهُ بِكُلِّ شَىْءٍ عَلِيمٌ"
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
