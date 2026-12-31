import { createElement, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, SegmentedControl, Tabs } from '../../components/ui';
import type { AyahWord, QuranLanguage, Tafsir, TafsirName, Translation } from '../../lib/quranAyah';
import { useQuranText } from '../../lib/quranFont';
import { ayahName, surahName } from '../../lib/surahNames';
import { AyahShare } from './AyahShare';
import './quranFont.css';
import s from './AyahSheet.module.css';

type Load = <T>(path: string, signal: AbortSignal) => Promise<T>;
const tafsirs: { id: TafsirName; name: string }[] = [
  { id: 'ibn-kathir', name: 'Ibn Kathir' }, { id: 'sadi', name: 'As-Sa’di' },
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
  const [audioError, setAudioError] = useState(false);
  const [tafsirOpen, setTafsirOpen] = useState(false);
  const [source, setSource] = useState<TafsirName>('ibn-kathir');
  const tafsirArea = useRef<HTMLElement>(null);
  const [saving, setSaving] = useState(false);
  const [bookmarking, setBookmarking] = useState(false);
  const [savedHere, setSavedHere] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedAyah, setCopiedAyah] = useState(false);
  // N-74: Share is a step of its own, with the card to look at first (CARD-02).
  const [sharing, setSharing] = useState(false);
  // G-15c: Next and Previous keep the sheet open on another ayah, so what belonged to the last one is cleared.
  const [shownAyah, setShownAyah] = useState(ayah);
  const [firstAyah] = useState(ayah);
  if (shownAyah !== ayah) {
    setShownAyah(ayah);
    setSavedHere(false); setError(''); setCopied(false); setCopiedAyah(false);  setAudioError(false);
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
  const drawn = useQuranText();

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
    queryKey: ['quran-ayah-tafsir', ayah, source],
    enabled: tafsirOpen, retry: false,
    queryFn: ({ signal }) => load<Tafsir>('/v1/ayah/' + ayah + '/tafsir/' + source, signal),
  });

  // It opens under the actions, which may be at the foot of the sheet. Once only: another ayah or another tafsir
  // leaves the sheet where they've scrolled it.
  const toTafsir = useRef(false);
  const tafsirRead = !tafsir.isPending;
  useEffect(() => {
    if (!tafsirOpen || !toTafsir.current) return;
    tafsirArea.current?.scrollIntoView?.({ block: 'nearest' });
    if (tafsirRead) toTafsir.current = false;
  }, [tafsirOpen, tafsirRead]);

  useEffect(() => {
    const element = dialog.current;
    const priorFocus = document.activeElement;
    if (element && !element.open) element.showModal();
    element?.focus(); // The sheet itself, so no button opens with a focus ring (P-32).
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

  function cardTranslation(): { text?: string } {
    const item = translation.data;
    if (!item || language === 'ar') return {};
    const doc = new DOMParser().parseFromString(item.text, 'text/html');
    doc.querySelectorAll('sup, script, style').forEach((node) => node.remove());
    const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
    return text ? { text } : {};
  }

  /** The ayah as the API sent it, its translation and where it is from. */
  function ayahText() {
    const translated = cardTranslation().text;
    return [arabic, translated && translated + (translation.data ? '\n(' + translation.data.name + ')' : ''),
      'Qur’an ' + ayah + ' · ' + surahName(ayah)].filter(Boolean).join('\n\n');
  }

  // G-15c: Copy puts all of that on the clipboard.
  async function copyAyah() {
    setError('');
    setCopiedAyah(false);
    try {
      await navigator.clipboard.writeText(ayahText());
      setCopiedAyah(true);
    } catch {
      setError('Couldn’t copy the ayah. Your browser didn’t allow it.');
    }
  }

  function stepKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (!onStep || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!(event.target instanceof Element) || event.target.closest('input, select, textarea, [role="tab"], [role="radiogroup"], [contenteditable="true"]')) return;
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

  return <dialog ref={dialog} className={s.sheet} tabIndex={-1} aria-labelledby={heading} onKeyDown={stepKeys} onCancel={(event) => {
    event.preventDefault();
    // Escape closes the card first, then the ayah.
    if (sharing) setSharing(false);
    else onClose();
  }}>
    <header className={s.header}>
      <h2 id={heading}>{ayahName(ayah)}</h2>
      {onBookmark && <Button variant="secondary" disabled={bookmarking} aria-pressed={Boolean(bookmarked)}
        className={s.bookmark} onClick={() => void bookmark()}>Bookmark</Button>}
      <button type="button" className={s.close} aria-label="Close" onClick={onClose}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </header>
    {onStep && <nav className={s.steps} aria-label="Other ayat">
      <Button variant="secondary" disabled={!next} aria-keyshortcuts="ArrowLeft"
        aria-label={next ? 'Next ayah, ' + ayahName(next) : 'Next ayah, none after this one'} onClick={() => { if (next) onStep(next); }}>
        <span aria-hidden="true">←</span> Next ayah
      </Button>
      <Button variant="secondary" disabled={!previous} aria-keyshortcuts="ArrowRight"
        aria-label={previous ? 'Previous ayah, ' + ayahName(previous) : 'Previous ayah, none before this one'} onClick={() => { if (previous) onStep(previous); }}>
        Previous ayah <span aria-hidden="true">→</span>
      </Button>
    </nav>}
    <p className={s.assistive} aria-live="polite">{ayah !== firstAyah ? ayahName(ayah) : ''}</p>
    <Tabs label="Ayah reading view" tabs={[{ id: 'translation', label: 'Ayah' }, { id: 'words', label: 'Word by word' }]}
      value={view} onChange={(next) => { player.current?.pause(); setView(next); }} />
    {view === 'translation' && arabic && <p className={s.arabic} lang="ar" dir="rtl" translate="no">{drawn(arabic)}</p>}
    {view === 'words' && <section role="tabpanel" aria-label="Word by word">
      {glossary.isPending && <p role="status">Loading words…</p>}
      {glossary.isError && <p role="status">Word meanings are unavailable. <Button variant="secondary"
        onClick={() => void glossary.refetch()}>Try again</Button></p>}
      {words && <ol className={s.wordGrid} dir="rtl">
        {words.map((word) => <li key={word.position}>
          {word.audio ? <button type="button" onClick={() => playWord(word)} className={s.word}
            aria-label={'Play word ' + word.position + ' · ' + word.arabic} lang="ar">{drawn(word.arabic)}</button>
            : <span className={s.word} lang="ar" translate="no">{drawn(word.arabic)}</span>}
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
    <div className={s.actions + (hideCard ? ' ' + s.three : '')} role="group" aria-label={'With ' + ayahName(ayah)}>
      <Button variant="secondary" aria-expanded={tafsirOpen} onClick={() => { toTafsir.current = !tafsirOpen; setTafsirOpen(!tafsirOpen); }}>Tafsir</Button>
      <Button variant="secondary" disabled={saved || savedHere || saving} onClick={() => void save()}>
        {saved || savedHere ? 'Saved for revision' : saving ? 'Saving…' : 'Save for revision'}
      </Button>
      <Button variant="secondary" aria-label={'Copy ' + ayahName(ayah)} onClick={() => void copyAyah()}>Copy</Button>
      {!hideCard && <Button disabled={Boolean(arabic) && (glossary.isPending || (language !== 'ar' && translation.isPending))}
        onClick={() => { setError(''); setCopied(false); if (arabic) setSharing(true); else void share(); }}>Share</Button>}
    </div>
    {copied && <p role="status">Ayah link copied.</p>}
    {copiedAyah && <p role="status">{ayahName(ayah)} copied.</p>}
    {error && <p role="alert">{error}</p>}
    {error.includes('share') && <a href={'https://quran.com/' + ayah}>Open the ayah link</a>}
    {tafsirOpen && <section ref={tafsirArea} className={s.tafsir} aria-labelledby={heading + '-tafsir'}>
      <h3 id={heading + '-tafsir'}>Tafsir</h3>
      <SegmentedControl label="Whose tafsir" options={tafsirs} value={source} onChange={setSource} />
      {tafsir.isPending && <p role="status">Loading tafsir…</p>}
      {tafsir.isError && <p role="status">Tafsir is unavailable. <button type="button" onClick={() => void tafsir.refetch()}>Try again</button></p>}
      {tafsir.data && <>
        <p className={s.credit}>{tafsir.data.name} · Quran Foundation</p>
        <div lang={tafsir.data.language} dir={tafsir.data.language === 'ar' ? 'rtl' : 'ltr'}>
          <SourceText markup={tafsir.data.text} />
        </div>
      </>}
    </section>}
    {/* Nothing it does moves the ayah behind it: arrow keys and Escape stay in the card's sheet. */}
    {sharing && arabic && <div onKeyDown={(event) => event.stopPropagation()}>
      <AyahShare ayah={ayah} arabic={arabic} words={words} translation={cardTranslation().text} credit={translation.data?.name}
        name={cardName} text={ayahText()} onClose={() => setSharing(false)}
        // No share sheet here: the card is saved, and the ayah's link is copied too.
        onSaved={() => { void navigator.clipboard?.writeText('https://quran.com/' + ayah).then(() => setCopied(true), () => undefined); }} />
    </div>}
  </dialog>;
}
