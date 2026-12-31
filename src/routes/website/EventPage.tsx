import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { JoinLink } from './JoinLink';
import { FieldError } from '../../components/ui';
import {
  EVENT_FIELDS, GOING_SHOWN_FROM, calendarLink, checkEventForm, emptyEventForm, eventWhen, googleCalendarLink,
  registerForEvent, registrationProblem, useEventGoing, useEventPage,
  type EventField, type EventForm, type EventGoing, type PublicEvent, type Registered,
} from '../../lib/events';
import { dayOfMonth, timesElsewhere } from '../../lib/eventWhen';
import { COVERS_SCREEN, imageSet } from './imageSet';
import { Footer, SiteNav } from './WebsitePage';
import s from './Website.module.css';
import e from './EventPage.module.css';
import { everyDayLine } from '../../lib/prayersApart';

/**
 * EVENTS (#27, Reviewer 20 Dec) and EVENTS-DESIGN (Muheez, 20 Dec, the design canvas): /events/:key in the home
 * page's scenes. Registering sits on the first screen where the home page's two buttons sit: "N people are going",
 * first name and WhatsApp side by side, email, Register free. After registering, the same place says "You're in",
 * with the Meet link, Add to calendar and the WhatsApp group. Each later scene pairs Register free with one more
 * step. No link to the meeting or the group shows before registering. An event that's over, or closed to new people
 * (UX audit M-22), says which, and leads on to WMT 2027 with one more scene in place of the event's own.
 */

/** On wide screens, where each photo's subject sits (as on the design canvas): the skyline, the notebook, the call, the mosque. */
const FOCUS: Record<string, string> = { 'gsn-hero': '62%', 'gsn-reflect': '72%', 'gsn-together': '58%', 'gsn-dawn': '82%' };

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
  const position = { '--focus': FOCUS[name] ?? '50%' } as CSSProperties;
  const placeholder = { ...position, '--ph': `url(/img/website/${name}-1x.webp)` } as CSSProperties;
  return <picture className={s.art + ' ' + e.art} aria-hidden="true" ref={picture} style={opening || !visible ? position : placeholder}>
    {visible && <img src={'/img/website/' + name + '-1x.webp'} srcSet={imageSet(name)} sizes={COVERS_SCREEN} alt=""
      loading={opening ? 'eager' : 'lazy'} fetchPriority={opening ? 'high' : 'low'}
      data-loaded={opening || loaded ? '' : undefined}
      ref={(img) => { if (!opening && img?.complete && img.naturalWidth) setLoaded(true); }}
      onLoad={opening ? undefined : () => setLoaded(true)} />}
  </picture>;
}

const LABELS: Record<EventField, { label: string; type: string; auto: string }> = {
  firstName: { label: 'First name', type: 'text', auto: 'given-name' },
  phone: { label: 'WhatsApp number', type: 'tel', auto: 'tel' },
  email: { label: 'Email', type: 'email', auto: 'email' },
};

/** The pillars' own colours, lifted to read on the dark photos; any other chip has a plain dot. */
const CHIP_DOT: Record<string, string> = { Faith: '#3fb3a3', Health: '#7cc277', Learning: '#6fa3dc', Work: '#b58ad2' };

type Register = (form: EventForm) => Promise<Registered>;

function Going({ going }: { going?: EventGoing | null }) {
  if (!going || going.going < GOING_SHOWN_FROM) return null;
  return (
    <p className={e.going}>
      <span className={e.faces} aria-hidden="true">{going.initials.map((letter, i) => <span key={i} className={e.face}>{letter}</span>)}</span>
      <span>{going.going} people are going</span>
    </p>
  );
}

