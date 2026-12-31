import { useState } from 'react';
import { EventsAdmin, FeedbackPanel, RegistrationsPanel } from '../admin/Events';
import { fromLagos, type AdminEventRow } from '../../lib/events';
import { noFeedback, sampleAdminEvents, sampleFeedback, sampleRegistrations } from './eventsFixture';

/** /dev/admin-events (EVENTS): Admin › Events with made-up events; changes stay on this page. */
export function Component() {
  const [events, setEvents] = useState<AdminEventRow[]>(sampleAdminEvents);
  return <EventsAdmin events={events} registrations={(event) => <RegistrationsPanel title={event.title}
    data={event.key === sampleRegistrations.event ? sampleRegistrations : { event: event.key, count: 0, registrations: [] }} onExport={() => undefined} />}
    feedback={(event) => <FeedbackPanel title={event.title} data={event.key === sampleFeedback.event ? sampleFeedback : noFeedback(event.key)} onExport={() => undefined} />}
    actions={{
      save: async (key, d) => setEvents((list) => {
        const fields = { title: d.title, subline: d.subline, description: d.description, starts_at: fromLagos(d.startsAt), ends_at: fromLagos(d.endsAt),
          meet_link: d.meetLink || null, whatsapp_link: d.whatsappLink || null, recording_url: d.recordingLink || null, hero_image: d.heroImage, scenes: d.scenes };
        return list.some((e) => e.key === key) ? list.map((e) => (e.key === key ? { ...e, ...fields } : e))
          : [{ ...fields, key, status: 'draft', ended: false, published: false, count: 0 }, ...list];
      }),
      set: async (key, change) => setEvents((list) => list.map((e) => (e.key === key ? { ...e, ...change } : e))),
    }} />;
}
