import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Sheet } from './ui';
import { useSpace } from '../app/space';
import { useAuth } from '../lib/auth';
import { beltByKey, useMyBelt } from '../lib/belts';
import { dropPhoto, readPhoto, type CardPerson } from '../lib/cardCanvas';
import { cardPerson } from '../lib/cardData';
import { familyTitle, useMyFamily } from '../lib/families';
import { lastStyle, rememberStyle, type CardStyle } from '../lib/cardStyle';
import { stylesFor } from '../lib/cardStyles';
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

/** One of the share cards, from its description or from the member's own numbers. */
export function ShareCardSheet({ source, person, ready = true, styles, onClose }: {
  source: CardSource; person: CardPerson | null; ready?: boolean; styles?: readonly CardStyle[]; onClose: () => void;
}) {
  const [card, setCard] = useState<ShareCard | null>(typeof source === 'function' ? null : source);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (typeof source !== 'function') return;
    let live = true;
    source().then((c) => { if (live) setCard(c); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [source]);
  const picture = useMemo((): CardPicture | null => card && ready ? {
    words: [card.label, card.title, card.value && `${card.value}${card.unit ?? ''}`, card.line].filter(Boolean).join('. '),
    fileName: 'wmt-card.png', text: 'We Move Tomorrow', styles: styles ?? stylesFor(card), draw: (photo, style) => drawShareCard(card, { person, photo, ...(style ? { style } : {}) }),
  } : null, [card, person, ready, styles]);
  return <CardSheet picture={picture} failed={failed} onClose={onClose} />;
}

export type CardPicture = {
  /** What the card says, for a screen reader. */
  words: string;
  fileName: string;
  /** Sent beside the picture to apps that take words too. */
  text: string;
  /** CARD-NO-PHOTO: ready-made looks, in a row under the card with "Add your photo" last. None: the sheet has only the photo. */
  styles?: readonly CardStyle[];
  draw: (photo: HTMLCanvasElement | null, style?: string | null) => Promise<Blob>;
};

/**
 * CARD-02: the card as it will look, "Add your photo", and Share. The picture is ready before Share is tapped,
 * because a phone opens its share sheet only straight after a tap. The photo is read on this device, kept only
 * while the sheet is open, and goes nowhere but the picture she shares.
 */
export function CardSheet({ picture, failed = false, choices, instead, onSaved, onClose }: {
  picture: CardPicture | null; failed?: boolean; onSaved?: () => void; onClose: () => void;
  /** What she can change about the card, above it. */
  choices?: ReactNode;
  /** Shown in place of the card when there can't be one. */
  instead?: ReactNode;
}) {
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  /** With styles to pick from, the line about her photo waits until she goes to add one. */
  const [asked, setAsked] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const styles = picture?.styles ?? [];
  /** Only a photo to add. Not known until there's a picture, so nothing shows and then goes. */
  const photoOnly = Boolean(picture) && !styles.length;
  const style = picked ?? lastStyle(styles);
  const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const hint = useId();
  const problem = error || (failed ? "We couldn't make the card. Check your connection and try again." : '');

  useEffect(() => {
    // "Card saved" and a problem are about the picture that was here before.
    setNote('');
    setError('');
    if (!picture) return;
    let live = true;
    let url = '';
    setMade(null);
    picture.draw(photo, photo ? null : style).then((blob) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setMade({ blob, url });
    }, () => { if (live) setError("We couldn't make the card on this phone. Try again later."); });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [picture, photo, style]);
  useEffect(() => () => dropPhoto(photo), [photo]);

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

  function pick(id: string) {
    setPhoto(null);
    setPicked(id);
    rememberStyle(id);
  }

  async function send() {
    if (!made || !picture) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      const outcome = await shareImage(made.blob, picture.fileName, picture.text);
      if (outcome === 'saved') { setNote('Card saved to your device.'); onSaved?.(); }
      if (outcome === 'shared') onClose();
    } catch {
      setError("We couldn't share the card. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Share your card" closeLabel="Close" onClose={onClose}>
      {choices}
      {instead || <>
      <div className={s.card} aria-busy={!made && !problem}>
        {made && picture ? <img src={made.url} alt={`Your card: ${picture.words}`} /> : !problem && <p role="status">Making your card…</p>}
      </div>
      {styles.length > 0 && (
        <div className={s.styles} role="group" aria-label="Card style">
          {styles.map((x) => (
            <button key={x.id} type="button" className={s.style} aria-pressed={!photo && style === x.id} onClick={() => pick(x.id)}>
              <span className={s.swatch} style={{ background: x.swatch }} />{x.name}
            </button>
          ))}
          <button type="button" className={s.style} data-on={photo ? '' : undefined} aria-describedby={asked || photo ? hint : undefined} onClick={() => { setAsked(true); picker.current?.click(); }}>
            <span className={s.swatch}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" /><circle cx="12" cy="13" r="3.2" />
              </svg>
            </span>{photo ? 'Change your photo' : 'Add your photo'}
          </button>
        </div>
      )}
      <div className={s.actions}>
        <Button block disabled={!made || busy} onClick={() => void send()}>{canShareImages() ? 'Share' : 'Save the picture'}</Button>
        {photoOnly && <Button variant="secondary" block aria-describedby={hint} onClick={() => picker.current?.click()}>{photo ? 'Change your photo' : 'Add your photo'}</Button>}
        {photoOnly && photo && <Button variant="secondary" block onClick={() => setPhoto(null)}>Remove your photo</Button>}
        <input ref={picker} type="file" accept="image/*" hidden aria-label="Your photo" onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = '';
        }} />
      </div>
      {(photoOnly || asked || photo) && <p id={hint} className={s.hint}>Your photo stays on your phone. WMT never gets it: it’s only in the picture you share.</p>}
      </>}
      {note && <p role="status" className={s.hint}>{note}</p>}
      {problem && <p role="alert" className={s.error}>{problem}</p>}
    </Sheet>
  );
}
