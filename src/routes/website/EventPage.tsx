import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FieldError } from '../../components/ui';
import {
  EVENT_FIELDS, calendarLink, checkEventForm, descriptionParagraphs, emptyEventForm, eventWhen, googleCalendarLink,
  registerForEvent, registrationProblem, useEventPage, type EventField, type EventForm, type PublicEvent, type Registered,
} from '../../lib/events';
import { imageSet } from './imageSet';
import { Footer, SiteNav } from './Website';
import s from './Website.module.css';
import e from './EventPage.module.css';

/**
 * EVENTS (#27, Reviewer 20 Dec): /events/:key, in the Goal-Setting Night page's scenes (one photo, one line, two
 * buttons). "Register free" goes to a short form; after registering the page shows the WhatsApp group, the Meet link,
 * Add to calendar and Add to Google Calendar. A closed or past event says it has ended.
 */

function Art({ name, opening }: { name: string; opening: boolean }) {
  const picture = useRef<HTMLPictureElement>(null);
  const [visible, setVisible] = useState(opening || typeof IntersectionObserver === 'undefined');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const section = picture.current?.parentElement;
    if (visible || !section) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setVisible(true); }, { threshold: 0.01 });
    observer.observe(section);
    return () => observer.disconnect();
  }, [visible]);
  const placeholder = { '--ph': `url(/img/website/${name}-1x.webp)` } as CSSProperties;
  return <picture className={s.art} aria-hidden="true" ref={picture} style={opening || !visible ? undefined : placeholder}>
    {visible && <img src={'/img/website/' + name + '-1x.webp'} srcSet={imageSet(name)} alt=""
      loading={opening ? 'eager' : 'lazy'} fetchPriority={opening ? 'high' : 'low'}
      data-loaded={opening || loaded ? '' : undefined}
      ref={(img) => { if (!opening && img?.complete && img.naturalWidth) setLoaded(true); }}
      onLoad={opening ? undefined : () => setLoaded(true)} />}
  </picture>;
}

const LABELS: Record<EventField, { label: string; type: string; auto: string; help?: string }> = {
  firstName: { label: 'First name', type: 'text', auto: 'given-name' },
  phone: { label: 'WhatsApp number', type: 'tel', auto: 'tel', help: 'A Nigerian number, or include your country code.' },
  email: { label: 'Email', type: 'email', auto: 'email' },
};

type Register = (form: EventForm) => Promise<Registered>;

