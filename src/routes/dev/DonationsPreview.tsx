import { useParams } from 'react-router-dom';
import { BottomNav, Button, SubHeader, TabHeader } from '../../components/ui';
import type { DonationData } from '../../lib/missedDonations';
import { DonationSectionView } from '../donations/DonationSection';
import { DonationHistoryView } from '../donations/History';
import s from '../donations/Donations.module.css';

const base = '/dev/donations';
const data: DonationData = {
  today: '2026-11-30', time_zone: 'Africa/Lagos',
  periods: { today: { count: 1, amount: '500000' }, month: { count: 2, amount: '1000000' }, all: { count: 3, amount: '1500000' } },
  unpaid: { id: 'sample', day: '2026-11-29', due_at: '2026-12-02T22:00:00Z', amount_kobo: 500000, status: 'open', proof_date: null },
  awaiting: 0, more: false,
  history: [
    { id: 'sample', day: '2026-11-29', due_at: '2026-12-02T22:00:00Z', amount_kobo: 500000, status: 'open', proof_date: null },
    { id: 'nov', day: '2026-11-25', due_at: '2026-11-28T22:00:00Z', amount_kobo: 500000, status: 'confirmed', proof_date: '2026-11-26' },
  ],
};

export function Component() {
  const { screen } = useParams();
  return <div style={{ maxWidth: 850, margin: '0 auto' }}>
    {screen === 'history' ? <DonationHistoryView data={data} page={1} onPage={() => {}} back={base} upload={() => base + '/proof'} />
      : screen === 'proof' ? <>
        <SubHeader title="Donation" subline="For a missed day" backTo={base} />
        <div className={s.body}>
          <h2>Upload the proof</h2>
          <label>Choose a photo or PDF <input type="file" accept="image/*,application/pdf" /></label>
          <Button disabled>Send proof</Button>
        </div>
      </> : <>
        <TabHeader title="Grow" subline="Money" unread={0} />
        <div className={s.body}>
          <DonationSectionView data={data} history={base + '/history'} upload={() => base + '/proof'} />
        </div>
      </>}
    <BottomNav />
  </div>;
}
