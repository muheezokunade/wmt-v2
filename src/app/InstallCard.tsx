import { useState, useSyncExternalStore } from 'react';
import { Button } from '../components/ui';
import { hideForToday, hiddenToday, installMode, iosBrowser, promptInstall, subscribe, type IosBrowser } from './installPrompt';
import s from './InstallCard.module.css';

const SHARE_STEP: Record<IosBrowser, string> = {
  safari: 'In Safari, tap the Share button (or ••• then Share).',
  chrome: 'In Chrome, tap the Share button next to the address bar.',
  other: "Tap your browser's Share button.",
};

/**
 * Offers to install WMT on the phone. Android: the browser's own install prompt.
 * iPhone (Safari, Chrome and others): the Share > Add to Home Screen steps, which reminders need on iPhone (01 Engineering Design 10).
 * "Later" hides it for today; on You it is always offered while the app is not installed.
 */
export function InstallCard({ alwaysOffer = false }: { alwaysOffer?: boolean }) {
  const mode = useSyncExternalStore(subscribe, installMode, () => 'none' as const);
  const [later, setLater] = useState(() => !alwaysOffer && hiddenToday());
  if (mode === 'installed' || mode === 'none' || later) return null;

  const onLater = alwaysOffer
    ? undefined
    : () => {
        hideForToday();
        setLater(true);
      };

  return (
    <section className={s.card} aria-labelledby="install-title">
      <h2 className={s.title} id="install-title">
        Put WMT on your home screen
      </h2>
      {mode === 'prompt' ? (
        <p className={s.text}>It opens like an app, and your 11pm reminder reaches you even when the browser is closed.</p>
      ) : (
        <>
          <p className={s.text}>On iPhone, reminders only arrive once WMT is on your home screen (iOS 16.4 or later).</p>
          <ol className={s.steps}>
            <li>{SHARE_STEP[iosBrowser()]}</li>
            <li>Choose Add to Home Screen, then Add.</li>
          </ol>
        </>
      )}
      {(mode === 'prompt' || onLater) && (
        <div className={s.actions}>
          {mode === 'prompt' && <Button onClick={() => void promptInstall()}>Install WMT</Button>}
          {onLater && (
            <Button variant="soft" onClick={onLater}>
              Later
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
