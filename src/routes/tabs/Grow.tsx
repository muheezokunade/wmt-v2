import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { TabHeader, Tabs } from '../../components/ui';
import s from './Tab.module.css';
import { MoneyWorkspace } from '../money/Money';
import { useUnreadCount } from '../../lib/inbox';

const SECTIONS = [
  { id: 'quran', label: "Qur'an" },
  { id: 'learn', label: 'Learn' },
  { id: 'money', label: 'Money' },
];

/** Tab 4 is Grow (Qur'an, Learn, Money), not Learn. */
export function Component() {
  const unread = useUnreadCount();
  const { section } = useParams();
  const navigate = useNavigate();
  if (!SECTIONS.some((t) => t.id === section)) return <Navigate to="/grow/quran" replace />;
  return (
    <>
      <TabHeader title="Grow" subline="Qur'an, learning and money" unread={unread} />
      <Tabs label="Grow sections" tabs={SECTIONS} value={section as string} onChange={(id) => navigate(`/grow/${id}`)} />
      {section === 'money' ? <MoneyWorkspace overview /> : <div className={s.body}>
        <p className={s.empty}>Your Qur'an, courses and money appear here.</p>
      </div>}
    </>
  );
}
