import type { CardStyle } from './cardStyle';
import type { ShareCard } from './shareCard';

/** CARD-NO-PHOTO, direction A: the app's three skies. */
const SKY_STYLES: readonly CardStyle[] = [
  { id: 'sunrise', name: 'Sunrise', swatch: 'linear-gradient(180deg, #a9b8e2 0%, #ffd9d9 50%, #fff0a8 100%)' },
  { id: 'day', name: 'Day', swatch: 'linear-gradient(180deg, #6ea8e4 0%, #bfe6fb 60%, #fbe6c4 100%)' },
  { id: 'dusk', name: 'Dusk', swatch: 'linear-gradient(180deg, #0c1c44 0%, #46497f 50%, #e8854a 100%)' },
];

/** The ready-made styles a card can be drawn in, in the order they're shown: the same three for every share card. */
export const stylesFor: (card: ShareCard) => readonly CardStyle[] = () => SKY_STYLES;
