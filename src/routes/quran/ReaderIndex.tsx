import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, SubHeader, Tabs, TextLink } from '../../components/ui';
import { juzPages, pageForAyah, readerPage, searchSurahs } from '../../lib/quranIndex';
import { Field } from './QuranForms';
import s from './Quran.module.css';
import indexStyle from './ReaderIndex.module.css';

const tabs = [
  { id: 'surahs', label: 'Surahs' }, { id: 'juz', label: 'Juz' }, { id: 'pages', label: 'Pages' },
];

export function ReaderIndex({ readerTo, from = '' }: { readerTo: string; from?: string }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('surahs');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  function destination(page: number, ayah?: string) {
    const query = new URLSearchParams({ page: String(page) });
    if (from) query.set('from', from);
    if (ayah) query.set('ayah', ayah);
    return readerTo + '?' + query;
  }

  function go(event: FormEvent<HTMLFormElement>, type: 'page' | 'ayah') {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('target') ?? '').trim();
    const ayah = type === 'ayah' ? pageForAyah(value) : null;
    const page = type === 'page' ? readerPage(value) : ayah?.page;
    if (page) navigate(destination(page, ayah?.ayah));
    else setError(type === 'page' ? 'Enter a page from 1 to 604.' : 'Enter a valid surah and ayah, like 2:255.');
  }

  const surahs = searchSurahs(search);
  return <>
    <SubHeader title="Qur’an index" backTo={readerTo + (from ? '?from=' + from : '')} />
    <div className={indexStyle.index}>
      <Tabs label="Find a place in the Qur’an" tabs={tabs} value={tab}
        onChange={(value) => { setTab(value); setError(''); }} />
      {tab === 'surahs' && <section role="tabpanel" aria-label="Surahs" className={s.form}>
        <Field label="Find a surah" help="Search by its name or number.">
          {(id) => <input id={id} value={search} onChange={(event) => setSearch(event.target.value)} type="search" />}
        </Field>
        {surahs.length ? <ul className={indexStyle.links}>
          {surahs.map(({ name, surah }) => <li key={surah}>
            <TextLink to={destination(pageForAyah(surah + ':1')!.page)}>{surah}. {name}</TextLink>
          </li>)}
        </ul> : <p role="status">No surahs match your search.</p>}
      </section>}
      {tab === 'juz' && <section role="tabpanel" aria-label="Juz">
        <ul className={indexStyle.links}>{juzPages.map((page, index) =>
          <li key={index}><TextLink to={destination(page)}>Juz {index + 1} · Page {page}</TextLink></li>)}</ul>
      </section>}
      {tab === 'pages' && <section role="tabpanel" aria-label="Pages" className={s.form}>
        <form className={s.form} onSubmit={(event) => go(event, 'page')}>
          <Field label="Page number" help="Enter a number from 1 to 604.">
            {(id) => <input id={id} name="target" type="text" inputMode="numeric" required />}
          </Field>
          <Button type="submit">Go to page</Button>
        </form>
        <form className={s.form} onSubmit={(event) => go(event, 'ayah')}>
          <Field label="Ayah reference" help="Enter the surah and ayah, separated by a colon, like 2:255.">
            {(id) => <input id={id} name="target" type="text" placeholder="2:255" required />}
          </Field>
          <Button type="submit" variant="secondary">Go to ayah</Button>
        </form>
        {error && <p role="alert">{error}</p>}
      </section>}
    </div>
  </>;
}

export function Component() {
  const [parameters] = useSearchParams();
  return <ReaderIndex readerTo="/grow/quran/read" from={parameters.get('from') === 'today' ? 'today' : ''} />;
}
