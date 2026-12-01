import { InstallCard } from '../../app/InstallCard';
import { Row, TabHeader } from '../../components/ui';
import s from './Tab.module.css';

export function Component() {
  return (
    <>
      <TabHeader title="You" subline="Your profile, belt and settings" unread={0} settingsTo="/you/settings" />
      <div className={s.body}>
        <InstallCard alwaysOffer />
        <Row title="Leave and grace" subline="Leave days, pardons and support" />
        <Row title="Membership" subline="Plan, payments and receipts" />
        <Row title="Settings and covenant" subline="Reminders, privacy, the rulebook" />
      </div>
    </>
  );
}
