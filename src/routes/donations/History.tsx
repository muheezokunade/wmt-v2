import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { LoadError, Button, Row, ScreenSkeleton, SubHeader } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { dateLabel, donationNaira, useMissedDonations, type DonationData } from '../../lib/missedDonations';
import s from './Donations.module.css';

const status = { open: 'Proof needed', submitted: 'Awaiting confirmation', confirmed: 'Confirmed', bailed_out: 'Cleared with coins', void: 'Waived' } as const;

export function DonationHistoryView({ data, page, onPage, back, upload }: {
  data: DonationData; page: number; onPage: (page: number) => void; back: string; upload: (id: string) => string;
}) {
  return <>
    <SubHeader title="Donation history" backTo={back} />
    <div className={s.body}>
      {data.history.length ? <div className={s.lookGroup}>{data.history.map((item) => (
        <Row key={item.id} title={'Missed day · ' + dateLabel(item.day)}
          subline={(item.status === 'open' ? <span className={s.needed}>{status.open}</span> : status[item.status] + (item.proof_date ? ' · Proof sent ' + dateLabel(item.proof_date) : ''))}
          value={item.status === 'open' ? <span className={s.open}>{donationNaira(item.amount_kobo)}<ChevronIcon /></span> : donationNaira(item.amount_kobo)} to={item.status === 'open' ? upload(item.id) : undefined} />
      ))}</div> : <p>No missed-day donations yet.</p>}
      {(page > 1 || data.more) && <nav className={s.paging} aria-label="Donation history pages">
        <Button variant="secondary" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span>Page {page}</span>
        <Button variant="secondary" disabled={!data.more} onClick={() => onPage(page + 1)}>Next</Button>
      </nav>}
    </div>
  </>;
}

export function Component() {
  const [page, setPage] = useState(1);
  const query = useMissedDonations(page);
  if (!query.data) return <>
    <SubHeader title="Donation history" backTo="/grow/money" />
    <div className={s.body}>
      {notLoaded(query) ? <LoadError what="your donations" reads={[query]} /> : <ScreenSkeleton label="Loading donation history" hero={false} rows={5} />}
    </div>
  </>;
  return <DonationHistoryView data={query.data} page={page} onPage={setPage} back="/grow/money"
    upload={(id) => '/today/item/' + id + '?from=donations'} />;
}
