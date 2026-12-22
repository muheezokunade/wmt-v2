import { notLoaded } from '../../lib/loaded';
import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { LoadError, Button, ScreenSkeleton, SubHeader, Toggle } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { BELTS } from '../../lib/beltDefinitions';
import { initials } from '../../lib/families';
import {
  adminShopKey, beltName, coinsText, count, decideRedemption, saveReward, shopMessage, useAdminShop, useShopFlag, type AdminRedemption, type AdminReward,
} from '../../lib/shop';
import s from './Admin.module.css';

const when = (at: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }).format(new Date(at));
const OVER = { handed_over: 'HANDED OVER', declined: 'DECLINED', cancelled: 'CANCELLED' } as const;

/** /admin/shop (G-05): answer members' requests, and manage the rewards and their stock. */
export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const allowed = space.role === 'owner' || space.role === 'admin';
  const flag = useShopFlag(space.id, allowed);
  const shop = useAdminShop(space.id, allowed);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<AdminReward | 'new' | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminShopKey(space.id) });

  if (!allowed) {
    return (
      <>
        <SubHeader title="Coin shop" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the Space owner and admins can manage the coin shop.</p>
      </>
    );
  }
  const requests = shop.data?.requests ?? [];
  const live = requests.filter((r) => r.status === 'requested' || r.status === 'approved');
  const over = requests.filter((r) => r.status !== 'requested' && r.status !== 'approved');
  const rewards = shop.data?.rewards ?? [];
  return (
    <>
      <SubHeader title="Coin shop" subline="Requests, rewards and stock" backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        {flag.data === false && <p className={s.summary} role="status">The shop is closed, so members can’t see it or redeem, and rewards can’t be changed. You can still answer requests that came in before.</p>}
        {notLoaded(shop) && <LoadError what="the shop" reads={[shop]} />}
        {shop.isPending && <ScreenSkeleton label="Loading the shop" hero={false} rows={4} />}
        {shop.data && (
          <>
            <div className={s.sectionHead}><h2>Requests</h2><span className={s.badge}>{live.length}</span></div>
            {live.length === 0 && <p className={s.empty}>No requests waiting.</p>}
            {live.map((r) => <Request key={r.id} r={r} own={r.user_id === userId} onDone={refresh} />)}

            <div className={s.sectionHead}><h2>Rewards</h2><span className={s.badge}>{rewards.length}</span></div>
            {rewards.length === 0 && editing === null && <p className={s.empty}>No rewards yet. Add one, and show it when it’s ready.</p>}
            <div className={s.lookGroup}>
              {rewards.map((r) => (
                <button key={r.id} type="button" className={`${s.item} ${editing !== 'new' && editing?.id === r.id ? s.itemOn : ''}`} onClick={() => setEditing(r)}>
                  <span className={s.itemBody}>
                    <span className={s.itemName} style={{ display: 'block' }}>{r.name}</span>
                    <span className={s.itemLine} style={{ display: 'block' }}>
                      {coinsText(r.coins)}{r.min_rank ? ` · ${beltName(r.min_rank)} belt` : ''} · {r.stock ? `${count(r.stock)} left` : 'none left'}
                    </span>
                  </span>
                  <span className={`${s.badge} ${r.shown ? s.badgeOk : ''}`}>{r.shown ? 'SHOWN' : 'HIDDEN'}</span>
                </button>
              ))}
            </div>
            {editing !== null
              ? <RewardForm key={editing === 'new' ? 'new' : editing.id} reward={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await refresh(); }} />
              : <div className={s.stack} style={{ marginTop: 16 }}><Button variant="secondary" onClick={() => setEditing('new')}>Add a reward</Button></div>}

            {over.length > 0 && (
              <>
                <div className={s.sectionHead}><h2>Answered</h2></div>
                <div className={s.lookGroup}>
                  {over.map((r) => (
                    <div key={r.id} className={s.item}>
                      <span className={s.ini} aria-hidden="true">{initials(r.first_name)}</span>
                      <div className={s.itemBody}>
                        <div className={s.itemName}>{r.first_name ?? 'A member'} · {r.reward_name}</div>
                        <div className={s.itemLine}>{coinsText(r.coins)} · {when(r.requested_at)}{r.note ? ` · “${r.note}”` : ''}</div>
                      </div>
                      <span className={`${s.badge} ${r.status === 'handed_over' ? s.badgeOk : ''}`}>{OVER[r.status as keyof typeof OVER]}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

function Request({ r, own, onDone }: { r: AdminRedemption; own: boolean; onDone: () => Promise<void> }) {
  const id = useId();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = r.first_name ?? 'A member';

  async function act(action: 'approve' | 'decline' | 'handed_over') {
    setBusy(true); setError(null);
    try {
      await decideRedemption(r.id, action, note);
      setNote('');
      await onDone();
    } catch (err) { setError(shopMessage(err)); }
    setBusy(false);
  }
  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-label={`${name}: ${r.reward_name}`}>
      <div className={s.detailLabel}>{r.status === 'requested' ? 'NEW REQUEST' : 'APPROVED, TO HAND OVER'}</div>
      <p className={s.detailTitle}>{r.reward_name}{r.option ? `, ${r.option}` : ''}</p>
      <p className={s.detailLine}>{name} · {coinsText(r.coins)}, already taken · asked {when(r.requested_at)}</p>
      {r.delivery && <p className={s.detailLine} style={{ overflowWrap: 'anywhere' }}>Getting it to them: {r.delivery}</p>}
      {own ? <p className={s.detailLine}>This is your own request. Another admin has to answer it.</p> : (
        <>
          <label className={s.label} htmlFor={`${id}-note`}>Note to {name} {r.status === 'requested' ? '(needed to decline; the coins go back)' : '(to decline after all)'}</label>
          <textarea id={`${id}-note`} className={s.textarea} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className={s.row2}>
            {r.status === 'requested'
              ? <Button disabled={busy} onClick={() => void act('approve')}>Approve</Button>
              : <Button disabled={busy} onClick={() => void act('handed_over')}>Handed over</Button>}
            <Button variant="secondary" disabled={busy || !note.trim()} onClick={() => void act('decline')}>Decline</Button>
          </div>
        </>
      )}
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

/** Muheez, 17 Dec: physical rewards start around 1,000 coins. A hint, not a rule. */
const PHYSICAL_FROM = 1000;

function RewardForm({ reward, onClose, onSaved }: { reward: AdminReward | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const space = useSpace();
  const id = useId();
  const [name, setName] = useState(reward?.name ?? '');
  const [description, setDescription] = useState(reward?.description ?? '');
  const [coins, setCoins] = useState(String(reward?.coins ?? PHYSICAL_FROM));
  const [stock, setStock] = useState(String(reward?.stock ?? 0));
  const [rank, setRank] = useState(reward?.min_rank ?? 0);
  const [options, setOptions] = useState((reward?.options ?? []).join(', '));
  const [physical, setPhysical] = useState(reward?.physical ?? true);
  const [shown, setShown] = useState(reward?.shown ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const price = Number(coins);
  const left = Number(stock);
  const whole = (n: number, min: number) => Number.isInteger(n) && n >= min && n <= (min ? 1_000_000 : 100_000);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) { setError('Give it a name first.'); return; }
    if (!whole(price, 1)) { setError('Coins must be a whole number, 1 or more.'); return; }
    if (stock.trim() === '' || !whole(left, 0)) { setError('Stock must be a whole number, 0 or more.'); return; }
    setBusy(true); setError(null);
    try {
      await saveReward(space.id, reward, {
        name: name.trim(), description: description.trim(), coins: price, stock: left, min_rank: rank, physical, shown,
        options: options.split(',').map((o) => o.trim()).filter(Boolean),
      });
      await onSaved();
    } catch (err) { setError(shopMessage(err)); setBusy(false); }
  }
  return (
    <form className={s.detail} style={{ marginTop: 16 }} aria-label={reward ? `Change ${reward.name}` : 'Add a reward'} noValidate onSubmit={(e) => void save(e)}>
      <p className={s.detailTitle} style={{ marginTop: 0 }}>{reward ? 'Change this reward' : 'Add a reward'}</p>
      <label className={s.label} htmlFor={`${id}-name`}>Name</label>
      <input id={`${id}-name`} className={s.input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <label className={s.label} htmlFor={`${id}-about`}>About it (optional)</label>
      <textarea id={`${id}-about`} className={s.textarea} maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className={s.row2}>
        <div>
          <label className={s.label} style={{ marginTop: 0 }} htmlFor={`${id}-coins`}>Coins</label>
          <input id={`${id}-coins`} className={s.input} inputMode="numeric" value={coins} onChange={(e) => setCoins(e.target.value)} />
        </div>
        <div>
          <label className={s.label} style={{ marginTop: 0 }} htmlFor={`${id}-stock`}>How many left</label>
          <input id={`${id}-stock`} className={s.input} inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
        </div>
      </div>
      {physical && whole(price, 1) && price < PHYSICAL_FROM && <p className={s.summary}>Physical rewards usually start around {count(PHYSICAL_FROM)} coins.</p>}
      <label className={s.label} htmlFor={`${id}-belt`}>Belt needed</label>
      <select id={`${id}-belt`} className={s.select} value={rank} onChange={(e) => setRank(Number(e.target.value))}>
        {BELTS.map((b, i) => <option key={b.name} value={i}>{i === 0 ? 'Any belt' : `${b.name} and above`}</option>)}
      </select>
      <label className={s.label} htmlFor={`${id}-options`}>Sizes or colours to choose from (optional)</label>
      <input id={`${id}-options`} className={s.input} placeholder="Small, Medium, Large" value={options} onChange={(e) => setOptions(e.target.value)} />
      <Toggle title="Needs handing over" subline="Asks the member how to get it to them" checked={physical} onChange={setPhysical} />
      <Toggle title="Show in the shop" subline="Members can see it and redeem it" checked={shown} onChange={setShown} />
      {error && <p className={s.errors} role="alert">{error}</p>}
      <div className={s.row2}>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
