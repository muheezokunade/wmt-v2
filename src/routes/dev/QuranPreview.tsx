import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { BottomNav, SubHeader, TabHeader, Tabs } from '../../components/ui';
import { CircleChecks, CircleWorkspace } from '../quran/Circle';
import { QuranPersonal, QuranRevision } from '../quran/Personal';
import { MushafReader } from '../quran/Reader';
import type { readerContent, ReaderSettings } from '../../lib/quranReader';
import { type CircleDetails, type HifdhLog, type QuranCircle, type QuranProgress, type QuranWrite } from '../../lib/quran';
import s from '../quran/Quran.module.css';

const details: CircleDetails = {
  members: ['Mariam', 'Abdullah', 'Yusuf', 'Halimah', 'Zainab'].map((first_name, i) => ({
    first_name, user_id: String(i), member_status: 'active', member_role: i === 0 ? 'checker' : 'member',
    pages: [14, 22, 30, 6, 0][i]!, goal_done: i < 3,
  })),
  checks: [{ id: 'check-1', member_id: '2', checker_id: '0', portion: 'Al-Mulk 10–12', rating: null, feedback: null, revision_due_on: null }],
  meetings: [], notes: [],
};

const logs: HifdhLog[] = [
  { id: 'p1', day: '2026-11-28', portion: 'Al-Mulk 10–12', unit: 'ayat', units: 3, firmness: 3, revises: null },
  { id: 'p2', day: '2026-11-12', portion: 'Al-Mulk 1–9', unit: 'ayat', units: 9, firmness: 4, revises: null },
];
const circle: QuranCircle = { id: 'sample', name: 'Ihsan circle', goal: 'Read Surah Al-Kahf together before Jumu’ah.', role: 'checker' };

// A short, local preview fixture. No provider credentials or responses are used here.
const readerPreview: typeof readerContent = async <T,>(path: string) => {
  if (path === '/v1/reciters') return [] as T;
  const page = Number(path.split('/').at(-1));
  return { page, juz: page === 604 ? 30 : 1, verses: page === 604
    ? [{ key: '112:1', text: 'قُلْ هُوَ اللَّهُ أَحَدٌ', translation: 'Say: He is Allah, the One.', audio: null }]
    : [{ key: '1:1', text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', translation: 'In the name of Allah, the Most Compassionate, the Most Merciful.', audio: null }],
  } as T;
};

export function Component() {
  const { screen } = useParams();
  const [preferences, setPreferences] = useState<ReaderSettings>();
  const [section, setSection] = useState('quran');
  const [progress, setProgress] = useState<QuranProgress>({
    today: '2026-11-30', start_page: 1, page: 134, today_pages: 0, month_pages: 46, monthly_goal: 60,
    focus: 'Surah Al-Mulk', unit: 'ayat', target: 30, memorised: 12, streak: 4,
  });
  const save: QuranWrite = async (action, args) => {
    if (action === 'log_quran_pages') {
      const pages = Number(args.p_pages);
      setProgress((previous) => ({
        ...previous, today_pages: pages, month_pages: previous.month_pages - previous.today_pages + pages,
        page: 1 + (previous.page - 1 - previous.today_pages + pages + 604) % 604,
      }));
    }
  };
  if (screen === 'read') return <MushafReader data={{ progress: { ...progress, page: 604 }, preferences, action: null, actions: [] }}
    backTo="/dev/quran" load={readerPreview} onSettings={async (value) => setPreferences(value)} onLink={async () => undefined} onSave={async () => undefined}
    onReload={() => undefined} />;
  if (screen === 'revision' || screen === 'check') return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <SubHeader title={screen === 'revision' ? 'Revision' : 'Recitation check'} subline={circle.name} backTo="/dev/quran" />
      <div className={s.body}>
        {screen === 'revision' ? <QuranRevision progress={progress} logs={logs} user="0" save={save} />
          : <CircleChecks circle={circle} details={details} user="0" save={save} />}
      </div>
      <BottomNav />
    </div>
  );

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <TabHeader title="Grow" subline="Qur'an, learning and money" unread={0} />
      <Tabs label="Grow sections" tabs={[{ id: 'quran', label: "Qur'an" }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }]}
        value={section} onChange={setSection} />
      {section === 'quran' && <div className={s.body}>
        <QuranPersonal progress={progress} save={save} revisionTo="/dev/quran/revision" readerTo="/dev/quran/read" />
        <section className={s.block}>
          <h2>Qur’an Circle</h2>
          <CircleWorkspace circle={circle}
            details={details} user="0" checkTo="/dev/quran/check" />
        </section>
      </div>}
      <BottomNav />
    </div>
  );
}
