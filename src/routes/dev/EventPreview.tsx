import { EventView } from '../website/EventPage';
import { sampleEvent, sampleGoing, sampleRegistered } from './eventsFixture';

/** /dev/events (EVENTS): the Goal-Setting Night page with made-up data. Registering saves nothing; ?ended shows it closed. */
export function Component() {
  const ended = new URLSearchParams(window.location.search).has('ended');
  return <EventView event={{ ...sampleEvent, ended, status: ended ? 'closed' : 'open' }} going={sampleGoing}
    register={async () => { await new Promise((done) => setTimeout(done, 150)); return sampleRegistered; }} />;
}
