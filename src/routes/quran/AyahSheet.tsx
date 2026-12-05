import { createElement, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../components/ui';
import type { QuranLanguage, Tafsir, TafsirName, Translation } from '../../lib/quranAyah';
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

export function TranslationCredit({ item }: { item: Translation }) {
  const source = item.source === 'Quran Foundation' ? 'https://quran.foundation/' : 'https://quranenc.com/';
  return <p className={s.credit}>{item.name} · <a href={source}>{item.source}</a>
    {item.version && <> · Version {item.version}</>}</p>;
}

export function AyahSheet({ ayah, arabic, language, load, saved, onSave, onClose }: {
  ayah: string;
  arabic?: string;
  language: QuranLanguage;
  load: Load;
  saved: boolean;
  onSave: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [expanded, setExpanded] = useState<TafsirName | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedHere, setSavedHere] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const translation = useQuery({
    queryKey: ['quran-ayah-translation', ayah, language],
    enabled: language !== 'ar', retry: false,
    queryFn: ({ signal }) => load<Translation>('/v1/ayah/' + ayah + '/translation/' + language, signal),
  });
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

  return <dialog ref={dialog} className={s.sheet} aria-labelledby={heading} onCancel={(event) => {
    event.preventDefault();
    onClose();
  }}>
    <header className={s.header}>
      <h2 id={heading}>Ayah {ayah}</h2>
      <Button variant="secondary" onClick={onClose}>Close</Button>
    </header>
    {arabic && <p className={s.arabic} lang="ar" dir="rtl" translate="no">{arabic}</p>}
    {language !== 'ar' && <section aria-label="Translation">
      {translation.isPending && <p role="status">Loading translation…</p>}
      {translation.isError && <p role="status">Translation is unavailable. <button type="button" onClick={() => void translation.refetch()}>Try again</button></p>}
      {translation.data && <>
        <TranslationText item={translation.data} footnotes />
        <TranslationCredit item={translation.data} />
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
          {tafsir.data && <div lang={tafsir.data.language} dir={tafsir.data.language === 'ar' ? 'rtl' : 'ltr'}>
            <SourceText markup={tafsir.data.text} />
            <p className={s.credit}>{tafsir.data.name} · <a href="https://quran.foundation/">Quran Foundation</a></p>
          </div>}
        </>}
      </div>)}
    </section>
    <div className={s.actions}>
      <Button disabled={saved || savedHere || saving} onClick={() => void save()}>
        {saved || savedHere ? 'Added to revision bank' : saving ? 'Adding…' : 'Add to revision bank'}
      </Button>
      <Button variant="secondary" onClick={() => void share()}>Share</Button>
    </div>
    {copied && <p role="status">Ayah link copied.</p>}
    {error && <p role="alert">{error}</p>}
    {error.includes('share') && <a href={'https://quran.com/' + ayah}>Open the ayah link</a>}
  </dialog>;
}