function RegisterForm({ event, register, going, onDone }: {
  event: PublicEvent; register: Register; going?: EventGoing | null; onDone: (r: Registered, name: string) => void;
}) {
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
  const field = (key: EventField) => {
    const { label, type, auto } = LABELS[key];
    return (
      <div className={e.field} key={key}>
        <label htmlFor={'event-' + key} className={e.hidden}>{label}</label>
        <input id={'event-' + key} className={e.input} type={type} autoComplete={auto} placeholder={label} value={form[key]}
          maxLength={key === 'email' ? 254 : 80} aria-invalid={problems[key] ? true : undefined}
          aria-describedby={problems[key] ? 'event-' + key + '-error' : undefined}
          onChange={(ev) => {
            setForm({ ...form, [key]: ev.target.value });
            if (problems[key]) setProblems({ ...problems, [key]: undefined });
          }} />
        <FieldError id={'event-' + key + '-error'}>{problems[key]}</FieldError>
      </div>
    );
  };
  return (
    <form className={e.form} onSubmit={submit} noValidate aria-label={'Register for ' + event.title}>
      <Going going={going} />
      <div className={e.pair}>{field('firstName')}{field('phone')}</div>
      {field('email')}
      {error && <p className={e.notice} role="alert">{error}</p>}
      {/* TURNSTILE-JOIN: where Cloudflare's tick box goes if it asks for one (empty, and off, otherwise). */}
      <div className={e.robot} data-turnstile-anchor="" />
      <button type="submit" className={s.button} disabled={busy}>{busy ? 'Registering…' : 'Register free'}</button>
      <p className={e.small}>No sign-up or payment. You get the Meet link as soon as you register.</p>
    </form>
  );
}

