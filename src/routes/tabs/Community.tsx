import { useSearchParams } from 'react-router-dom';
import { ButtonLink, TabHeader, Tabs } from '../../components/ui';
import s from './Tab.module.css';
import { useUnreadCount } from '../../lib/inbox';

const SECTIONS = [
  { id: 'rant', label: 'Rant' },
  { id: 'dua', label: "Du'a" },
  { id: 'seasons', label: 'Seasons' },
  { id: 'wins', label: 'Wins' },
  { id: 'deeds', label: 'Good deeds' },
  { id: 'family', label: 'Family' },
];

export function Component() {
  const unread = useUnreadCount();
  const [params, setParams] = useSearchParams();
  const tab = SECTIONS.some((t) => t.id === params.get('tab')) ? (params.get('tab') as string) : 'rant';
  return (
    <>
      <TabHeader title="Community" subline="Your family and all of WMT" unread={unread} />
      <Tabs label="Community sections" tabs={SECTIONS} value={tab} onChange={(id) => setParams({ tab: id }, { replace: true })} />
      <div className={s.body}>
        {tab === 'family' && (
          <div style={{ marginTop: 16 }}>
            <ButtonLink to="/community/family" block>
              Open your family
            </ButtonLink>
          </div>
        )}
        <p className={s.empty}>Posts from your family and all of WMT appear here.</p>
      </div>
    </>
  );
}
