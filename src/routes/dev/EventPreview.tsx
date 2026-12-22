import { EventView } from '../website/EventPage';
import { sampleEvent, sampleGoing, sampleRegistered } from './eventsFixture';

/** /dev/events (EVENTS): the Goal-Setting Night page with made-up data. Registering saves nothing; ?ended: it's over; ?closed: registration closed early. */
export function Component() {
  const params = new URLSearchParams(window.location.search);
  const over = params.has('ended');
  const ended = over || params.has('closed');
  return <EventView event={{ ...sampleEvent, ended, status: over ? 'past' : ended ? 'closed' : 'open' }} going={sampleGoing}
    register={async () => { await new Promise((done) => setTimeout(done, 150)); return sampleRegistered; }} />;
}
