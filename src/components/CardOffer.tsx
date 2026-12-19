import { Button } from './ui';
import s from './CardOffer.module.css';

/** CARD-02: one quiet line that says what there is to share, and Share. Nothing is shared or opened until it's tapped. */
export function CardOffer({ text, label, onShare }: { text: string; label: string; onShare: () => void }) {
  return (
    <div className={s.offer}>
      <p className={s.text}>{text}</p>
      <Button variant="secondary" aria-label={label} onClick={onShare}>Share</Button>
    </div>
  );
}
