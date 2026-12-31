import { RecordingView } from '../website/RecordingPage';
import { sampleEvent } from './eventsFixture';

/** /dev/events/:key/recording (EVENT-RECORDING), with made-up data. Sending saves nothing; ?open=in|want|not_now: answered already. */
export function Component() {
  const wmt = new URLSearchParams(window.location.search).get('open') as 'in' | 'want' | 'not_now' | null;
  const url = 'https://youtu.be/AAAAAAAAAAA';
  return <RecordingView event={{ ...sampleEvent, ended: true, status: 'past', has_recording: true }} start={wmt ? { url, name: 'Aisha', wmt } : null}
    send={async () => { await new Promise((done) => setTimeout(done, 150)); return { recording_url: url }; }} />;
}
