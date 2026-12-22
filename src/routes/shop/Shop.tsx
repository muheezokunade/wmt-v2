import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { Button, Hero, ScreenSkeleton, Sheet, SubHeader, TextButton } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { beltName, cancelRedemption, COIN_RULES, INVITE_RULE, coinsText, count, outOfReach, redeem, shopKey, shopMessage, useShop, type OpenShop, type Redemption, type Reward } from '../../lib/shop';
import { useMyCoinHistory } from '../../lib/history';
import { useMyDay } from '../../lib/today';
import { useMyFriends } from '../../lib/friends';
import { CoinHistory } from './CoinHistory';
import s from './Shop.module.css';

const dayOf = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(at));
const monthStart = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

const STATUS: Record<Redemption['status'], string> = {
  requested: 'Waiting for an admin', approved: 'Approved', handed_over: 'Delivered', declined: 'Not approved, coins returned', cancelled: 'Cancelled, coins returned',
};

/**
 * /you/shop (G-05): her coins, the rewards, and her requests. One a month, so nothing moves without the
 * question in the sheet. The database decides; a reward that's out of reach says why.
 */
export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const shop = useShop(space.id, userId);
  // SHOW-REWARDS: while the shop is closed, the balance comes from the day engine's own count.
  const myDay = useMyDay(space.id, userId);
  const coins = myDay.data?.stats.coins;
  // Read here once: a second reader mounting after a failed read would start it again, for ever.
  const ledger = useMyCoinHistory(space.id, userId);
  const friends = useMyFriends(space.id, userId);
  const [picked, setPicked] = useState<Reward | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: shopKey(space.id, userId ?? 'none') }),
      queryClient.invalidateQueries({ queryKey: ['my-day'] }),
      queryClient.invalidateQueries({ queryKey: ['my-coin-history'] }),
    ]);
  };
  async function cancel(r: Redemption) {
    setCancelling(r.id); setError(null); setNotice(null);
    try {
      await cancelRedemption(r.id);
      setNotice(`Cancelled. Your ${coinsText(r.coins)} are back.`);
    } catch (err) { setError(shopMessage(err)); }
    await refresh();
    setCancelling(null);
  }

  const data = shop.data;
  // N-09: nothing below the balance shows until what sits above it has its final height.
  const waiting = shop.isPending || (data?.open === false && myDay.isLoading && myDay.failureCount === 0);
  // N-101: how coins are earned comes before the list of what she earned.
  const coming = (q: { isLoading: boolean; failureCount: number }) => q.isLoading && q.failureCount === 0;
  const coinSections = coming(friends) ? <ScreenSkeleton label="Loading how you earn coins" hero={false} rows={4} /> : <>
    <EarnCoins invites={friends.data?.on === true} />
    {coming(ledger) ? <ScreenSkeleton label="Loading your coin history" hero={false} rows={4} /> : <CoinHistory ledger={ledger} />}
  </>;
  return (
    <>
      <SubHeader title="Coin shop" subline="Rewards for coins you’ve earned" backTo="/you" />
      {waiting && <div className={s.body}><ScreenSkeleton label="Loading the shop" rows={3} /></div>}
      {shop.isError && !data && (
        <div className={s.body}>
          <p role="alert">We couldn’t load the shop. Check your connection.</p>
          <Button variant="secondary" disabled={shop.isFetching} onClick={() => void shop.refetch()}>Try again</Button>
        </div>
      )}
      {!waiting && data && !data.open && (
        <>
          {coins !== undefined && <Hero sky tint="rewards" label="Your coins" value={count(coins)} line="Coins can’t be bought." />}
          <div className={s.body}>
            <p className={s.closed}>The coin shop isn’t open yet. Your coins keep adding up until it is.</p>
            {coinSections}
          </div>
        </>
      )}
      {data?.open && (
        <>
          <Hero sky tint="rewards" label="Your coins" value={count(data.coins)}
            line={data.used_this_month ? `You’ve redeemed this month. You can again from ${monthStart(data.next_month)}.` : 'One reward a month. Coins can’t be bought.'} />
          <div className={s.body}>
            {data.overdue && !data.used_this_month && (
              <p className={s.hold}>Something you owe is past its deadline. Once it’s done, you can redeem again.</p>
            )}
            {notice && <p className={s.notice} role="status">{notice}</p>}
            {error && <p className={s.error} role="alert">{error}</p>}
            <h2 className={s.h2}>Rewards</h2>
            {data.rewards.length === 0 && <p className={s.muted}>No rewards yet. They’ll show here when they’re ready.</p>}
            <ul className={s.rewards}>
              {data.rewards.map((r) => <RewardCard key={r.id} shop={data} reward={r} onPick={() => { setPicked(r); setNotice(null); setError(null); }} />)}
            </ul>
            {data.mine.length > 0 && <h2 className={s.h2}>Your requests</h2>}
            {data.mine.length > 0 && (
              <ul className={s.mine}>
                {data.mine.map((r) => (
                  <li key={r.id}>
                    <div className={s.mineText}>
                      <span className={s.mineName}>{r.reward_name}{r.option ? `, ${r.option}` : ''}</span>
                      <span className={s.mineLine}>{STATUS[r.status]} · {coinsText(r.coins)} · {dayOf(r.requested_at)}</span>
                      {r.note && <span className={s.mineLine}>“{r.note}”</span>}
                    </div>
                    {r.status === 'requested' && (
                      <TextButton disabled={cancelling !== null} aria-label={`Cancel ${r.reward_name}`} onClick={() => void cancel(r)}>
                        {cancelling === r.id ? 'Cancelling…' : 'Cancel'}
                      </TextButton>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {coinSections}
          </div>
          {picked && (
            <RedeemSheet shop={data} reward={picked} onClose={() => setPicked(null)}
              onDone={async () => { setNotice(`Asked for: ${picked.name}. An admin will answer, and you’ll get a notification.`); setPicked(null); await refresh(); }}
              onFailed={refresh} />
          )}
        </>
      )}
    </>
  );
}

/** SHOW-REWARDS: how coins are earned, from the day engine's real numbers. */
function EarnCoins({ invites }: { invites: boolean }) {
  const rules = invites ? [...COIN_RULES, INVITE_RULE] : COIN_RULES;
  return (
    <section aria-labelledby="earn-coins">
      <h2 id="earn-coins" className={s.h2}>How you earn coins</h2>
      <ul className={s.earn}>
        {rules.map((r) => (
          <li key={r.what}><span>{r.what}</span><span className={s.earnCoins}>+{coinsText(r.coins)}</span></li>
        ))}
      </ul>
    </section>
  );
}

function RewardCard({ shop, reward: r, onPick }: { shop: OpenShop; reward: Reward; onPick: () => void }) {
  const id = useId();
  const why = outOfReach(shop, r);
  const short = why !== null && r.stock > 0 && r.min_rank <= shop.rank && shop.coins < r.coins;
  const facts = [r.min_rank > 0 ? `${beltName(r.min_rank)} belt and above` : null, r.stock > 0 && r.stock <= 10 ? `${r.stock} left` : null,
    r.options.length ? r.options.join(', ') : null].filter(Boolean).join(' · ');
  return (
    <li className={s.reward} aria-labelledby={id}>
      <div className={s.rewardHead}>
        <h3 id={id}>{r.name}</h3>
        <span className={s.price}>{count(r.coins)}<span> coins</span></span>
      </div>
      {r.description && <p className={s.about}>{r.description}</p>}
      {facts && <p className={s.facts}>{facts}</p>}
      {short && (
        <span className={s.track} aria-hidden="true"><span style={{ width: `${Math.max(2, Math.floor((shop.coins / r.coins) * 100))}%` }} /></span>
      )}
      <Button variant={why ? 'secondary' : 'primary'} block disabled={why !== null} aria-label={why ? `${r.name}: ${why}` : `Redeem ${r.name}`} onClick={onPick}>
        {why ?? 'Redeem'}
      </Button>
    </li>
  );
}

function RedeemSheet({ shop, reward, onClose, onDone, onFailed }: {
  shop: OpenShop; reward: Reward; onClose: () => void; onDone: () => Promise<void>; onFailed: () => Promise<void>;
}) {
  const id = useId();
  const [option, setOption] = useState<string | null>(null);
  const [delivery, setDelivery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = (!reward.options.length || option) && (!reward.physical || delivery.trim());

  async function send() {
    setBusy(true); setError(null);
    try {
      await redeem(reward, option, reward.physical ? delivery.trim() : null);
      await onDone();
    } catch (err) {
      setError(shopMessage(err));
      setBusy(false);
      // The price, stock or her coins may have moved: show them as they are now behind the sheet.
      void onFailed();
    }
  }

  return (
    <Sheet title={reward.name} closeLabel="Not now" onClose={() => { if (!busy) onClose(); }}>
      <div className={s.sheet}>
        {reward.options.length > 0 && (
          <fieldset className={s.options}>
            <legend>Choose one</legend>
            {reward.options.map((o) => (
              <label key={o} className={option === o ? s.optionOn : undefined}>
                <input type="radio" name={`${id}-option`} checked={option === o} disabled={busy} onChange={() => setOption(o)} />{o}
              </label>
            ))}
          </fieldset>
        )}
        {reward.physical && (
          <>
            <label className={s.label} htmlFor={`${id}-delivery`}>How can we get it to you?</label>
            <textarea id={`${id}-delivery`} className={s.textarea} maxLength={300} value={delivery} disabled={busy}
              aria-describedby={`${id}-who`} onChange={(e) => setDelivery(e.target.value)} />
            <p id={`${id}-who`} className={s.small}>An address or a place to meet. Only the admins see this, and it’s deleted once you have it.</p>
          </>
        )}
        <dl className={s.sums}>
          <div><dt>Your coins</dt><dd>{count(shop.coins)}</dd></div>
          <div><dt>This reward</dt><dd>−{count(reward.coins)}</dd></div>
          <div><dt>Left after</dt><dd>{count(shop.coins - reward.coins)}</dd></div>
        </dl>
        <p className={s.small}>This is your one reward this month. If an admin can’t approve it, your coins come back.</p>
        {error && <p className={s.error} role="alert">{error}</p>}
        <Button block disabled={busy || !ready} onClick={() => void send()}>{busy ? 'Asking…' : `Redeem for ${coinsText(reward.coins)}`}</Button>
      </div>
    </Sheet>
  );
}
