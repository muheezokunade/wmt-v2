import { InstallCard } from '../../app/InstallCard';
import { TabHeader } from '../../components/ui';
import s from './Tab.module.css';

const today = () => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

export function Component() {
  return (
    <>
      <TabHeader title="Today" subline={today()} unread={0} />
      <div className={s.body}>
        <InstallCard />
        <p className={s.empty}>Your tasks, the prayer arc and your next step appear here once your month is set.</p>
      </div>
    </>
  );
}