function Done({ event, done, name }: { event: PublicEvent; done: Registered; name: string }) {
  const google = googleCalendarLink({ ...done, subline: event.subline });
  const calendar = calendarLink(event.key, done.token);
  return (
    <div id="event-done" className={e.done} role="status" tabIndex={-1}>
      <span className={e.check} aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </span>
      <h2 className={e.doneTitle}>You’re in{name ? ', ' + name : ''}. See you on {dayOfMonth(done.starts_at)}.</h2>
      {done.meet_link && <p className={e.doneLine}>Your Meet link: <a className={e.link} href={done.meet_link} target="_blank" rel="noopener noreferrer">{done.meet_link.replace(/^https:\/\//, '')}</a></p>}
      <div className={s.buttons + ' ' + e.doneButtons}>
        {calendar
          ? <a className={s.button} href={calendar}>Add to calendar</a>
          : <a className={s.button} href={google} target="_blank" rel="noopener noreferrer">Add to calendar</a>}
        {done.whatsapp_link && <a className={s.ghost} href={done.whatsapp_link} target="_blank" rel="noopener noreferrer">Join the WhatsApp group</a>}
      </div>
      {calendar && <a className={e.textLink} href={google} target="_blank" rel="noopener noreferrer">Or add to Google Calendar</a>}
    </div>
  );
}

/** After the event, or once an admin has closed registration: what's next instead of the event's own scenes. */
const next = () => ({ title: 'Every day counts', text: everyDayLine().replace('\n', ' '), image: 'day', chips: undefined });

function JoinNext({ second }: { second?: boolean }) {
  return <JoinLink className={second ? s.ghost : s.button} />;
}

/** The page itself, also used by tests and the /dev preview. */
export function EventView({ event, register, going }: { event: PublicEvent; register: Register; going?: EventGoing | null }) {
  const [done, setDone] = useState<{ r: Registered; name: string } | null>(null);
  useEffect(() => { document.title = event.title + ' · WMT'; }, [event.title]);
  useEffect(() => { if (done) document.getElementById('event-done')?.focus({ preventScroll: true }); }, [done]);
  const toForm = () => {
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('register')?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    window.setTimeout(() => document.getElementById(done ? 'event-done' : 'event-firstName')?.focus({ preventScroll: true }), smooth ? 450 : 0);
  };
  const first = <button type="button" className={s.button} onClick={toForm}>{done ? 'You’re registered' : 'Register free'}</button>;
  // The second button of each later scene: one more step, as designed. Links to the meeting and the group need registering.
  const second = (i: number, last: boolean) => {
    if (last) {
      return done?.r.whatsapp_link
        ? <a className={s.ghost} href={done.r.whatsapp_link} target="_blank" rel="noopener noreferrer">Join the WhatsApp group</a>
        : <button type="button" className={s.ghost} onClick={toForm}>Join the WhatsApp group</button>;
    }
    if (i === 1) return <Link className={s.ghost} to="/manifesto">Read our manifesto</Link>;
    const calendar = done ? calendarLink(event.key, done.r.token) : null;
    return calendar
      ? <a className={s.ghost} href={calendar}>Add to calendar</a>
      : <a className={s.ghost} target="_blank" rel="noopener noreferrer"
          href={googleCalendarLink({ ...event, meet_link: done?.r.meet_link ?? null, whatsapp_link: done?.r.whatsapp_link ?? null })}>Add to calendar</a>;
  };
  // "ended" from the database covers both an event that's over and one an admin has closed early.
  const over = event.status === 'past' || new Date(event.ends_at).getTime() <= Date.now();
  const hero = { title: event.title, text: eventWhen(event.starts_at), image: event.hero_image, chips: undefined };
  const scenes = [hero, ...(event.ended ? [next()] : event.scenes)];
  return (
    <div className={s.site}>
      <main id="main">
        {scenes.map((scene, i) => {
          const Heading = i === 0 ? 'h1' : 'h2';
          const last = i > 0 && i === scenes.length - 1;
          return (
            <section key={i} className={s.scene + ' ' + (i === 0 ? s.opening : '')} aria-labelledby={'event-scene-' + i}>
              <Art name={scene.image} opening={i === 0} />
              {i === 0 && <SiteNav />}
              <div className={s.intro}>
                <Heading id={'event-scene-' + i}>{scene.title}</Heading>
                {scene.text && <p className={i === 0 ? e.when : e.line}>{scene.text}</p>}
                {i === 0 && !event.ended && event.subline && <p className={e.subline}>{event.subline}</p>}
                {scene.chips && scene.chips.length > 0 && (
                  <ul className={e.chips} aria-label="Areas of life">
                    {scene.chips.map((chip) => <li key={chip} className={e.chip}><span className={e.dot} style={{ background: CHIP_DOT[chip] ?? '#ffffffb3' }} aria-hidden="true" />{chip}</li>)}
                  </ul>
                )}
              </div>
              {i === 0 ? (
                <div id="register" className={s.actions + ' ' + e.register}>
                  {event.ended
                    ? (
                      <div className={e.over}>
                        <p className={e.ended}>{over ? 'This event has ended.' : 'Registration is closed.'}</p>
                        {over && event.has_recording
                          ? <Link className={s.button} to={'/events/' + event.key + '/recording'}>Watch the recording</Link>
                          : null}
                        <p className={e.overLine}>{over ? 'WMT 2027 is next.' : 'If you’ve registered, your place is safe. WMT 2027 is next.'}</p>
                        <JoinNext second={over && event.has_recording} />
                      </div>
                    )
                    : done
                      ? <Done event={event} done={done.r} name={done.name} />
                      : <RegisterForm event={event} register={register} going={going} onDone={(r, name) => setDone({ r, name })} />}
                </div>
              ) : (
                <div className={s.actions}>
                  {last && !event.ended && <p className={e.elsewhere}>{timesElsewhere(event.starts_at).join(' · ')}</p>}
                  <div className={s.buttons}>
                    {event.ended
                      ? <><Link className={s.button} to="/how-it-works">How it works</Link><Link className={s.ghost} to="/rules">Read the rules</Link></>
                      : <>{first}{second(i, last)}</>}
                  </div>
                </div>
              )}
            </section>
          );
        })}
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
  const going = useEventGoing(key);
  if (page.isPending && page.fetchStatus !== 'idle') return <Status title="Loading…" line="Getting the event." />;
  if (page.isError) return <Status title="We couldn’t load this event" line="Check your connection, then reload the page." />;
  if (!page.data) return <Status title="We couldn’t find that event" line="It may have moved, or the link may be wrong." />;
  return <EventView event={page.data} going={going.data} register={(form) => registerForEvent(page.data!.key, form)} />;
}
