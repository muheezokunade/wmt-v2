import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { EmptyState, LoadError, TextButton } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { coinEntries, coinLine, dayName, useMyCoinHistory } from '../../lib/history';
import { count } from '../../lib/shop';
import s from './Shop.module.css';

const PAGE = 20;

/** FINISH-YOU: every coin she earned and spent, newest first, from her own coin ledger. */
export function CoinHistory({ spaceId }: { spaceId: string }) {
  const userId = useAuth().user?.id ?? null;
  const ledger = useMyCoinHistory(spaceId, userId);
  const [shown, setShown] = useState(PAGE);
  if (!ledger.data && !notLoaded(ledger)) return null;
  const entries = ledger.data ? coinEntries(ledger.data) : [];
  return (
    <section aria-labelledby="coin-history">
      <h2 id="coin-history" className={s.h2}>Earned and spent</h2>
      {notLoaded(ledger) && <LoadError what="your coin history" reads={[ledger]} />}
      {ledger.data && entries.length === 0 && <EmptyState art="coins">No coins yet. Your first come when a day closes on track.</EmptyState>}
      {entries.length > 0 && (
        <ul className={s.earn}>
          {entries.slice(0, shown).map((e) => (
            <li key={e.key}>
              <span className={s.historyText}><span>{coinLine(e)}</span><span className={s.historyDay}>{dayName(e.day)}</span></span>
              <span className={`${s.earnCoins} ${e.amount < 0 ? s.spent : ''}`}>{e.amount > 0 ? '+' : '−'}{count(Math.abs(e.amount))}</span>
            </li>
          ))}
        </ul>
      )}
      {entries.length > shown && (
        <div className={s.more}><TextButton onClick={() => setShown((n) => n + PAGE)}>Show more</TextButton></div>
      )}
    </section>
  );
}
