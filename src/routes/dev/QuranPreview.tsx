import { useState } from 'react';
import { BottomNav, TabHeader, Tabs } from '../../components/ui';
import { CircleWorkspace } from '../quran/Circle';
import { QuranPersonal } from '../quran/Personal';
import { type CircleDetails, type QuranProgress, type QuranWrite } from '../../lib/quran';
import s from '../quran/Quran.module.css';

const details: CircleDetails = {
  members: ['Mariam', 'Abdullah', 'Yusuf', 'Halimah', 'Zainab'].map((first_name, i) => ({
    first_name, user_id: String(i), member_status: 'active', member_role: i === 2 ? 'checker' : 'member',
    pages: [14, 22, 30, 6, 0][i]!, goal_done: i < 3,
  })),
  checks: [{ id: 'check-1', member_id: '0', checker_id: '2', portion: 'Al-Mulk 10–12', rating: null, feedback: null }],
  meetings: [], notes: [],
};

export function Component() {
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
  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <TabHeader title="Grow" subline="Qur'an, learning and money" unread={0} />
      <Tabs label="Grow sections" tabs={[{ id: 'quran', label: "Qur'an" }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }]}
        value={section} onChange={setSection} />
      {section === 'quran' && <div className={s.body}>
        <QuranPersonal progress={progress} save={save} logs={[
          { id: 'p1', day: '2026-11-28', portion: 'Al-Mulk 10–12', unit: 'ayat', units: 3, firmness: 3, revises: null },
          { id: 'p2', day: '2026-11-12', portion: 'Al-Mulk 1–9', unit: 'ayat', units: 9, firmness: 4, revises: null },
        ]} />
        <section className={s.block}>
          <h2>Qur’an Circle</h2>
          <CircleWorkspace circle={{ id: 'sample', name: 'Ihsan circle', goal: 'Read Surah Al-Kahf together before Jumu’ah.', role: 'member' }}
            details={details} user="0" />
        </section>
      </div>}
      <BottomNav />
    </div>
  );
}
