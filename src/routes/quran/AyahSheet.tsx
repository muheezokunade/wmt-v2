import { createElement, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Tabs } from '../../components/ui';
import type { AyahWord, QuranLanguage, Tafsir, TafsirName, Translation } from '../../lib/quranAyah';
import { CARD_SIZES, canUseWordCard, drawAyahCard, type CardSize } from '../../lib/ayahCard';
import { readPhoto, type Backdrop } from '../../lib/cardCanvas';
import { cardPerson } from '../../lib/cardData';
import { surahName } from '../../lib/surahNames';
import { shareImage } from '../../lib/shareCard';
import './quranFont.css';
import s from './AyahSheet.module.css';

type Load = <T>(path: string, signal: AbortSignal) => Promise<T>;
const tafsirs: { id: TafsirName; label: string }[] = [
  { id: 'ibn-kathir', label: 'Ibn Kathir' }, { id: 'sadi', label: 'As-Sa’di' },
];

const textTags = new Set(['P', 'UL', 'OL', 'LI', 'BR', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'EM', 'I', 'B', 'STRONG', 'SUP']);
const nonTextTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE']);

/** Keep the supplied prose and formatting without rendering provider attributes or executable content. */
export function SourceText({ markup }: { markup: string }) {
  const body = new DOMParser().parseFromString(markup, 'text/html').body;
  function read(node: Node, key: number): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (!(node instanceof Element) || nonTextTags.has(node.tagName)) return null;
    const children = Array.from(node.childNodes, read);
    if (!textTags.has(node.tagName)) return createElement('span', { key }, children);
    if (node.tagName === 'BR') return createElement('br', { key });
    return createElement(node.tagName.toLowerCase(), { key }, children);
  }
  return <>{Array.from(body.childNodes, read)}</>;
}

export function TranslationText({ item, footnotes = false }: { item: Translation; footnotes?: boolean }) {
  if (item.source === 'Quran Foundation') return <div lang="en"><SourceText markup={item.text} /></div>;
  return <div lang={item.language} className={s.sourceText}>
    <p>{item.text}</p>
    {footnotes && item.footnotes && <p>{item.footnotes}</p>}
  </div>;
}


