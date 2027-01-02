import { useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BottomNav, SubHeader, TabHeader, Tabs } from '../../components/ui';
import { isSet, SET_NAME } from '../../lib/adhkaar';
import type { readerContent } from '../../lib/quranReader';
import { Adhkaar, Everyday } from '../adhkaar/Adhkaar';
import { Counter } from '../adhkaar/Counter';
import { Finished, Say } from '../adhkaar/Say';
import { PREVIEW_PAGES, PREVIEW_SURAHS } from './quranPreviewPages';

const BASE = '/dev/adhkaar';
const TABS = [{ id: 'quran', label: "Qur'an" }, { id: 'adhkaar', label: 'Adhkaar' }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }];

/** The preview reader's own page 604 (the last three surahs). Any other page shows what a phone says when it hasn't got it. */
const load: typeof readerContent = async <T,>(path: string) => {
  const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
  if (!PREVIEW_PAGES[page]) throw new Error('not in the preview');
  return { page, juz: 30, verses: PREVIEW_PAGES[page], surahs: PREVIEW_SURAHS[page] } as T;
};

/** /dev/adhkaar, /morning, /everyday, /everyday/everyday-5, /done and /skipped, on a made-up phone. */
export function Component() {
  const { screen, id: named } = useParams();
  const state = useLocation().state as { dua?: string; find?: string } | null;
  const id = named === 'one' ? state?.dua : named;
  const go = useNavigate();
  const [query] = useSearchParams();
  const [now] = useState(() => {
    const at = new Date();
    const [hour, minute] = (query.get('at') ?? '09:00').split(':').map(Number);
    at.setHours(hour ?? 9, minute ?? 0, 0, 0);
    return at;
  });
  if (screen === 'done' || screen === 'skipped') {
    return <main><Finished set="morning" said={screen === 'done' ? 19 : 17} total={19} onSkipped={() => go(BASE + '/morning')} onBack={() => go(BASE)} /></main>;
  }
  if (named === 'counter') return <main><Counter user="preview" base={BASE} /></main>;
  if (screen === 'everyday' && !id) return <main><SubHeader title={SET_NAME.everyday} backTo={BASE} /><Everyday user="preview" base={BASE} /></main>;
  if (isSet(screen)) return <main><Say key={screen + (id ?? '')} user="preview" set={screen} base={BASE} now={() => now} load={load} find={state?.find} {...(id ? { only: id } : {})} /></main>;
  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
      <TabHeader title="Grow" subline="Qur'an, adhkaar, learning and money" unread={0} />
      <Tabs label="Grow sections" tabs={TABS} value="adhkaar" onChange={() => undefined} />
      <Adhkaar user="preview" base={BASE} now={now} load={load} />
      <div style={{ position: 'sticky', bottom: 0, marginTop: 'auto' }}><BottomNav at="/grow" /></div>
    </main>
  );
}
