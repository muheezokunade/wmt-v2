import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FieldError } from '../../components/ui';
import {
  FEEDBACK_FIELDS, checkFeedback, emptyFeedback, eventSummary, feedbackProblem, recordingEmbed, rememberedRecording, rememberRecording,
  submitEventFeedback, useEventPage,
  type FeedbackField, type FeedbackForm, type PublicEvent,
} from '../../lib/events';
import { APP_ORIGIN } from '../../lib/mainAddress';
import { JoinLink } from './JoinLink';
import { Footer, SiteNav } from './WebsitePage';
import { COVERS_SCREEN, imageSet } from './imageSet';
import s from './Website.module.css';
import e from './EventPage.module.css';
import r from './RecordingPage.module.css';

/**
 * EVENT-RECORDING (Muheez, 31 Dec): /events/:key/recording. A few quick questions about the night, then the recording
 * plays here with the way to join WMT under it, instead of a link sent by email. The recording's link comes from the
 * server only after the answers are saved. This device remembers it, so nobody answers twice.
 */

type Choice = { value: string; label: string };
const THERE: Choice[] = [{ value: 'yes', label: 'I was there' }, { value: 'no', label: 'I missed it' }];
const RATING: Choice[] = [{ value: '4', label: 'Loved it' }, { value: '3', label: 'Good' }, { value: '2', label: 'Okay' }, { value: '1', label: 'Not for me' }];
const WMT: Choice[] = [{ value: 'want', label: 'Not yet, but I want to' }, { value: 'in', label: 'I’m already in' }, { value: 'not_now', label: 'Not right now' }];

