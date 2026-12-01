import { useNavigate } from 'react-router-dom';
import { InstallCard } from '../../app/InstallCard';
import { Row, TabHeader } from '../../components/ui';
import { signOut, useAuth } from '../../lib/auth';
import s from './Tab.module.css';

export function Component() {
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <TabHeader title="You" subline="Your profile, belt and settings" unread={0} settingsTo="/you/settings" />
      <div className={s.body}>
        <InstallCard alwaysOffer />
        <Row title="Leave and grace" subline="Leave days, pardons and support" />
        <Row title="Membership" subline="Plan, payments and receipts" />
        <Row title="Settings and covenant" subline="Reminders, privacy, the rulebook" />
        <Row
          title="Sign out"
          subline={auth.user?.email ?? undefined}
          onClick={async () => {
            await signOut();
            navigate('/signin', { replace: true });
          }}
        />
      </div>
    </>
  );
}
