import { useState } from 'react';
import { Button, SubHeader } from '../../components/ui';
import { isMonitoringOn, sendTestError } from '../../lib/monitoring';
import s from './Voice.module.css';

/** /dev/sentry (F-08 check): send one labelled test error and show its event id. */
export function SentryCheck() {
  const [eventId, setEventId] = useState<string | null>(null);
  return (
    <div className={s.page}>
      <SubHeader title="Error reporting (dev)" subline={isMonitoringOn ? `Sentry on · ${import.meta.env.VITE_SENTRY_ENVIRONMENT ?? ''}` : 'Off in this build'} backTo="/dev/components" />
      <section className={s.section}>
        <p>Sends one error named "WMT test error" to Sentry (project wmt-v2-app). Nothing else is sent.</p>
        <Button disabled={!isMonitoringOn} onClick={() => void sendTestError().then(setEventId)}>
          Send a test error
        </Button>
        {eventId && <p role="status">Sent. Event id {eventId}. Find it in Sentry → Issues, or search for this id.</p>}
      </section>
    </div>
  );
}
