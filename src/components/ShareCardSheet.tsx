import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, Sheet } from './ui';
import { useSpace } from '../app/space';
import { useAuth } from '../lib/auth';
import { beltByKey, useMyBelt } from '../lib/belts';
import { readPhoto, type Backdrop, type CardPerson } from '../lib/cardCanvas';
import { cardPerson } from '../lib/cardData';
import { familyTitle, useMyFamily } from '../lib/families';
import { drawShareCard } from '../lib/drawShareCard';
import { canShareImages, shareImage, type ShareCard } from '../lib/shareCard';
import type { CardSource } from './useShareCard';
import { useProfile } from '../lib/you';
import s from './ShareCardSheet.module.css';

/** The sheet with the signed-in member's name, family and belt on the card. */
export function MyShareCardSheet({ source, onClose }: { source: CardSource; onClose: () => void }) {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const profile = useProfile(userId);
  const family = useMyFamily(space.id, userId);
  const belt = useMyBelt(space.id, userId);
  const name = profile.data?.first_name;
  const familyName = family.data ? familyTitle(family.data.name) : null;
  const beltName = belt.data ? beltByKey(belt.data.belt).name : null;
  const person = useMemo(() => cardPerson(name, familyName, beltName), [name, familyName, beltName]);
  // Whatever can't be read is left off the card; it doesn't hold it up.
  return <ShareCardSheet source={source} person={person} ready={!profile.isLoading && !family.isLoading && !belt.isLoading} onClose={onClose} />;
}

/**
 * CARD-02: the card as it will look, "Add your photo", and Share. The picture is ready before Share is tapped,
 * because an iPhone opens its share sheet only straight after a tap. The photo is read on this device, kept only
 * while the sheet is open, and goes nowhere but the picture she shares.
 */
export function ShareCardSheet({ source, person, ready = true, onClose }: {
  source: CardSource; person: CardPerson | null; ready?: boolean; onClose: () => void;
}) {
  const [card, setCard] = useState<ShareCard | null>(typeof source === 'function' ? null : source);
  const [photo, setPhoto] = useState<Backdrop | null>(null);
  const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const hint = useId();

  useEffect(() => {
    if (typeof source !== 'function') return;
    let live = true;
    source().then((c) => { if (live) setCard(c); }, () => { if (live) setError("We couldn't make the card. Check your connection and try again."); });
    return () => { live = false; };
  }, [source]);

  useEffect(() => {
    if (!card || !ready) return;
    let live = true;
    let url = '';
    setMade(null);
    drawShareCard(card, { person, photo }).then((blob) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setMade({ blob, url });
    }, () => { if (live) setError("We couldn't make the card on this phone. Try again later."); });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [card, person, photo, ready]);
  // A photo is several megabytes: let it go when it's replaced or the sheet closes.
  useEffect(() => () => { if (photo && 'close' in photo) (photo as ImageBitmap).close(); }, [photo]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError('');
    setNote('');
    try {
      setPhoto(await readPhoto(file));
    } catch {
      setError("We couldn't open that photo. Try another one.");
    }
  }

  async function send() {
    if (!made) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      const outcome = await shareImage(made.blob, 'wmt-card.png', 'We Move Tomorrow');
      if (outcome === 'saved') setNote('Card saved to your device.');
      if (outcome === 'shared') onClose();
    } catch {
      setError("We couldn't share the card. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const words = card ? [card.label, card.title, card.value && `${card.value}${card.unit ?? ''}`, card.line].filter(Boolean).join('. ') : '';
  return (
    <Sheet title="Share your card" closeLabel="Close" onClose={onClose}>
      <div className={s.card} aria-busy={!made && !error}>
        {made ? <img src={made.url} alt={`Your card: ${words}`} width={1080} height={1920} /> : !error && <p role="status">Making your card…</p>}
      </div>
      <div className={s.actions}>
        <Button block disabled={!made || busy} onClick={() => void send()}>{canShareImages() ? 'Share' : 'Save the picture'}</Button>
        <Button variant="secondary" block aria-describedby={hint} onClick={() => picker.current?.click()}>{photo ? 'Change your photo' : 'Add your photo'}</Button>
        {photo && <Button variant="secondary" block onClick={() => setPhoto(null)}>Remove your photo</Button>}
        <input ref={picker} type="file" accept="image/*" hidden aria-label="Your photo" onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = '';
        }} />
      </div>
      <p id={hint} className={s.hint}>Your photo stays on your phone. WMT never gets it: it’s only in the picture you share.</p>
      {note && <p role="status" className={s.hint}>{note}</p>}
      {error && <p role="alert" className={s.error}>{error}</p>}
    </Sheet>
  );
}
