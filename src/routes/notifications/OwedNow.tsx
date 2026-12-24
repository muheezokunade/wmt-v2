import { Button, ButtonLink } from '../../components/ui';
import { missCard, type MissItem } from '../../lib/missed';
import { canSleptOff, useSleptOff } from '../../lib/sleptOff';
import { SleptOffButton } from '../grace/SleptOffButton';
import s from './Notifications.module.css';

type Props = { spaceId: string; userId: string; timeZone: string; items: MissItem[]; failed: boolean; onRetry: () => void };

/**
 * B-02: what a missed day still asks for, above everything else in Notifications, until it's done. One card for each
 * thing owed, soonest first, in the same words as Today, with "I slept off" beside the first one for her own day.
 */
export function OwedNow({ spaceId, userId, timeZone, items, failed, onRetry }: Props) {
  const own = items.find((i) => i.status === 'open' && i.member_id === userId);
  const sleptOff = useSleptOff(spaceId, userId, Boolean(own)).data;
  const cards = items.flatMap((item) => {
    const card = missCard([item], timeZone);
    return card ? [{ ...card, item }] : [];
  });
  if (failed && !cards.length) {
    return (
      <div role="alert" className={s.owed}>
        <p className={s.owedText}>We couldn&apos;t check whether a missed day needs something from you. Check your connection and try again.</p>
        <div className={s.owedActions}>
          <Button variant="secondary" onClick={onRetry}>Try again</Button>
        </div>
      </div>
    );
  }
  if (!cards.length) return null;
  return (
    <section aria-label="To do">
      <h2 className={s.group}>To do</h2>
      {cards.map(({ item, text, label, to }) => (
        <div key={item.id} className={s.owed}>
          <p className={s.owedText}>{text}</p>
          <div className={s.owedActions}>
            <ButtonLink to={to} variant="secondary">{label}</ButtonLink>
            {item === own && canSleptOff(sleptOff, item.day) && (
              <SleptOffButton spaceId={spaceId} userId={userId} day={item.day} to={`/today/slept-off/${item.day}`} />
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
