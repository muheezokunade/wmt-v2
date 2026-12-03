import { useState } from 'react';
import { Button, TextLink } from '../../components/ui';
import { donationNaira, useMissedDonations, type DonationData, type DonationPeriod } from '../../lib/missedDonations';
import s from './Donations.module.css';

const periods: { id: DonationPeriod; name: string }[] = [
  { id: 'today', name: 'Today' }, { id: 'month', name: 'This month' }, { id: 'all', name: 'All time' },
];

export function DonationSectionView({ data, history, upload }: {
  data: DonationData; history: string; upload: (id: string) => string;
}) {
  const [period, setPeriod] = useState<DonationPeriod>('month');
  const total = data.periods[period];
  const due = data.unpaid && new Intl.DateTimeFormat('en-GB', {
    timeZone: data.time_zone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(new Date(data.unpaid.due_at));
  return (
    <section className={s.donations} aria-labelledby="donated-title">
      <div className={s.head}>
        <h2 id="donated-title">Donated for missed days</h2>
        <TextLink to={history}>History</TextLink>
      </div>
      <div role="group" aria-label="Donation period" className={s.periods}>
        {periods.map((item) => <Button key={item.id} variant={period === item.id ? 'primary' : 'soft'}
          aria-pressed={period === item.id} onClick={() => setPeriod(item.id)}>{item.name}</Button>)}
      </div>
      <div role="status">
        <p className={s.total}>{donationNaira(total.amount)}</p>
        <p className={s.muted}>{total.count} confirmed {total.count === 1 ? 'donation' : 'donations'} for missed commitments</p>
      </div>
      {data.unpaid && <p className={s.due}>
        {donationNaira(data.unpaid.amount_kobo)} due by {due} · <TextLink to={upload(data.unpaid.id)}>Mark as paid</TextLink>
      </p>}
      {data.awaiting > 0 && <p className={s.muted}>{data.awaiting} {data.awaiting === 1 ? 'proof is' : 'proofs are'} waiting for confirmation.</p>}
    </section>
  );
}

export function DonationSection() {
  const query = useMissedDonations();
  if (query.isError) return <p className={s.muted} role="alert">Could not load missed-day donations.</p>;
  if (!query.data) return <p className={s.muted} role="status">Loading missed-day donations…</p>;
  return <DonationSectionView data={query.data} history="/grow/money/donations" upload={(id) => '/today/item/' + id + '?from=money'} />;
}
