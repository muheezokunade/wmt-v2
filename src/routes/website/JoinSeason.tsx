import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FieldHelp } from '../../components/ui';
import {
  focusOptions,
  joinGroupLink,
  normalizeWhatsapp,
  registerSeason,
} from '../../lib/seasonJoin';
import { SiteNav } from './Website';
import s from './Website.module.css';

export function JoinSeason({ preview = false }: { preview?: boolean }) {
  const { season = '2027' } = useParams();
  const [step, setStep] = useState(1);
  const [details, setDetails] = useState({ name: '', email: '', phone: '' });
  const [focus, setFocus] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const group = joinGroupLink(import.meta.env.VITE_WMT_2027_WHATSAPP_GROUP);
  useEffect(() => {
    document.title = 'Join WMT ' + season;
  }, [season]);
  async function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (step === 1) {
      if (!details.name.trim() || !normalizeWhatsapp(details.phone)) {
        setError('Enter your first name and a valid WhatsApp number.');
        return;
      }
      setStep(2);
      return;
    }
    if (!focus.length) {
      setError('Choose at least one thing to work on.');
      return;
    }
    setBusy(true);
    try {
      if (!preview)
        await registerSeason({
          season,
          name: details.name.trim(),
          email: details.email.trim(),
          phone: normalizeWhatsapp(details.phone)!,
          focus,
        });
      setStep(3);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message === 'registration_rate_limited'
          ? 'Too many attempts. Wait a minute and try again.'
          : 'We couldn’t save your place. Try again in a moment.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.join}>
      <picture className={s.art} aria-hidden="true">
        <img
          src="/img/sign-in-1x.webp"
          srcSet="/img/sign-in-1x.webp 1x, /img/sign-in-2x.webp 2x"
          alt=""
        />
      </picture>
      <SiteNav />
      <main className={s.joinBody} id="main">
        {season !== '2027' ? (
          <>
            <h1>This season isn’t open</h1>
            <Link className={s.button} to="/join/2027">
              Join WMT 2027
            </Link>
          </>
        ) : step === 3 ? (
          <>
            <h1>Your place is saved</h1>
            <p>Goal-Setting Night is Wednesday 30 December at 8pm WAT.</p>
            {group && (
              <a
                className={s.button}
                href={group}
                rel="noreferrer"
                target="_blank"
              >
                Join the WhatsApp group
              </a>
            )}
            <Link className={s.ghost} to="/">
              Back to WMT
            </Link>
          </>
        ) : (
          <>
            <p>
              WMT {season} · Step {step} of 2
            </p>
            <h1>
              {step === 1 ? 'Save your place' : 'What do you want to work on?'}
            </h1>
            <form className={s.form} onSubmit={next}>
              {step === 1 ? (
                <>
                  {(
                    [
                      [
                        'name',
                        'First name',
                        'The name you want us to use.',
                        'text',
                        'given-name',
                      ],
                      [
                        'phone',
                        'WhatsApp number',
                        'Use a Nigerian mobile number or include your international code.',
                        'tel',
                        'tel',
                      ],
                      [
                        'email',
                        'Email',
                        'The email address you want to register with.',
                        'email',
                        'email',
                      ],
                    ] as const
                  ).map(([key, label, help, type, auto]) => (
                    <div className={s.field} key={key}>
                      <FieldHelp
                        label={<label htmlFor={'join-' + key}>{label}</label>}
                        help={help}
                      />
                      <input
                        id={'join-' + key}
                        type={type}
                        autoComplete={auto}
                        value={details[key]}
                        required
                        maxLength={key === 'email' ? 254 : 80}
                        onChange={(event) =>
                          setDetails({ ...details, [key]: event.target.value })
                        }
                      />
                    </div>
                  ))}
                </>
              ) : (
                <fieldset className={s.choices}>
                  <legend>Your focus</legend>
                  <FieldHelp
                    label="Choose what fits"
                    help="These choices tell us what you want to focus on when you join."
                  />
                  <div className={s.optionList}>
                    {focusOptions.map((option) => (
                      <label key={option}>
                        <input
                          type="checkbox"
                          checked={focus.includes(option)}
                          onChange={(e) =>
                            setFocus(
                              e.target.checked
                                ? [...focus, option]
                                : focus.filter((x) => x !== option),
                            )
                          }
                        />
                        {option}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {error && (
                <p className={s.notice} role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className={s.button} disabled={busy}>
                {busy ? 'Saving…' : step === 1 ? 'Continue' : 'Save my place'}
              </button>
              {step === 2 && (
                <button
                  type="button"
                  className={s.ghost}
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setStep(1);
                  }}
                >
                  Back
                </button>
              )}
            </form>
            <p className={s.center}>
              Goal-Setting Night · Wed 30 Dec · 8pm WAT
            </p>
            <p className={s.center}>
              Already a member? <Link to="/signin">Sign in</Link> ·{' '}
              <Link to="/privacy">Privacy</Link>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
