import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useNoConnection, useOfflineNow } from '../../lib/offline/open/context';
import { spaceNow } from '../../lib/offline/open/copy';
import { notMine, type Box } from '../../lib/offline/open/box';
import { useBox } from '../../lib/offline/open/useBox';
import { dayText, itemName, lineFor, whenText, whyText } from '../../lib/offline/open/words';
import type { MemberStore } from '../../lib/offline/types';
import { mySpacesKey, type MySpace } from '../../lib/spaces';
import { myDayKey, type MyDay } from '../../lib/today';
import s from './Offline.module.css';

/** Connected, a tick is gone in a moment: "1 waiting to send" is said only when it's still there after this. */
const STILL_WAITING_MS = 5000;
/** Today is read every minute; older than this and connected, the reads aren't getting through. */
const BEHIND_MS = 3 * 60_000;

/** The day on the screen, and when the server sent it. */
function useDayShown(userId: string | null): { day: MyDay; at: number } | null {
  const client = useQueryClient();
  const [shown, setShown] = useState<{ day: MyDay; at: number } | null>(null);
  useEffect(() => {
    const read = () => {
      const spaces = userId ? client.getQueryData<MySpace[]>(mySpacesKey(userId)) : undefined;
      const space = spaces ? spaceNow(spaces) : null;
      const state = space && userId ? client.getQueryState<MyDay>(myDayKey(space.id, userId)) : undefined;
      const day = state?.data;
      // A tick changes the day here too, without the server sending it again: its own time says when it did.
      setShown((had) => (!day ? null : had?.day.now === day.now ? had : { day, at: state.dataUpdatedAt }));
    };
    read();
    return client.getQueryCache().subscribe((event) => { if (event.type === 'updated' && event.action.type === 'success') read(); });
  }, [client, userId]);
  return shown;
}

/** The time, moving on every half minute while there's a line to keep right. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * OFFLINE-3: one quiet line on the tab bar: what's waiting to send, what wasn't saved, and when Today was last updated.
 * It takes the place of the "You're offline" bar (M-01), so there is never more than one, and nothing on the screen moves.
 */
export function PhoneLine() {
  const { store } = useOfflineNow();
  // With the switch off nothing below runs: no timer, no listeners.
  return store ? <Line store={store} /> : null;
}

function Line({ store }: { store: MemberStore }) {
  const userId = useAuth().user?.id ?? null;
  const offline = useNoConnection();
  const box = useBox(store);
  const shown = useDayShown(userId);
  const now = useNow();
  const [open, setOpen] = useState(false);

  // Connected: give sending a moment before saying that something waits.
  const count = box.waiting.length;
  const [still, setStill] = useState(false);
  const quick = count > 0 && !offline;
  useEffect(() => {
    setStill(false);
    if (!quick) return undefined;
    const id = window.setTimeout(() => setStill(true), STILL_WAITING_MS);
    return () => window.clearTimeout(id);
  }, [quick]);

  const close = useCallback((seen: string[]) => {
    setOpen(false);
    void Promise.all(seen.map((id) => store.dismissRefused(id))).catch(() => undefined);
  }, [store]);

  const line = lineFor({
    offline, now,
    box: offline || still ? box : { ...box, waiting: box.waiting.filter((i) => !i.onPhone) },
    updatedAt: shown?.at ?? null, behind: Boolean(shown && now - shown.at > BEHIND_MS),
    day: shown?.day.day ?? null, timeZone: shown?.day.time_zone,
  });
  // The empty box stays in the page: a screen reader announces what appears in it, not a box that appears.
  return (
    <>
      <div aria-live="polite">
        {line && (
          <div className={s.line}>
            <span>{line.text}</span>
            {line.details && <button type="button" onClick={() => setOpen(true)}>{box.refused.length ? 'See why' : box.waiting.length ? 'See them' : 'Answer'}</button>}
          </div>
        )}
      </div>
      {open && <WaitingSheet box={box} now={now} timeZone={shown?.day.time_zone} onClose={close}
        onClaim={(id, mine) => { void (mine ? store.claim(id) : notMine(store, id)).catch(() => undefined); }} />}
    </>
  );
}

/** What wasn't saved and why, then what's waiting. Closing it says she has seen the first list. */
export function WaitingSheet({ box, now, timeZone, onClose, onClaim }: {
  box: Box; now: number; timeZone?: string; onClose: (seen: string[]) => void; onClaim: (id: string, mine: boolean) => void;
}) {
  const { refused, waiting, unclaimed } = box;
  return (
    <Sheet title={refused.length ? 'What wasn’t saved' : waiting.length || !unclaimed.length ? 'Waiting to send' : 'Is this yours?'} closeLabel={unclaimed.length ? 'Later' : 'Got it'} onClose={() => onClose(refused.map((r) => r.id))}>
      {refused.length > 0 && (
        <ul className={s.items}>
          {refused.map((r) => (
            <li key={r.id}>
              <span className={s.name}>{itemName(r)}</span>
              <span className={s.note}>{dayText(r.day)}. {whyText(r)}</span>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <>
          {refused.length > 0 && <h3 className={s.head}>Waiting to send</h3>}
          <ul className={s.items}>
            {waiting.map((w) => (
              <li key={w.id}>
                <span className={s.name}>{itemName(w)}</span>
                <span className={s.note}>{dayText(w.day)}. {w.onPhone ? `Saved on this phone, ${whenText(w.madeAt, now, timeZone)}` : 'Not saved on this phone'}</span>
              </li>
            ))}
          </ul>
          <p className={s.help}>WMT sends these when you’re connected and the app is open.</p>
        </>
      )}
      {unclaimed.length > 0 && (
        <>
          {refused.length + waiting.length > 0 && <h3 className={s.head}>Is this yours?</h3>}
          <p className={s.help}>Someone wrote this on this phone before WMT noted who. If it’s yours, WMT sends it. If not, it stays hidden until they sign in.</p>
          <ul className={s.items}>
            {unclaimed.map((u) => (
              <li key={u.id}>
                <span className={s.name}>A journal entry for {dayText(u.day)}</span>
                <span className={s.pair}>
                  <Button variant="secondary" onClick={() => onClaim(u.id, true)}>Yes, it’s mine</Button>
                  <Button variant="secondary" onClick={() => onClaim(u.id, false)}>Not mine</Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {refused.length + waiting.length + unclaimed.length === 0 && <p className={s.help}>Everything has been sent.</p>}
    </Sheet>
  );
}
