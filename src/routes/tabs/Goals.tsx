import { useLocation, useNavigate } from 'react-router-dom';
import { TabHeader, Tabs } from '../../components/ui';
import s from './Tab.module.css';

const VIEWS = [
  { id: '/goals', label: 'This month' },
  { id: '/goals/year', label: 'Year' },
  { id: '/goals/archive', label: 'Archive' },
];

export function Component() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const value = VIEWS.some((v) => v.id === pathname) ? pathname : '/goals';
  return (
    <>
      <TabHeader title="Goals" subline="Your goals this month" unread={0} />
      <Tabs label="Goal views" tabs={VIEWS} value={value} onChange={(id) => navigate(id)} />
      <div className={s.body}>
        <p className={s.empty}>Your monthly goals, year goals and past months appear here.</p>
      </div>
    </>
  );
}
