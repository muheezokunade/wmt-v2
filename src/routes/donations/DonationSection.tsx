import { useState } from 'react';
import { ButtonLink, SegmentedControl, Skeleton, TextLink } from '../../components/ui';
import { donationNaira, useMissedDonations, type DonationData, type DonationPeriod } from '../../lib/missedDonations';
import s from './Donations.module.css';
import { formatDateTimeIn } from '../../lib/time';

const periods: { id: DonationPeriod; name: string }[] = [
  { id: 'today', name: 'Today' }, { id: 'month', name: 'This month' }, { id: 'all', name: 'All time' },
];

export function DonationSectionView({ data, history, upload }: {
  data: DonationData; history: string; upload: (id: string) => string;
}) {
  const [period, setPeriod] = useState<DonationPeriod>('month');
  const total = data.periods[period];
  const due = data.unpaid && formatDateTimeIn(new Date(data.unpaid.due_at), data.time_zone);
  return (
    <section className={s.donations} aria-labelledby="donated-title">
      <div className={s.head}>
        <h2 id="donated-title">Donated for missed days</h2>
        <TextLink to={history}>History</TextLink>
      </div>
      <SegmentedControl label="Donation period" options={periods} value={period} onChange={setPeriod} />
      <div role="status">
        <p className={s.total}>{donationNaira(total.amount)}</p>
        <p className={s.muted}>{total.count} confirmed {total.count === 1 ? 'donation' : 'donations'} for missed commitments</p>
      </div>
      {/* UI audit finding 22: a money obligation with a deadline is a card, not a footnote. */}
      {data.unpaid && <div className={s.dueCard} role="note">
        <p className={s.dueText}>{donationNaira(data.unpaid.amount_kobo)} donation due {due}</p>
        <ButtonLink variant="secondary" to={upload(data.unpaid.id)}>Mark as paid</ButtonLink>
      </div>}
      {data.awaiting > 0 && <p className={s.muted}>{data.awaiting} {data.awaiting === 1 ? 'proof is' : 'proofs are'} waiting for confirmation.</p>}
    </section>
  );
}

export function DonationSection() {
  const query = useMissedDonations();
  if (query.isError) return <p className={s.muted} role="alert">Could not load missed-day donations.</p>;
  if (!query.data) return <Skeleton width="100%" height={160} />;
  return <DonationSectionView data={query.data} history="/grow/money/donations" upload={(id) => '/today/item/' + id + '?from=money'} />;
}
