import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { TabHeader, Tabs } from '../../components/ui';
import { Quran } from '../quran/Quran';
import { Learn } from '../learn/Learn';
import { MoneyWorkspace } from '../money/Money';
import { useUnreadCount } from '../../lib/inbox';
import { useMyInitials } from '../../lib/you';

const SECTIONS = [
  { id: 'quran', label: "Qur'an" },
  { id: 'learn', label: 'Learn' },
  { id: 'money', label: 'Money' },
];

/** Tab 4 is Grow (Qur'an, Learn, Money), not Learn. */
export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const { section } = useParams();
  const navigate = useNavigate();
  if (!SECTIONS.some((t) => t.id === section)) return <Navigate to="/grow/quran" replace />;
  return (
    <>
      <TabHeader title="Grow" subline="Qur'an, learning and money" unread={unread} initials={myInitials} />
      <Tabs label="Grow sections" tabs={SECTIONS} value={section as string} onChange={(id) => navigate(`/grow/${id}`)} />
      {section === 'quran' && <Quran />}
      {section === 'learn' && <Learn />}
      {section === 'money' && <MoneyWorkspace overview />}
    </>
  );
}
