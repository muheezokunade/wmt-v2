import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { FieldError } from '../../components/ui';
import {
  checkEventForm, countdown, emptyEventForm, EVENT_FIELDS, GSN, gsnGroupLink, PILLARS, registerForEvent,
  type EventField, type EventForm, type Pillar,
} from '../../lib/events';
import s from './GoalSettingNight.module.css';

/**
 * /2027 (GSN-2027, #27 Reviewer 19 Dec 22:45): the 2027 Goal-Setting Night. Public, no sign-in, in the app's look
 * (Dawn or Dusk sky where Looks are on). Registration goes through the rate-limited registration Worker; nothing is
 * paid and no email or message is sent from here. `preview` (the /dev page) saves nothing.
 */
const WHEN = 'Wednesday 30 December · 8:00pm WAT';
const UNITS = [['days', 'Days'], ['hours', 'Hours'], ['minutes', 'Minutes'], ['seconds', 'Seconds']] as const;

function Countdown({ now }: { now: number }) {
  const left = countdown(now);
  if (!left) return <p className={s.live}>{Date.now() < Date.parse(GSN.endsAt) ? 'Happening now' : 'Thank you for coming. See you in 2027.'}</p>;
  return (
    <ol className={s.countdown} aria-label={`Starts in ${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}>
      {UNITS.map(([key, label]) => (
        <li key={key} aria-hidden="true"><strong>{String(left[key]).padStart(2, '0')}</strong><span>{label}</span></li>
      ))}
    </ol>
  );
}

export function GoalSettingNight({ preview = false, now: fixedNow }: { preview?: boolean; now?: number }) {
  const [now, setNow] = useState(() => fixedNow ?? Date.now());
  const [form, setForm] = useState<EventForm>(emptyEventForm);
  const [problems, setProblems] = useState<Partial<Record<EventField, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const group = gsnGroupLink();

  useEffect(() => {
    document.title = 'WMT 2027 Goal-Setting Night';
  }, []);
  useEffect(() => {
    if (fixedNow !== undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [fixedNow]);

  const set = <K extends keyof EventForm>(key: K, value: EventForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (problems[key as EventField]) setProblems((p) => ({ ...p, [key]: undefined }));
  };
  const togglePillar = (id: Pillar, on: boolean) =>
    set('pillars', on ? (form.pillars.length >= 2 ? form.pillars : [...form.pillars, id]) : form.pillars.filter((p) => p !== id));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const found = checkEventForm(form);
    setProblems(found);
    const first = EVENT_FIELDS.find((k) => found[k]);
    if (first) {
      document.getElementById(first === 'gender' || first === 'pillars' ? `gsn-${first}-first` : `gsn-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      if (!preview) await registerForEvent(form);
      setDone(true);
      window.setTimeout(() => document.getElementById('gsn-done')?.focus(), 0);
    } catch (cause) {
      setError(cause instanceof Error && cause.message === 'registration_rate_limited'
        ? 'Too many attempts. Wait a minute and try again.'
        : 'We couldn’t save your place. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  const described = (key: EventField, help?: string) =>
    [help, problems[key] ? `gsn-${key}-error` : ''].filter(Boolean).join(' ') || undefined;
  const text = (key: 'firstName' | 'lastName' | 'email' | 'phone', label: string, type: string, auto: string, help?: string) => (
    <div className={s.field}>
      <label htmlFor={`gsn-${key}`}>{label}</label>
      {help && <p id={`gsn-${key}-help`} className={s.help}>{help}</p>}
      <input
        id={`gsn-${key}`} type={type} autoComplete={auto} value={form[key]} maxLength={key === 'email' ? 254 : 80}
        inputMode={type === 'tel' ? 'tel' : undefined}
        aria-invalid={problems[key] ? true : undefined}
        aria-describedby={described(key, help ? `gsn-${key}-help` : undefined)}
        onChange={(e) => set(key, e.target.value)}
      />
      <FieldError id={`gsn-${key}-error`}>{problems[key]}</FieldError>
    </div>
  );

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Link to="/" aria-label="We Move Tomorrow home"><Logo height={40} variant="coloured" alt="" /></Link>
        <a className={s.topLink} href="#register">Register</a>
      </header>

      <main id="main">
        <section className={s.hero} aria-labelledby="gsn-title">
          <p className={s.kicker}>WMT 2027 · Free and online</p>
          <h1 id="gsn-title" className={s.title}>Goal-Setting Night</h1>
          <p className={s.when}>{WHEN}</p>
          <p className={s.lead}>One evening to set your 2027 goals, with a plan you can start on 1 January.</p>
          <Countdown now={now} />
          <a className={s.primary} href="#register">Save my place</a>
        </section>

        <section className={s.section} aria-labelledby="gsn-night">
          <h2 id="gsn-night" className={s.h2}>What happens on the night</h2>
          <p className={s.text}>
            We set goals together across the four areas WMT works on, and you leave with a plan for the first week of January.
          </p>
          <ul className={s.pillars}>
            {PILLARS.map((p) => (
              <li key={p.id}><strong>{p.label}</strong><span>{p.line}</span></li>
            ))}
          </ul>
          <p className={s.text}>Hosted by Muheez, with Shukrah co-hosting and Ameenat moderating. On Google Meet: the link comes to you after you register.</p>
        </section>

        <section className={s.section} aria-labelledby="gsn-who">
          <h2 id="gsn-who" className={s.h2}>Who it’s for</h2>
          <ul className={s.who}>
            <li>Muslim brothers and sisters who want 2027 to look different from 2026.</li>
            <li>Anyone who sets goals in January and loses them by March.</li>
            <li>WMT members, past members and friends. You don’t need to be a member.</li>
          </ul>
        </section>

        <section className={s.section} id="register" aria-labelledby="gsn-register">
          {done ? (
            <div className={s.done}>
              <h2 id="gsn-register" className={s.h2}><span id="gsn-done" tabIndex={-1}>Your place is saved</span></h2>
              <p className={s.text}>See you on {WHEN}. Join the group for updates, and add the night to your calendar.</p>
              <div className={s.actions}>
                <a className={s.primary} href={group} target="_blank" rel="noreferrer">Join the WhatsApp group</a>
                <a className={s.secondary} href="/events/gsn-2027.ics" download="wmt-goal-setting-night.ics">Add to calendar</a>
              </div>
            </div>
          ) : (
            <>
              <h2 id="gsn-register" className={s.h2}>Register</h2>
              <p className={s.text}>It’s free. If you’ve registered before, registering again with the same email updates your details.</p>
              <form className={s.form} onSubmit={submit} noValidate>
                <div className={s.pair}>
                  {text('firstName', 'First name', 'text', 'given-name')}
                  {text('lastName', 'Last name', 'text', 'family-name')}
                </div>
                {text('email', 'Email', 'email', 'email')}
                {text('phone', 'WhatsApp number', 'tel', 'tel', 'A Nigerian number, or include your country code, like +44.')}

                <fieldset className={s.choices} aria-describedby={described('gender')}>
                  <legend>Are you a brother or a sister?</legend>
                  <div className={s.options}>
                    {(['brother', 'sister'] as const).map((g, i) => (
                      <label key={g}>
                        <input id={i === 0 ? 'gsn-gender-first' : undefined} type="radio" name="gsn-gender" value={g}
                          checked={form.gender === g} onChange={() => set('gender', g)} />
                        {g === 'brother' ? 'Brother' : 'Sister'}
                      </label>
                    ))}
                  </div>
                  <FieldError id="gsn-gender-error">{problems.gender}</FieldError>
                </fieldset>

                <fieldset className={s.choices} aria-describedby={['gsn-pillars-help', problems.pillars ? 'gsn-pillars-error' : ''].filter(Boolean).join(' ')}>
                  <legend>Which area matters most to you in 2027?</legend>
                  <p id="gsn-pillars-help" className={s.help}>Choose up to two.</p>
                  <div className={s.options}>
                    {PILLARS.map((p, i) => {
                      const on = form.pillars.includes(p.id);
                      return (
                        <label key={p.id}>
                          <input id={i === 0 ? 'gsn-pillars-first' : undefined} type="checkbox" checked={on}
                            disabled={!on && form.pillars.length >= 2} onChange={(e) => togglePillar(p.id, e.target.checked)} />
                          {p.label}
                        </label>
                      );
                    })}
                  </div>
                  <FieldError id="gsn-pillars-error">{problems.pillars}</FieldError>
                </fieldset>

                <div className={s.consents}>
                  <label>
                    <input type="checkbox" checked={form.reminder} onChange={(e) => set('reminder', e.target.checked)} />
                    Remind me about the night (optional)
                  </label>
                  <label>
                    <input type="checkbox" checked={form.contact} onChange={(e) => set('contact', e.target.checked)} />
                    I’m happy to hear about joining WMT (optional)
                  </label>
                </div>

                {error && <p className={s.notice} role="alert">{error}</p>}
                <button type="submit" className={s.primary} disabled={busy}>{busy ? 'Saving…' : 'Save my place'}</button>
                <p className={s.small}>We use your details for this event only. <Link to="/privacy">Privacy</Link></p>
              </form>
            </>
          )}
        </section>
      </main>

      <footer className={s.footer}>
        <p>We Move Tomorrow · <Link to="/">wemovetomorrow.com</Link></p>
      </footer>
    </div>
  );
}