function RegisterForm({ event, register, onDone }: { event: PublicEvent; register: Register; onDone: (r: Registered, name: string) => void }) {
  const [form, setForm] = useState<EventForm>(emptyEventForm);
  const [problems, setProblems] = useState<Partial<Record<EventField, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const found = checkEventForm(form);
    setProblems(found);
    const first = EVENT_FIELDS.find((f) => found[f]);
    if (first) {
      document.getElementById('event-' + first)?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      onDone(await register(form), form.firstName.trim());
    } catch (cause) {
      setError(registrationProblem(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={s.form} onSubmit={submit} noValidate aria-label={'Register for ' + event.title}>
      {EVENT_FIELDS.map((key) => {
        const { label, type, auto, help } = LABELS[key];
        return (
          <div className={s.field} key={key}>
            <label htmlFor={'event-' + key}>{label}</label>
            {help && <p id={'event-' + key + '-help'} className={s.helper}>{help}</p>}
            <input id={'event-' + key} type={type} autoComplete={auto} value={form[key]} maxLength={key === 'email' ? 254 : 80}
              aria-invalid={problems[key] ? true : undefined}
              aria-describedby={[help ? 'event-' + key + '-help' : '', problems[key] ? 'event-' + key + '-error' : ''].filter(Boolean).join(' ') || undefined}
              onChange={(ev) => {
                setForm({ ...form, [key]: ev.target.value });
                if (problems[key]) setProblems({ ...problems, [key]: undefined });
              }} />
            <FieldError id={'event-' + key + '-error'}>{problems[key]}</FieldError>
          </div>
        );
      })}
      <fieldset className={e.ticks}>
        <legend>If you’d like</legend>
        <label className={e.tick}>
          <input type="checkbox" checked={form.reminder} onChange={(ev) => setForm({ ...form, reminder: ev.target.checked })} />
          <span>Remind me before it starts</span>
        </label>
        <label className={e.tick}>
          <input type="checkbox" checked={form.contact} onChange={(ev) => setForm({ ...form, contact: ev.target.checked })} />
          <span>Tell me about future WMT events</span>
        </label>
      </fieldset>
      {error && <p className={s.notice} role="alert">{error}</p>}
      <button type="submit" className={s.button} disabled={busy}>{busy ? 'Registering…' : 'Register'}</button>
      <p className={e.small}>Free. We use your details for this event. <Link to="/privacy">Privacy</Link></p>
    </form>
  );
}

function Done({ event, done, name }: { event: PublicEvent; done: Registered; name: string }) {
  const calendar = calendarLink(event.key, done.token);
  return (
    <div className={e.done} role="status">
      <h3>You’re in{name ? ', ' + name : ''}.</h3>
      <p>{eventWhen(done.starts_at)}</p>
      {done.whatsapp_link && <a className={s.button} href={done.whatsapp_link} target="_blank" rel="noopener noreferrer">Join the WhatsApp group</a>}
      {calendar && <a className={s.ghost} href={calendar}>Add to calendar</a>}
      <a className={s.ghost} href={googleCalendarLink({ ...done, subline: event.subline })} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>
      {done.meet_link && <p>Join online on the night: <a className={e.link} href={done.meet_link} target="_blank" rel="noopener noreferrer">{done.meet_link}</a></p>}
    </div>
  );
}

/** The page itself, also used by tests and the /dev preview. */
export function EventView({ event, register }: { event: PublicEvent; register: Register }) {
  const [done, setDone] = useState<{ r: Registered; name: string } | null>(null);
  useEffect(() => { document.title = event.title + ' · WMT'; }, [event.title]);
  const toForm = () => {
    document.getElementById('register')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => document.getElementById(done ? 'register-title' : 'event-firstName')?.focus({ preventScroll: true }), 400);
  };
  const scenes = [{ title: event.title, text: event.subline || eventWhen(event.starts_at), image: event.hero_image }, ...event.scenes];
  return (
    <div className={s.site}>
      <main id="main">
        {scenes.map((scene, i) => {
          const Heading = i === 0 ? 'h1' : 'h2';
          return (
            <section key={i} className={s.scene + ' ' + (i === 0 ? s.opening : '')} aria-labelledby={'event-scene-' + i}>
              <Art name={scene.image} opening={i === 0} />
              {i === 0 && <SiteNav />}
              <div className={s.intro}>
                <Heading id={'event-scene-' + i}>{scene.title}</Heading>
                {scene.text && <p>{scene.text}</p>}
              </div>
              <div className={s.actions}>
                {event.ended ? (
                  i === 0 && <p className={e.ended}>This event has ended</p>
                ) : (
                  <div className={s.buttons}>
                    <button type="button" className={s.button} onClick={toForm}>{done ? 'You’re registered' : 'Register free'}</button>
                    {i === 0 && <a className={s.ghost} href="#register">What happens</a>}
                  </div>
                )}
              </div>
            </section>
          );
        })}
        <section id="register" className={e.register} aria-labelledby="register-title">
          <div className={e.registerBody}>
            <h2 id="register-title" tabIndex={-1}>{event.ended ? 'This event has ended' : done ? 'See you there' : 'Register free'}</h2>
            <p className={e.when}>{eventWhen(event.starts_at)}</p>
            <div className={e.about}>{descriptionParagraphs(event.description).map((p, i) => <p key={i}>{p}</p>)}</div>
            {event.ended ? (
              <Link className={s.button} to="/">See what’s on at WMT</Link>
            ) : done ? (
              <Done event={event} done={done.r} name={done.name} />
            ) : (
              <RegisterForm event={event} register={register} onDone={(r, name) => setDone({ r, name })} />
            )}
            <p className={e.small}>New to WMT? <Link to="/join/2027">Join WMT 2027</Link></p>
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

/** /events/:key */
export function EventPage() {
  const { key } = useParams();
  const page = useEventPage(key);
  if (page.isPending && page.fetchStatus !== 'idle') return <Status title="Loading…" line="Getting the event." />;
  if (page.isError) return <Status title="We couldn’t load this event" line="Check your connection, then reload the page." />;
  if (!page.data) return <Status title="We couldn’t find that event" line="It may have moved, or the link may be wrong." />;
  return <EventView event={page.data} register={(form) => registerForEvent(page.data!.key, form)} />;
}
