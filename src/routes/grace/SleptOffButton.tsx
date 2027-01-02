import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui';
import { graceKey } from '../../lib/graceKey';
import { missItemsKey } from '../../lib/missed';
import { sleptOffKey, sleptOffDayName, sleptOffMessage, spendSleptOff } from '../../lib/sleptOff';
import { apartOn, usePrayersApartFrom, usePrayersCompulsory } from '../../lib/prayersApartDay';

/** The question's own code comes when it's asked, not with every opening of Today. */
const loadSheet = () => import('../today/SleptOffSheet');
const SleptOffSheet = lazy(() => loadSheet().then((m) => ({ default: m.SleptOffSheet })));

type Props = {
  spaceId: string;
  userId: string;
  /** The missed day to reopen (YYYY-MM-DD). */
  day: string;
  /** Where the reopened day opens: relative to Today, or absolute from elsewhere. */
  to: string;
  variant?: 'secondary' | 'soft';
};

/** D-21: "I slept off" on a missed day: the honesty question, then the day reopens to tick. */
export function SleptOffButton({ spaceId, userId, day, to, variant = 'soft' }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const apartFrom = usePrayersApartFrom(spaceId);
  const compulsory = usePrayersCompulsory(spaceId);
  const ask = () => { setFailed(false); void loadSheet().then(() => setOpen(true), () => setFailed(true)); };

  async function yes() {
    setBusy(true);
    setError(null);
    try {
      await spendSleptOff(spaceId, day);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: sleptOffKey(spaceId) }),
        queryClient.invalidateQueries({ queryKey: missItemsKey(spaceId, userId) }),
        queryClient.invalidateQueries({ queryKey: graceKey(spaceId) }),
      ]);
      setOpen(false);
      navigate(to);
    } catch (err) {
      setError(sleptOffMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant={variant} onClick={ask}>
        I slept off
      </Button>
      {failed && <p role="alert">We couldn&apos;t open that. Check your connection and try again.</p>}
      {open && (
        <Suspense fallback={null}><SleptOffSheet
          dayName={sleptOffDayName(day)}
          apart={apartOn(apartFrom.data, day)}
          compulsory={compulsory}
          busy={busy}
          error={error}
          onYes={() => void yes()}
          onNo={() => {
            setOpen(false);
            setError(null);
          }}
        /></Suspense>
      )}
    </>
  );
}