function Choices({ name, legend, options, value, problem, onPick }: {
  name: FeedbackField; legend: string; options: Choice[]; value: string; problem?: string; onPick: (value: string) => void;
}) {
  return (
    <fieldset className={r.group} aria-describedby={problem ? 'feedback-' + name + '-error' : undefined}>
      <legend className={r.question}>{legend}</legend>
      <div className={r.choices}>
        {options.map((option, i) => (
          <label key={option.value} className={r.choice}>
            <input type="radio" name={name} value={option.value} checked={value === option.value} id={i === 0 ? 'feedback-' + name : undefined}
              onChange={() => onPick(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      <FieldError id={'feedback-' + name + '-error'}>{problem}</FieldError>
    </fieldset>
  );
}

type Send = (form: FeedbackForm) => Promise<{ recording_url: string }>;

function Feedback({ event, send, onDone }: { event: PublicEvent; send: Send; onDone: (url: string, form: FeedbackForm) => void }) {
  const [form, setForm] = useState<FeedbackForm>(emptyFeedback);
  const [problems, setProblems] = useState<Partial<Record<FeedbackField, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: FeedbackField | 'takeaway' | 'better', value: string) => {
    setForm((was) => ({ ...was, [key]: value }));
    setProblems((was) => ({ ...was, [key]: undefined }));
  };
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const found = checkFeedback(form);
    setProblems(found);
    const first = FEEDBACK_FIELDS.find((f) => found[f]);
    if (first) {
      document.getElementById('feedback-' + first)?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      onDone((await send(form)).recording_url, form);
    } catch (cause) {
      setError(feedbackProblem(cause));
    } finally {
      setBusy(false);
    }
  }
  const field = (key: 'firstName' | 'email', label: string, type: string, auto: string) => (
    <div className={r.field}>
      <label htmlFor={'feedback-' + key} className={r.label}>{label}</label>
      <input id={'feedback-' + key} className={e.input} type={type} autoComplete={auto} value={form[key]} maxLength={key === 'email' ? 254 : 80}
        aria-invalid={problems[key] ? true : undefined} aria-describedby={problems[key] ? 'feedback-' + key + '-error' : undefined}
        onChange={(ev) => set(key, ev.target.value)} />
      <FieldError id={'feedback-' + key + '-error'}>{problems[key]}</FieldError>
    </div>
  );
  const words = (key: 'takeaway' | 'better', label: string) => (
    <div className={r.field}>
      <label htmlFor={'feedback-' + key} className={r.question}>{label} <span className={r.optional}>Optional</span></label>
      <textarea id={'feedback-' + key} className={e.input + ' ' + r.words} rows={2} maxLength={2000} value={form[key]} onChange={(ev) => set(key, ev.target.value)} />
    </div>
  );
  return (
    <form className={r.card} onSubmit={submit} noValidate aria-label={'Feedback on ' + event.title}>
      <Choices name="there" legend="Were you with us that night?" options={THERE} value={form.there} problem={problems.there} onPick={(v) => set('there', v)} />
      {form.there === 'yes' && <>
        <Choices name="rating" legend="How was it?" options={RATING} value={form.rating} problem={problems.rating} onPick={(v) => set('rating', v)} />
        {words('takeaway', 'What’s one thing you’re taking with you?')}
        {words('better', 'What should we do better next time?')}
      </>}
      <Choices name="wmt" legend="Have you joined WMT?" options={WMT} value={form.wmt} problem={problems.wmt} onPick={(v) => set('wmt', v)} />
      <div className={r.pair}>{field('firstName', 'First name', 'text', 'given-name')}{field('email', 'Email', 'email', 'email')}</div>
      {error && <p className={e.notice} role="alert">{error}</p>}
      <div className={e.robot} data-turnstile-anchor="" />
      <button type="submit" className={s.button + ' ' + r.send} disabled={busy}>{busy ? 'Opening…' : 'Open the recording'}</button>
      <p className={e.small}>Only the people who run WMT see your answers. They help us plan the next one.</p>
    </form>
  );
}

function Next({ wmt }: { wmt: FeedbackForm['wmt'] }) {
  if (wmt === 'in') {
    return (
      <div className={r.next}>
        <h2>Now put it to work</h2>
        <p>Choose one goal from what you hear, and add it to your month.</p>
        <div className={s.buttons}><a className={s.button} href={APP_ORIGIN + '/goals'}>Open WMT</a></div>
      </div>
    );
  }
  return (
    <div className={r.next}>
      <h2>Do you want to move tomorrow?</h2>
      <p>Setting a goal is the easy part. In WMT, you have a family and a buddy who notice when you go quiet. Take 10 days to see if it’s where you want to be.</p>
      <div className={s.buttons}>
        <JoinLink className={s.button} />
        <Link className={s.ghost} to="/how-it-works">How it works</Link>
      </div>
    </div>
  );
}

/** The page itself, also used by tests and the /dev preview. */
export function RecordingView({ event, send, start }: { event: PublicEvent; send: Send; start?: { url: string; name: string; wmt: FeedbackForm['wmt'] } | null }) {
  const [open, setOpen] = useState(start ?? null);
  const [fresh, setFresh] = useState(false);
  useEffect(() => { document.title = event.title + ' recording · WMT'; }, [event.title]);
  useEffect(() => { if (fresh) { window.scrollTo?.(0, 0); document.getElementById('recording-title')?.focus({ preventScroll: true }); } }, [fresh]);
  const player = open ? recordingEmbed(open.url) : null;
  const summary = eventSummary(event.key);
  return (
    <div className={s.site}>
      <main id="main">
        <section className={s.scene + ' ' + r.scene} aria-labelledby="recording-title">
          <picture className={s.art} aria-hidden="true">
            <img src={'/img/website/' + event.hero_image + '-1x.webp'} srcSet={imageSet(event.hero_image)} sizes={COVERS_SCREEN} alt="" fetchPriority="high" />
          </picture>
          <SiteNav />
          <div className={s.intro + ' ' + r.intro}>
            <h1 id="recording-title" tabIndex={-1}>{open ? (open.name ? 'Here you go, ' + open.name : 'Here you go') : <>Watch <span className={r.title}>{event.title}</span></>}</h1>
            <p className={e.line}>{open ? 'The talks from ' + event.title + '.' : 'Answer a few quick questions, and the recording opens right here.'}</p>
          </div>
          <div className={r.body}>
            {open
              ? <>
                {player
                  ? <div className={r.player}><iframe src={player} title={event.title + ' recording'} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div>
                  : <p className={e.notice}>The recording couldn’t open here. <a className={e.link} href={open.url} target="_blank" rel="noopener noreferrer">Watch it on YouTube</a></p>}
                {summary && <p className={r.read}><a className={s.ghost} href={summary} target="_blank" rel="noopener">Read the summary (PDF)</a></p>}
                <Next wmt={open.wmt} />
              </>
              : <Feedback event={event} send={send} onDone={(url, form) => {
                const kept = { url, name: form.firstName.trim(), wmt: form.wmt };
                rememberRecording(event.key, kept);
                setOpen(kept);
                setFresh(true);
              }} />}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

function Status({ title, line }: { title: string; line: string }) {
  return (
    <div className={s.site}>
      <SiteNav />
      <main id="main" className={e.status}>
        <h1>{title}</h1>
        <p>{line}</p>
        <Link className={s.button} to="/">Back to WMT</Link>
      </main>
      <Footer />
    </div>
  );
}

/** /events/:key/recording */
export function RecordingPage() {
  const { key } = useParams();
  const page = useEventPage(key);
  if (page.isPending && page.fetchStatus !== 'idle') return <Status title="Loading…" line="Getting the recording." />;
  if (page.isError) return <Status title="We couldn’t load this page" line="Check your connection, then reload the page." />;
  if (!page.data) return <Status title="We couldn’t find that event" line="It may have moved, or the link may be wrong." />;
  if (!page.data.has_recording) return <Status title="The recording isn’t up yet" line="Come back to this page a little later." />;
  return <RecordingView event={page.data} start={rememberedRecording(page.data.key)} send={(form) => submitEventFeedback(page.data!.key, form)} />;
}
