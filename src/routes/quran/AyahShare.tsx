import { useEffect, useMemo, useState } from 'react';
import { Button, SegmentedControl } from '../../components/ui';
import { CardSheet, type CardPicture } from '../../components/ShareCardSheet';
import { CARD_SIZES, ayahCardFits, canUseWordCard, drawAyahCard, type AyahCard, type CardSize } from '../../lib/ayahCard';
import { cardPerson } from '../../lib/cardData';
import type { AyahWord } from '../../lib/quranAyah';
import { ayahName } from '../../lib/surahNames';
import s from './AyahSheet.module.css';

const sizes = (Object.keys(CARD_SIZES) as CardSize[]).map((id) => ({ id, name: CARD_SIZES[id].label }));

/** `story`: too long for a post, but a status holds all of it. `arabic`: the Arabic alone fits this size. */
type Fit = 'fits' | 'failed' | { story: boolean; arabic: boolean };

/**
 * N-74: Share, as a step of its own: the card as it will look, where it's going, and Share. N-75: an ayah that
 * couldn't be read on a card isn't squeezed onto one. It goes as text, or as a card with the Arabic alone if that fits.
 */
export function AyahShare({ ayah, arabic, words, translation, credit, name, text, onSaved, onClose }: {
  ayah: string;
  arabic: string;
  words?: AyahWord[] | undefined;
  translation?: string | undefined;
  credit?: string | undefined;
  name?: string | null | undefined;
  /** The ayah, its translation and where it's from, to send as text. */
  text: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [size, setSize] = useState<CardSize>('feed');
  const [layout, setLayout] = useState<'words' | 'plain'>('words');
  const [arabicOnly, setArabicOnly] = useState(false);
  const [fit, setFit] = useState<{ card: AyahCard; result: Fit } | null>(null);
  const [note, setNote] = useState('');
  const wordCard = canUseWordCard(words);
  const card = useMemo((): AyahCard => ({
    key: ayah, arabic, size, person: cardPerson(name, null, null),
    ...(arabicOnly || !translation ? {} : { translation, ...(credit ? { credit } : {}) }),
    ...(!arabicOnly && layout === 'words' && wordCard && words ? { words } : {}),
  }), [ayah, arabic, size, name, arabicOnly, translation, credit, layout, wordCard, words]);

  useEffect(() => {
    let live = true;
    void (async () => {
      let result: Fit;
      try {
        result = await ayahCardFits(card) ? 'fits' : {
          story: card.size === 'feed' && await ayahCardFits({ ...card, size: 'story' }),
          arabic: Boolean(card.translation) && await ayahCardFits({ key: card.key, arabic: card.arabic, size: card.size }),
        };
      } catch { result = 'failed'; }
      if (live) setFit({ card, result });
    })();
    return () => { live = false; };
  }, [card]);
  const result = fit?.card === card ? fit.result : null; // the answer for another size doesn't count

  const picture = useMemo((): CardPicture | null => result !== 'fits' ? null : {
    words: ayahName(card.key) + (card.translation ? '. ' + card.translation : ''),
    fileName: `wmt-ayah-${card.key.replace(':', '-')}.png`, text: 'Qur’an ' + card.key + ' · We Move Tomorrow',
    draw: async (photo) => {
      const drawn = await drawAyahCard({ ...card, photo });
      if ('tooLong' in drawn) throw new Error('too_long');
      return drawn.blob;
    },
  }, [card, result]);

  async function shareText() {
    setNote('');
    try {
      if (navigator.share) { await navigator.share({ text }); onClose(); }
      else { await navigator.clipboard.writeText(text); setNote('Copied. Paste it wherever you like.'); }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNote('We couldn’t share it from here. Close this and use Copy instead.');
    }
  }

  const tooLong = typeof result === 'object' ? result : null;
  const change = (next: CardSize) => { setSize(next); setArabicOnly(false); setNote(''); };
  return <CardSheet picture={picture} failed={result === 'failed'} onSaved={onSaved} onClose={onClose}
    choices={<div className={s.choices}>
      <SegmentedControl label="Where it’s going" options={sizes} value={size} onChange={change} />
      {wordCard && !tooLong && !arabicOnly && <SegmentedControl label="What’s on the card" value={layout} onChange={setLayout}
        options={[{ id: 'words', name: 'With word meanings' }, { id: 'plain', name: 'Ayah and translation' }]} />}
    </div>}
    instead={tooLong && <div className={s.tooLong}>
      <p role="status">{tooLong.story ? 'This ayah is too long for a post. It fits a status or story.'
        : tooLong.arabic ? 'With its translation, this ayah is too long to read on one card.' : 'This ayah is too long to read on one card.'}</p>
      {tooLong.story && <Button block onClick={() => change('story')}>Make a status card</Button>}
      <Button block variant={tooLong.story ? 'secondary' : 'primary'} onClick={() => void shareText()}>Share as text</Button>
      {tooLong.arabic && <Button block variant="secondary" onClick={() => setArabicOnly(true)}>Make a card with the Arabic only</Button>}
      {note && <p role="status">{note}</p>}
    </div>} />;
}