export function AyahSheet({ ayah, arabic, language, load, saved, onSave, bookmarked, onBookmark, onClose, previous = null, next = null, onStep, cardName, hideCard = false }: {
  ayah: string;
  /** G-15c: the ayah before and after this one (null at either end of the Mushaf), and moving the sheet to one. */
  previous?: string | null;
  next?: string | null;
  onStep?: (key: string) => void;
  arabic?: string;
  language: QuranLanguage;
  load: Load;
  saved: boolean;
  onSave: () => Promise<void>;
  bookmarked?: boolean;
  onBookmark?: (saved: boolean) => Promise<void>;
  onClose: () => void;
  /** The member's first name, for the card she shares. */
  cardName?: string | null | undefined;
  /** "Don't offer me worship share cards": the ayah can still be copied. */
  hideCard?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const player = useRef<HTMLAudioElement>(null);
  const [view, setView] = useState('translation');
  const [layout, setLayout] = useState('words');
  const [audioError, setAudioError] = useState(false);
  const [expanded, setExpanded] = useState<TafsirName | null>(null);
  const [saving, setSaving] = useState(false);
  const [bookmarking, setBookmarking] = useState(false);
  const [savedHere, setSavedHere] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedAyah, setCopiedAyah] = useState(false);
  // Muheez (6 Dec): Share sends a WMT card. Feed size by default; too long for one card offers Arabic only or the link.
  const [size, setSize] = useState<CardSize>('feed');
  // CARD-02: her own photo behind the card. Kept only while this sheet is open, and never sent anywhere.
  const [photo, setPhoto] = useState<Backdrop | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [cardState, setCardState] = useState<'idle' | 'making' | 'saved' | 'too_long' | 'too_long_arabic'>('idle');
  // G-15c: Next and Previous keep the sheet open on another ayah, so what belonged to the last one is cleared.
  const [shownAyah, setShownAyah] = useState(ayah);
  const [firstAyah] = useState(ayah);
  if (shownAyah !== ayah) {
    setShownAyah(ayah);
    setSavedHere(false); setError(''); setCopied(false); setCopiedAyah(false); setCardState('idle'); setAudioError(false);
  }
  const translation = useQuery({
    queryKey: ['quran-ayah-translation', ayah, language],
    enabled: language !== 'ar', retry: false,
    queryFn: ({ signal }) => load<Translation>('/v1/ayah/' + ayah + '/translation/' + language, signal),
  });
  const glossaryLanguage = language === 'ar' ? 'en' : language;
  const glossary = useQuery({
    queryKey: ['quran-ayah-words', ayah, glossaryLanguage],
    retry: false, staleTime: 3_600_000,
    queryFn: ({ signal }) => load<{ words: AyahWord[] }>(
      '/v1/ayah/' + ayah + '/words/' + glossaryLanguage, signal),
  });
  const words = glossary.data?.words;
  const wordCardAvailable = canUseWordCard(words);

  function playWord(word: AyahWord) {
    const audio = player.current;
    if (!audio || !word.audio) return;
    setAudioError(false);
    audio.src = word.audio;
    void audio.play().catch((cause: unknown) => {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setAudioError(true);
    });
  }

  const tafsir = useQuery({
    queryKey: ['quran-ayah-tafsir', ayah, expanded],
    enabled: expanded !== null, retry: false,
    queryFn: ({ signal }) => load<Tafsir>('/v1/ayah/' + ayah + '/tafsir/' + expanded, signal),
  });

  useEffect(() => {
    const element = dialog.current;
    const priorFocus = document.activeElement;
    if (element && !element.open) element.showModal();
    return () => {
      element?.close();
      if (priorFocus instanceof HTMLElement) priorFocus.focus();
    };
  }, []);

  async function save() {
    setSaving(true);
    setError('');
    try { await onSave(); setSavedHere(true); }
    catch { setError('Couldn’t add this ayah. Please try again.'); }
    finally { setSaving(false); }
  }

  async function bookmark() {
    if (!onBookmark) return;
    setBookmarking(true);
    setError('');
    try { await onBookmark(!bookmarked); }
    catch { setError('Couldn’t update your bookmark. Please try again.'); }
    finally { setBookmarking(false); }
  }

  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    setError('');
    setCardState('idle');
    try { setPhoto(await readPhoto(file)); }
    catch { setError('Couldn’t open that photo. Please try another one.'); }
  }

  function cardTranslation(): { text?: string } {
    const item = translation.data;
    if (!item || language === 'ar') return {};
    const doc = new DOMParser().parseFromString(item.text, 'text/html');
    doc.querySelectorAll('sup, script, style').forEach((node) => node.remove());
    const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
    return text ? { text } : {};
  }

  async function shareAsCard(arabicOnly = false) {
    if (!arabic) return void share();
    setError('');
    setCopied(false);
    setCardState('making');
    try {
      const extra = arabicOnly ? {} : cardTranslation();
      const result = await drawAyahCard({
        key: ayah, arabic, translation: extra.text, size, photo, person: cardPerson(cardName, null, null),
        ...(extra.text && translation.data ? { credit: translation.data.name } : {}),
        ...(!arabicOnly && layout === 'words' && wordCardAvailable ? { words } : {}),
      });
      if ('tooLong' in result) { setCardState(extra.text ? 'too_long' : 'too_long_arabic'); return; }
      const outcome = await shareImage(result.blob, `wmt-ayah-${ayah.replace(':', '-')}.png`, 'Qur’an ' + ayah + ' · We Move Tomorrow');
      if (outcome === 'saved') {
        // No share sheet here: the card is saved, and the ayah's link is copied too.
        await navigator.clipboard?.writeText('https://quran.com/' + ayah).then(() => setCopied(true), () => undefined);
      }
      setCardState(outcome === 'saved' ? 'saved' : 'idle');
    } catch {
      setCardState('idle');
      setError('Couldn’t make the card. You can share the ayah’s link instead.');
    }
  }

  // G-15c: Copy puts the ayah as the API sent it, its translation and where it is from on the clipboard.
  async function copyAyah() {
    setError('');
    setCopiedAyah(false);
    const translated = cardTranslation().text;
    const text = [arabic, translated && translated + (translation.data ? '\n(' + translation.data.name + ')' : ''),
      'Qur’an ' + ayah + ' · ' + surahName(ayah)].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAyah(true);
    } catch {
      setError('Couldn’t copy the ayah. Your browser didn’t allow it.');
    }
  }

  function stepKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (!onStep || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!(event.target instanceof Element) || event.target.closest('input, select, textarea, [role="tab"], [contenteditable="true"]')) return;
    // As on the page: the next ayah is to the left in the Mushaf's right-to-left order.
    const key = event.key === 'ArrowLeft' ? next : event.key === 'ArrowRight' ? previous : null;
    if (!key) return;
    event.preventDefault();
    onStep(key);
  }

  async function share() {
    const url = 'https://quran.com/' + ayah;
    setError('');
    try {
      if (navigator.share) await navigator.share({ title: 'Qur’an ' + ayah, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setError('Couldn’t share the ayah. You can copy its link below.');
    }
  }

  return <dialog ref={dialog} className={s.sheet} aria-labelledby={heading} onKeyDown={stepKeys} onCancel={(event) => {
    event.preventDefault();
    onClose();
  }}>
    <header className={s.header}>
      <div><h2 id={heading}>Ayah {ayah}</h2><p className={s.surahName}>{surahName(ayah)}</p></div>
      <Button variant="secondary" onClick={onClose}>Close</Button>
    </header>
    {onStep && <nav className={s.steps} aria-label="Other ayat">
      <Button variant="secondary" disabled={!next} aria-keyshortcuts="ArrowLeft"
        aria-label={next ? 'Next ayah, ' + next : 'Next ayah, none after this one'} onClick={() => { if (next) onStep(next); }}>
        <span aria-hidden="true">←</span> Next ayah
      </Button>
      <Button variant="secondary" disabled={!previous} aria-keyshortcuts="ArrowRight"
        aria-label={previous ? 'Previous ayah, ' + previous : 'Previous ayah, none before this one'} onClick={() => { if (previous) onStep(previous); }}>
        Previous ayah <span aria-hidden="true">→</span>
      </Button>
    </nav>}
    <p className={s.assistive} aria-live="polite">{ayah !== firstAyah ? 'Ayah ' + ayah + ', ' + surahName(ayah) : ''}</p>
    <Tabs label="Ayah reading view" tabs={[{ id: 'translation', label: 'Ayah' }, { id: 'words', label: 'Word by word' }]}
      value={view} onChange={(next) => { player.current?.pause(); setView(next); }} />
    {view === 'translation' && arabic && <p className={s.arabic} lang="ar" dir="rtl" translate="no">{arabic}</p>}
    {view === 'words' && <section role="tabpanel" aria-label="Word by word">
      {glossary.isPending && <p role="status">Loading words…</p>}
      {glossary.isError && <p role="status">Word meanings are unavailable. <Button variant="secondary"
        onClick={() => void glossary.refetch()}>Try again</Button></p>}
      {words && <ol className={s.wordGrid} dir="rtl">
        {words.map((word) => <li key={word.position}>
          {word.audio ? <button type="button" onClick={() => playWord(word)} className={s.word}
            aria-label={'Play word ' + word.position + ' · ' + word.arabic} lang="ar">{word.arabic}</button>
            : <span className={s.word} lang="ar" translate="no">{word.arabic}</span>}
          {word.meaning && <span dir="auto" className={s.meaning}>{word.meaning}</span>}
        </li>)}
      </ol>}
      {audioError && <p role="status">Couldn’t play this word. Try again.</p>}
    </section>}
    <audio ref={player} preload="none" onError={() => setAudioError(true)} />
    {language !== 'ar' && <section aria-label="Translation">
      {translation.isPending && <p role="status">Loading translation…</p>}
      {translation.isError && <p role="status">Translation is unavailable. <button type="button" onClick={() => void translation.refetch()}>Try again</button></p>}
      {translation.data && <>
        <TranslationText item={translation.data} footnotes />
        <p className={s.credit}>{translation.data.name} · {translation.data.source}</p>
      </>}
    </section>}
    <section className={s.tafsir} aria-labelledby={heading + '-tafsir'}>
      <h3 id={heading + '-tafsir'}>Tafsir</h3>
      {tafsirs.map((option) => <div className={s.commentary} key={option.id}>
        <Button variant="secondary" aria-expanded={expanded === option.id}
          onClick={() => setExpanded(expanded === option.id ? null : option.id)}>{option.label}</Button>
        {expanded === option.id && <>
          {tafsir.isPending && <p role="status">Loading tafsir…</p>}
          {tafsir.isError && <p role="status">Tafsir is unavailable. <button type="button" onClick={() => void tafsir.refetch()}>Try again</button></p>}
          {tafsir.data && <>
            <p className={s.credit}>{tafsir.data.name} · Quran Foundation</p>
            <div lang={tafsir.data.language} dir={tafsir.data.language === 'ar' ? 'rtl' : 'ltr'}>
              <SourceText markup={tafsir.data.text} />
            </div>
          </>}
        </>}
      </div>)}
    </section>
    <div className={s.actions}>
      <Button disabled={saved || savedHere || saving} onClick={() => void save()}>
        {saved || savedHere ? 'Added to revision bank' : saving ? 'Adding…' : 'Add to revision bank'}
      </Button>
      <Button variant="secondary" aria-label={'Copy ayah ' + ayah} onClick={() => void copyAyah()}>Copy</Button>
    </div>
    {!hideCard && <section className={s.share} aria-label="Share">
      <label htmlFor={heading + '-size'}>Card size</label>
      <select id={heading + '-size'} value={size} onChange={(event) => { setSize(event.target.value as CardSize); setCardState('idle'); }}>
        {(Object.keys(CARD_SIZES) as CardSize[]).map((key) => <option key={key} value={key}>{CARD_SIZES[key].label}</option>)}
      </select>
      {wordCardAvailable && <>
        <label htmlFor={heading + '-layout'}>Card layout</label>
        <select id={heading + '-layout'} value={layout} onChange={(event) => {
          setLayout(event.target.value); setCardState('idle');
        }}>
          <option value="words">Word by word</option>
          <option value="plain">Ayah and translation</option>
        </select>
      </>}
      <Button variant="secondary" disabled={cardState === 'making' || (glossary.isPending && Boolean(arabic))}
        onClick={() => void shareAsCard()}>
        {cardState === 'making' ? 'Making the card…' : 'Share card'}
      </Button>
      <Button variant="secondary" onClick={() => picker.current?.click()}>{photo ? 'Change your photo' : 'Add your photo'}</Button>
      {photo && <Button variant="secondary" onClick={() => { setPhoto(null); setCardState('idle'); }}>Remove your photo</Button>}
      <input ref={picker} type="file" accept="image/*" hidden aria-label="Your photo" onChange={(event) => {
        void choosePhoto(event.target.files?.[0]);
        event.target.value = '';
      }} />
      <p>{photo ? 'Your photo is behind the card. It’s only in the picture you share: WMT never gets it.' : 'Your photo stays on your phone. It’s only in the picture you share.'}</p>
      {cardState === 'too_long' && <p role="status">This ayah is too long for one card with its translation.{' '}
        <Button variant="secondary" onClick={() => void shareAsCard(true)}>Share Arabic only</Button>{' '}
        <Button variant="secondary" onClick={() => void share()}>Share the link</Button></p>}
      {cardState === 'too_long_arabic' && <p role="status">This ayah is too long for one card.{' '}
        <Button variant="secondary" onClick={() => void share()}>Share the link</Button></p>}
      {cardState === 'saved' && <p role="status">Card saved to your device.</p>}
    </section>}
    {copied && <p role="status">Ayah link copied.</p>}
    {copiedAyah && <p role="status">Ayah {ayah} copied.</p>}
    {onBookmark && <Button variant="secondary" disabled={bookmarking} aria-pressed={Boolean(bookmarked)}
      onClick={() => void bookmark()}>Bookmark</Button>}
    {error && <p role="alert">{error}</p>}
    {error.includes('share') && <a href={'https://quran.com/' + ayah}>Open the ayah link</a>}
  </dialog>;
}
