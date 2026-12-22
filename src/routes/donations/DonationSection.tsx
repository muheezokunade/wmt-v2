import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadError, ButtonLink, SegmentedControl, Skeleton } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { donationNaira, dueBy, useMissedDonations, type DonationData, type DonationPeriod } from '../../lib/missedDonations';
import { useSpace } from '../../app/space';
import { CardOffer } from '../../components/CardOffer';
import { useShareCard } from '../../components/useShareCard';
import { useAuth } from '../../lib/auth';
import type { CardPerson } from '../../lib/cardCanvas';
import { givingCard } from '../../lib/shareCard';
import { useMyShareCards, type MyShareCards } from '../../lib/shareCards';
import s from './Donations.module.css';

const periods: { id: DonationPeriod; name: string }[] = [
  { id: 'today', name: 'Today' }, { id: 'month', name: 'This month' }, { id: 'all', name: 'All time' },
];

const givingMonth = (month: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}T12:00:00Z`));

export function DonationSectionView({ data, history, upload, giving, sample }: {
  data: DonationData; history: string; upload: (id: string) => string;
  /** CARD-02: what everyone in the Space has given, once at least three members have. */
  giving?: MyShareCards['giving'];
  sample?: CardPerson;
}) {
  const { share, sheet } = useShareCard(sample);
  const [period, setPeriod] = useState<DonationPeriod>('month');
  const total = data.periods[period];
  return (
    <section className={s.donations} aria-labelledby="donated-title">
      <div className={s.head}>
        <h2 id="donated-title">Donated for missed days</h2>
        <Link to={history} className={s.history}>History<ChevronIcon /></Link>
      </div>
      <SegmentedControl label="Donation period" options={periods} value={period} onChange={setPeriod} />
      <div role="status">
        <p className={s.total}>{donationNaira(total.amount)}</p>
        <p className={s.muted}>{total.count} confirmed {total.count === 1 ? 'donation' : 'donations'}</p>
      </div>
      {/* UI audit finding 22: a money obligation with a deadline is a card, not a footnote. */}
      {data.unpaid && <div className={s.dueCard} role="note">
        <div className={s.dueText}>
          <p>{donationNaira(data.unpaid.amount_kobo)} donation {dueBy(new Date(data.unpaid.due_at), data.time_zone)}</p>
          <p className={s.how}>Give {donationNaira(data.unpaid.amount_kobo)} to a charity of your choice, then send your proof.</p>
        </div>
        <ButtonLink variant="secondary" to={upload(data.unpaid.id)}>I’ve paid: add proof</ButtonLink>
      </div>}
      {data.awaiting > 0 && <p className={s.muted}>{data.awaiting} {data.awaiting === 1 ? 'proof is' : 'proofs are'} waiting for confirmation.</p>}
      {giving && <CardOffer text={`WMT members gave ${donationNaira(giving.total_kobo)} in ${givingMonth(giving.month)}.`} label="Share what WMT members gave"
        onShare={() => share(givingCard({ month: giving.month, totalKobo: Number(giving.total_kobo) }))} />}
      {sheet}
    </section>
  );
}

export function DonationSection() {
  const query = useMissedDonations();
  const giving = useMyShareCards(useSpace().id, useAuth().user?.id).giving;
  if (notLoaded(query)) return <LoadError what="your donations" reads={[query]} />;
  if (!query.data) return <Skeleton width="100%" height={160} />;
  return <DonationSectionView data={query.data} giving={giving} history="/grow/money/donations" upload={(id) => '/today/item/' + id + '?from=money'} />;
}
