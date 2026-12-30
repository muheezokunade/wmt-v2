import { notLoaded } from '../../lib/loaded';
import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { StillTaps } from '../../components/StillTaps';
import { useSpace } from '../../app/space';
import { LoadError, Button, ScreenSkeleton, Sheet, SubHeader, TextButton, Toggle, EmptyState } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { useAuth } from '../../lib/auth';
import { BELTS } from '../../lib/beltDefinitions';
import { initials } from '../../lib/families';
import {
  adminShopKey, beltName, coinsText, count, decideRedemption, saveReward, shopMessage, useAdminShop, useShopFlag, type AdminRedemption, type AdminReward,
} from '../../lib/shop';
import { useFormInView } from './useFormInView';
import { LongText } from '../../components/LongText';
import { TOO_LONG, overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './Admin.module.css';
import m from './Selling.module.css';

const when = (at: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }).format(new Date(at));
/** Five or fewer is worth restocking. */
const LOW = 5;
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
  const [saving, setSaving] = useState<string | null>(null);
  const [showError, setShowError] = useState<{ id: string; text: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminShopKey(space.id) });

  if (!allowed) {
    return (
      <>
        <SubHeader title="Coin shop" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the group owner and admins can manage the coin shop.</p>
      </>
    );
  }
  const requests = shop.data?.requests ?? [];
  const live = requests.filter((r) => r.status === 'requested' || r.status === 'approved');
  const over = requests.filter((r) => r.status !== 'requested' && r.status !== 'approved');
  // What a member can see but can't have comes first.
  const rewards = [...(shop.data?.rewards ?? [])].sort((a, b) => Number(b.shown && !b.stock) - Number(a.shown && !a.stock));

  async function show(r: AdminReward, shown: boolean) {
    setSaving(r.id); setShowError(null);
    try {
      await saveReward(space.id, r, { ...r, shown });
      await refresh();
    } catch (err) { setShowError({ id: r.id, text: shopMessage(err) }); }
    setSaving(null);
  }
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
            {live.length === 0 && <EmptyState art="bell">No requests waiting. New ones show here.</EmptyState>}
            {/* With where each stands: "Approve" turns into "Handed over" in the same place. */}
            <StillTaps of={live.map((r) => r.id + r.status).join()}>
              {live.map((r) => <Request key={r.id} r={r} own={r.user_id === userId} onDone={refresh} />)}
            </StillTaps>

            <div className={m.headRow}>
              <h2>Rewards <span className={m.count}>{rewards.length}</span></h2>
              <Button variant="secondary" onClick={() => setEditing('new')}>Add a reward</Button>
            </div>
            {rewards.length === 0 && editing === null && <p className={s.empty}>No rewards yet. Add one, and show it when it’s ready.</p>}
            <div className={s.lookGroup}>
              {rewards.map((r) => (
                <div key={r.id}>
                  <div className={`${m.row} ${editing !== 'new' && editing?.id === r.id ? s.itemOn : ''}`}>
                    <button type="button" className={m.edit} onClick={() => setEditing(r)}>
                      <span>
                        <span className={m.name}>{r.name}</span>
                        <span className={m.line}>
                          {coinsText(r.coins)}{r.min_rank ? ` · ${beltName(r.min_rank)} belt` : ''} · <span className={r.stock <= LOW ? m.warn : undefined}>{r.stock ? `${count(r.stock)} left` : 'Sold out'}</span>
                        </span>
                      </span>
                      <ChevronIcon />
                    </button>
                    <span className={m.shown}>
                      <span aria-hidden="true">{r.shown ? 'Shown' : 'Hidden'}</span>
                      <Toggle compact title={`Shown in the shop: ${r.name}`} checked={r.shown} disabled={flag.data === false || saving !== null} onChange={(shown) => void show(r, shown)} />
                    </span>
                  </div>
                  {showError?.id === r.id && <p className={s.errors} role="alert">{showError.text}</p>}
                </div>
              ))}
            </div>
            {editing !== null
              && <RewardForm key={editing === 'new' ? 'new' : editing.id} reward={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await refresh(); }} />}

            {over.length > 0 && (
              <>
                <div className={s.sectionHead}><h2>Answered</h2></div>
                <div className={s.lookGroup}>
                  {over.map((r) => (
                    <div key={r.id} className={s.item}>
                      <span className={s.ini} aria-hidden="true">{initials(r.first_name)}</span>
                      <div className={s.itemBody}>
                        <div className={s.itemName}>{r.first_name ?? 'A member'} · {r.reward_name}</div>
                        <div className={s.itemLine}><Fold>{coinsText(r.coins)} · {when(r.requested_at)}{r.note ? ` · “${r.note}”` : ''}</Fold></div>
                      </div>
                      <span className={`${s.badge} ${r.status === 'handed_over' ? s.badgeOk : r.status === 'declined' ? s.badgeBad : ''}`}>{OVER[r.status as keyof typeof OVER]}</span>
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
  /** What the admin is writing: a reason to decline, or a word to go with a yes. */
  const [asking, setAsking] = useState<'decline' | 'note' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = r.first_name ?? 'A member';

  async function act(action: 'approve' | 'decline' | 'handed_over') {
    if (action === 'decline' && !note.trim()) { setError(`Say why, so ${r.first_name ?? 'they'} know${r.first_name ? 's' : ''}.`); return; }
    setBusy(true); setError(null);
    try {
      await decideRedemption(r.id, action, action === 'handed_over' ? '' : note);
      setNote(''); setAsking(null);
      await onDone();
    } catch (err) { setError(shopMessage(err)); }
    setBusy(false);
  }
  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-label={`${name}: ${r.reward_name}`}>
      <div className={s.detailLabel}>{r.status === 'requested' ? 'NEW REQUEST' : 'APPROVED, TO HAND OVER'}</div>
      <p className={s.detailTitle}>{r.reward_name}{r.option ? `, ${r.option}` : ''}</p>
      <p className={s.detailLine}>{name} · {coinsText(r.coins)} (already taken) · asked {when(r.requested_at)}</p>
      {r.delivery && <p className={s.detailLine} style={{ overflowWrap: 'anywhere' }}>How to get it to them: {r.delivery}</p>}
      {own ? <p className={s.detailLine}>This is your own request. Another admin has to answer it.</p> : (
        <>
          {r.status === 'requested' && (asking === 'note' ? (
            <>
              <label className={s.label} htmlFor={`${id}-note`}>Note to {name} (optional)</label>
              <LongText id={`${id}-note`} className={s.textarea} value={note} onChange={(e) => setNote(e.target.value)} />
            </>
          ) : <TextButton onClick={() => { setNote(''); setError(null); setAsking('note'); }}>Add a note</TextButton>)}
          <div className={s.row2}>
            {r.status === 'requested'
              ? <Button disabled={busy || overLong(note) > 0} onClick={() => void act('approve')}>Approve</Button>
              : <Button disabled={busy} onClick={() => void act('handed_over')}>Handed over</Button>}
            <Button variant="secondary" disabled={busy} onClick={() => { setNote(''); setError(null); setAsking('decline'); }}>Decline</Button>
          </div>
        </>
      )}
      {asking === 'decline' && (
        <Sheet title={`Decline ${r.first_name ? `${r.first_name}’s` : 'this'} request?`} closeLabel="Cancel" onClose={() => { if (!busy) { setAsking(null); setError(null); } }}>
          <p style={{ margin: 0 }}>{name} gets {coinsText(r.coins)} back.</p>
          <label className={s.label} htmlFor={`${id}-why`}>Why? {name} sees this.</label>
          <LongText id={`${id}-why`} className={s.textarea} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <p id={`${id}-error`} className={s.errors} role="alert">{error}</p>}
          <div className={s.stack}><Button block disabled={busy || overLong(note) > 0} onClick={() => void act('decline')}>Decline and give back {coinsText(r.coins)}</Button></div>
        </Sheet>
      )}
      {error && asking !== 'decline' && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

/** Muheez, 17 Dec: physical rewards start around 1,000 coins. A hint, not a rule. */
const PHYSICAL_FROM = 1000;

function RewardForm({ reward, onClose, onSaved }: { reward: AdminReward | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const space = useSpace();
  const id = useId();
  const heading = useFormInView();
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
    if (overLong(description)) { setError(TOO_LONG); return; }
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
      <h3 ref={heading} tabIndex={-1} className={s.detailTitle} style={{ marginTop: 0, scrollMarginTop: 16, outline: 'none' }}>{reward ? 'Change this reward' : 'Add a reward'}</h3>
      <label className={s.label} htmlFor={`${id}-name`}>Name</label>
      <input id={`${id}-name`} className={s.input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <label className={s.label} htmlFor={`${id}-about`}>About it (optional)</label>
      <LongText id={`${id}-about`} className={s.textarea} value={description} onChange={(e) => setDescription(e.target.value)} />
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
