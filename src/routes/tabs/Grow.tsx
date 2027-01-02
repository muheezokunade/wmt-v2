import { lazy, Suspense } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { TabHeader, Tabs } from '../../components/ui';
import { Quran } from '../quran/Quran';
import { Learn } from '../learn/Learn';
import { MoneyWorkspace } from '../money/Money';
import { useSpace } from '../../app/space';
import { useAdhkaarOpen } from '../../lib/adhkaarPeople';
import { useUnreadCount } from '../../lib/inbox';
import { useMyInitials } from '../../lib/you';

// ADHKAAR: off everywhere until VITE_ADHKAAR is "true". Switched off, a build has neither the tab nor the texts.
const Adhkaar = import.meta.env.VITE_ADHKAAR === 'true' ? lazy(() => import('../adhkaar/AdhkaarTab')) : null;

const sections = (adhkaar: boolean) => [
  { id: 'quran', label: "Qur'an" },
  ...(adhkaar ? [{ id: 'adhkaar', label: 'Adhkaar' }] : []),
  { id: 'learn', label: 'Learn' },
  { id: 'money', label: 'Money' },
];

/** Tab 4 is Grow (Qur'an, Learn, Money), not Learn. */
export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const { section } = useParams();
  const navigate = useNavigate();
  const open = useAdhkaarOpen(useSpace());
  const adhkaar = open === true && Adhkaar !== null;
  const tabs = sections(adhkaar);
  if (open === null && Adhkaar && section === 'adhkaar') return <div aria-busy="true" />; // asking whether it's theirs
  if (!tabs.some((t) => t.id === section)) return <Navigate to="/grow/quran" replace />;
  return (
    <>
      <TabHeader title="Grow" subline={adhkaar ? "Qur'an, adhkaar, learning and money" : "Qur'an, learning and money"} unread={unread} initials={myInitials} />
      <Tabs label="Grow sections" tabs={tabs} value={section as string} onChange={(id) => navigate(`/grow/${id}`)} />
      {section === 'quran' && <Quran />}
      {Adhkaar && section === 'adhkaar' && <Suspense fallback={<div aria-busy="true" />}><Adhkaar /></Suspense>}
      {section === 'learn' && <Learn />}
      {section === 'money' && <MoneyWorkspace overview />}
    </>
  );
}
