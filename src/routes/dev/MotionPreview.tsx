import { useState } from 'react';
import { Button, HoldButton, ScreenSkeleton, Tabs, Toggle, type Progress } from '../../components/ui';
import { motionEnabled, useMotion, useTick } from '../../lib/motion';

/**
 * /dev/motion: the UI-MOTION pieces with sample actions, for the browser checks and the before and after
 * pictures. Nothing here talks to Supabase. With the build's motion switch off (production), or the phone
 * set to reduce motion, they are ordinary controls.
 */
export default function MotionPreview() {
  const motion = useMotion();
  const tick = useTick();
  const [confirmed, setConfirmed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(false);
  const [tab, setTab] = useState('feed');
  const progress: Progress = tick.done ? 'done' : busy ? 'busy' : undefined;
  return (
    <main data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto', padding: '16px var(--page-x, 16px)', display: 'grid', gap: 24 }}>
      <h1 style={{ margin: 0, fontSize: '1.25rem' }}>Motion</h1>
      <p data-testid="motion-state" style={{ margin: 0 }}>
        Motion {motion ? 'on' : 'off'}{motionEnabled && !motion ? ' (reduce motion)' : ''}
      </p>
      <section aria-label="Hold to confirm">
        <HoldButton block onConfirm={() => setConfirmed((n) => n + 1)}>Delete the sample</HoldButton>
        <p role="status" style={{ margin: '8px 0 0' }}>Confirmed {confirmed} {confirmed === 1 ? 'time' : 'times'}</p>
      </section>
      <section aria-label="Progress button">
        <Button
          block
          progress={progress}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            window.setTimeout(() => { setBusy(false); tick.flash(); }, 600);
          }}
        >
          {busy ? 'Saving…' : 'Save the sample'}
        </Button>
      </section>
      <section aria-label="Switch">
        <Toggle title="Sample reminder" subline="A switch that squashes as it moves" checked={on} onChange={setOn} />
      </section>
      <section aria-label="Tabs">
        <Tabs label="Sample sections" value={tab} onChange={setTab} tabs={[{ id: 'feed', label: 'Feed' }, { id: 'families', label: 'Families' }, { id: 'voice', label: 'Voice notes' }]} />
      </section>
      <section aria-label="Loading outline">
        <ScreenSkeleton label="Loading the sample" hero={false} rows={3} />
      </section>
    </main>
  );
}
