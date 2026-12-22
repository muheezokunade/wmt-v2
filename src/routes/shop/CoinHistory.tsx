import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { Button, LoadError } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { coinEntries, coinLine, dayName, useMyCoinHistory } from '../../lib/history';
import { count } from '../../lib/shop';
import s from './Shop.module.css';

// N-101: the five newest, then twenty more a tap.
const FIRST = 5;
const PAGE = 20;

/** FINISH-YOU: every coin she earned and spent, newest first, from her own coin ledger. */
export function CoinHistory({ spaceId }: { spaceId: string }) {
  const userId = useAuth().user?.id ?? null;
  const ledger = useMyCoinHistory(spaceId, userId);
  const [shown, setShown] = useState(FIRST);
  if (!ledger.data && !notLoaded(ledger)) return null;
  const entries = ledger.data ? coinEntries(ledger.data) : [];
  return (
    <section aria-labelledby="coin-history">
      <h2 id="coin-history" className={s.h2}>Earned and spent</h2>
      {notLoaded(ledger) && <LoadError what="your coin history" reads={[ledger]} />}
      {ledger.data && entries.length === 0 && <p className={s.muted}>No coins yet. Your first come when a day closes on track.</p>}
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
        <div className={s.more}><Button variant="secondary" block onClick={() => setShown((n) => n + PAGE)}>Show more</Button></div>
      )}
    </section>
  );
}
