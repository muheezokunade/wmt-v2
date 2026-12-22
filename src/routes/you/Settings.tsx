import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, FieldHelp, SubHeader, TextButton, Toggle } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { quranLanguages, quranLanguageKey, useQuranLanguage, type QuranLanguage } from '../../lib/quranAyah';
import { writeQuran } from '../../lib/quran';
import { useSpace } from '../../app/space';
import { hasFamilyConsent, useFamilyConsent } from '../../lib/onboarding';
import { useAuth } from '../../lib/auth';
import { NOTIFICATION_TOPICS, useSetTopic, useTopicsOff } from '../../lib/notificationTopics';
import { pushState, sendTestPush, testPushAvailable, turnOffPush, turnOnPush, type PushState, type TestPushResult } from '../../lib/push';
import { rememberSpace, useMySpaces } from '../../lib/spaces';
import { METHODS, PRAYERS, salahMustKey, setSalahMust, useSalahMust } from '../../lib/prayer';
import { buildMyDataZip, profileKey, savePrayerPlace, setMyTimeZone, timeZones, updateProfile, useProfile } from '../../lib/you';
import { setWorshipCardsHidden, shareCardsKey, useMyShareCards } from '../../lib/shareCards';
import { clearPrayerLocation, locationLabel, prayerLocationKey, todayIn, usePrayerLocation } from '../../lib/prayerLocation';
import { UseMyLocation } from '../../components/UseMyLocation';
import { MoveMe } from './MoveMe';
import { LookPicker } from './LookPicker';
import { ReportProblem } from './ReportProblem';
import { SignOutEverywhere } from './SignOutEverywhere';
import { WhatsappReminders } from './WhatsappReminders';
import s from './You.module.css';

/**
 * Settings and covenant (/you/settings; 07 C18): profile, Space switcher, what the Buddy Family
 * sees, download my data, delete account. Brother/Sister is read-only (DEC-33) and family
 * visibility is what the member agreed when they joined (DEC-34); both change through an admin.
 * Reminders, prayer city, leaderboard opt-out and the covenant come with their own tasks (D-08,
 * G-17, G-02, D-11).
 */
export function Component() {
  const auth = useAuth();
  const space = useSpace();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const profile = useProfile(userId);
  const familyConsent = useFamilyConsent(space.id, userId);
  const spaces = useMySpaces(userId);
  const salahMust = useSalahMust(space.id, userId);
  const quranLanguage = useQuranLanguage(space.id, userId ?? undefined);
  const cards = useMyShareCards(space.id, userId);
  const topicsOff = useTopicsOff(userId);
  const setTopic = useSetTopic(userId);
  const runsSpace = space.role === 'owner' || space.role === 'admin';

  const [firstName, setFirstName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dataDone, setDataDone] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [push, setPush] = useState<PushState | null>(null);

  useEffect(() => {
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, []);

  const [testNote, setTestNote] = useState<string | null>(null);
  async function sendTest() {
    setBusy('push-test');
    setTestNote(null);
    setTestNote(testMessage(await sendTestPush(space.id)));
    setBusy(null);
  }

  async function togglePush(on: boolean) {
    setBusy('push');
    setError(null);
    try {
      setPush(on ? await turnOnPush() : await turnOffPush());
    } catch {
      setError("We couldn't change notifications on this device. Please try again.");
    } finally {
      setBusy(null);
    }
  }
  const [zone, setZone] = useState<string>('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [method, setMethod] = useState(3);
  const prayerLocation = usePrayerLocation(userId);

  useEffect(() => {
    if (profile.data) {
      setCity(profile.data.prayer_city ?? '');
      setCountry(profile.data.prayer_country ?? '');
      setMethod(profile.data.prayer_method ?? 3);
      setFirstName(profile.data.first_name ?? '');
    }
  }, [profile.data]);

  async function run(name: string, action: () => Promise<void>, done?: string) {
    if (!userId) return;
    setBusy(name);
    setError(null);
    setSaved(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      if (done) setSaved(done);
    } catch {
      setError('Something went wrong on our side. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    setBusy('download');
    setDataDone(null);
    setError(null);
    setSaved(null);
    // D-15 follow-up: say what's happening next to the button, then that it's done.
    setProgress('Preparing your data…');
    try {
      const { blob, missing } = await buildMyDataZip((done, total) =>
        setProgress(total ? `Preparing your data… adding your files: ${done} of ${total}` : 'Preparing your data…'),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wmt-my-data-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDataDone(missing ? `Downloaded. ${missing} file(s) couldn't be added; try again later.` : 'Downloaded. Check your downloads folder.');
    } catch (err) {
      // F-11: 5 downloads an hour per member; the database answers the 6th with PT429.
      const limited = typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'PT429';
      setError(
        limited
          ? 'You’ve downloaded your data several times this hour. Please try again in an hour.'
          : "We couldn't build your download. Check your connection and try again.",
      );
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }


  // A-02: what this Space's Buddy Family sees follows the consent on this Space's membership.
  const sharing = hasFamilyConsent(familyConsent.data, profile.data?.family_visibility_at);
  const zoneNow = profile.data?.time_zone ?? 'Africa/Lagos';
  const zonePending = profile.data?.time_zone_next ?? null;
  const zoneShown = zone || zonePending || zoneNow;
  const nextChange = profile.data?.time_zone_changed_at
    ? new Date(Date.parse(profile.data.time_zone_changed_at) + 30 * 24 * 60 * 60 * 1000)
    : null;
  const shortDate = (d: Date | string) =>
    new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: typeof d === 'string' ? 'UTC' : zoneNow }).format(
      typeof d === 'string' ? new Date(`${d}T12:00:00Z`) : d,
    );

  async function changeZone() {
    if (!userId) return;
    setBusy('zone');
    setError(null);
    setSaved(null);
    try {
      const from = await setMyTimeZone(zoneShown);
      await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      await queryClient.invalidateQueries({ queryKey: ['my-day'] });
      setZone('');
      setSaved(from ? `Your time zone changes on ${shortDate(from)}.` : 'Saved.');
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(
        message.includes('too_soon') && nextChange
          ? `You changed your time zone less than 30 days ago. You can change it again from ${shortDate(nextChange)}.`
          : 'Something went wrong on our side. Please try again.',
      );
    } finally {
      setBusy(null);
    }
  }
  const gender = profile.data?.gender;

  return (
    <>
      <SubHeader title="Settings" subline="Profile, privacy and your data" backTo="/you" />
      <div className={s.body}>
        <section className={s.section} aria-labelledby="profile-h">
          <h2 id="profile-h">Profile</h2>
          {/* Not an empty name and "Not set yet" when her profile couldn't be read. */}
          {notLoaded(profile) ? <LoadError what="your profile" reads={[profile]} /> : (
          <>
          <label className={s.label} htmlFor="first-name">
            First name
          </label>
          <input id="first-name" className={s.input} maxLength={40} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <div className={s.actions}>
            <Button
              disabled={busy !== null || firstName.trim().length < 1}
              onClick={() => void run('profile', () => updateProfile(userId as string, { first_name: firstName.trim() }), 'Saved.')}
            >
              Save
            </Button>
          </div>
          <span className={s.label}>Brother or sister</span>
          <p className={s.readOnly}>{gender === 'brother' ? 'Brother' : gender === 'sister' ? 'Sister' : 'Not set yet'}</p>
          <p className={s.help}>Ask an admin to change it.</p>
          </>
          )}
        </section>

        {(spaces.data?.length ?? 0) > 1 && (
          <section className={s.section} aria-labelledby="spaces-h">
            <h2 id="spaces-h">Your Spaces</h2>
            {spaces.data?.map((sp) => (
              <div key={sp.id} className={s.spaceRow}>
                <span>{sp.name}</span>
                {sp.id === space.id ? (
                  <span className={s.help}>Open now</span>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      rememberSpace(sp.id);
                      window.location.assign('/today');
                    }}
                  >
                    Switch
                  </Button>
                )}
              </div>
            ))}
          </section>
        )}

        <LookPicker />

        <section className={s.section} aria-labelledby="prayer-h">
          <h2 id="prayer-h">Prayer times</h2>
          {/* SALAH-LOC: from the phone's location, rounded; a typed city replaces it. */}
          {prayerLocation.data ? (
            <div className={s.locationNow}>
              <p className={s.help} role="status">Using your location: {locationLabel(prayerLocation.data)}. Typing a city below replaces it.</p>
              <TextButton disabled={busy !== null} onClick={() => void run('prayer-location', async () => {
                await clearPrayerLocation();
                await queryClient.invalidateQueries({ queryKey: prayerLocationKey(userId) });
              }, 'Your location is no longer used. Your city is used instead.')}>
                Stop using my location
              </TextButton>
            </div>
          ) : userId && (
            <UseMyLocation userId={userId} method={method} day={todayIn(profile.data?.time_zone)} onDone={() => setSaved('Prayer times now come from your location.')} />
          )}
          <label className={s.label} htmlFor="prayer-city">
            {prayerLocation.data ? 'Or a city' : 'Or type your city'}
          </label>
          <input id="prayer-city" className={s.input} maxLength={80} placeholder="Lagos" value={city} onChange={(e) => setCity(e.target.value)} />
          <label className={s.label} htmlFor="prayer-country">
            Country
          </label>
          <input id="prayer-country" className={s.input} maxLength={80} placeholder="Nigeria" value={country} onChange={(e) => setCountry(e.target.value)} />
          <label className={s.label} htmlFor="prayer-method">
            Calculation method
          </label>
          <select id="prayer-method" className={s.input} value={method} onChange={(e) => setMethod(Number(e.target.value))}>
            {METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <div className={s.actions}>
            <Button
              variant="secondary"
              disabled={busy !== null || (city.trim().length > 0) !== (country.trim().length > 0)}
              onClick={() => void run('prayer', async () => {
                await savePrayerPlace(userId as string, city, country, method);
                await queryClient.invalidateQueries({ queryKey: prayerLocationKey(userId) });
              }, 'Prayer times saved.')}
            >
              Save prayer times
            </Button>
          </div>
        </section>

        {salahMust.data && Object.keys(salahMust.data).length > 0 && (
          <section className={s.section} aria-labelledby="salah-h">
            <h2 id="salah-h">Salah</h2>
            <p className={s.help}>
              The five prayers are on Today for you to tick. Make a prayer MUST and missing it makes the day a missed day. Changes start
              tomorrow.
            </p>
            {PRAYERS.filter((p) => p.key in (salahMust.data ?? {})).map((p) => (
              <Toggle
                key={p.key}
                title={`${p.label} is MUST`}
                checked={Boolean(salahMust.data?.[p.key])}
                disabled={busy !== null}
                onChange={(on) =>
                  void run('salah', async () => {
                    await setSalahMust(space.id, p.key, on);
                    await queryClient.invalidateQueries({ queryKey: salahMustKey(space.id, userId) });
                  }, on ? `${p.label} is MUST from tomorrow.` : `${p.label} is no longer MUST from tomorrow.`)
                }
              />
            ))}
          </section>
        )}

        {quranLanguage.data && <section className={s.section} aria-labelledby="quran-language-h">
          <h2 id="quran-language-h">Qur’an reader</h2>
          <FieldHelp label={<label htmlFor="quran-language">Translation language</label>}
            help="Choose the translation you want to read in the Mushaf. Arabic only hides the translation." />
          <select id="quran-language" className={s.input} value={quranLanguage.data} disabled={busy !== null}
            onChange={(event) => {
              const language = event.target.value as QuranLanguage;
              void run('quran-language', async () => {
                await writeQuran('set_quran_translation_language', { p_space: space.id, p_language: language });
                queryClient.setQueryData(quranLanguageKey(space.id, userId ?? undefined), language);
              }, 'Translation language saved.');
            }}>
            {quranLanguages.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
          </select>
          {/* Muheez (6 Dec): the Qur'an's sources are credited here, once, not on every page and card. */}
          <p className={s.help}>
            {/* QF Connected Apps guide: this exact sentence, once, somewhere members can find it. */}
            Quran data provided by <a href="https://quran.foundation/">Quran Foundation</a>: the Arabic text, recitations,
            English translation and tafsir. The Yoruba (Abu Rahima Mikail) and Hausa (Abubakar Gumi) translations are from{' '}
            <a href="https://quranenc.com/">QuranEnc.com</a>. All unchanged.
          </p>
        </section>}

        <section className={s.section} aria-labelledby="push-h">
          <h2 id="push-h">Notifications</h2>
          {push === 'on' || push === 'off' ? (
            <Toggle
              title="Notifications on this device"
              subline="Your morning plan, an 8pm nudge, the last call before the lock and deadline reminders."
              checked={push === 'on'}
              disabled={busy !== null}
              onChange={(on) => void togglePush(on)}
            />
          ) : (
            <p className={s.help}>
              {push === 'needs-install'
                ? 'On iPhone, add WMT to your Home Screen first: tap Share, then Add to Home Screen. Then turn notifications on here.'
                : push === 'blocked'
                  ? 'Notifications are blocked for WMT. Allow them in your browser or phone settings, then come back.'
                  : push === 'not-configured'
                    ? "Notifications aren't switched on for this version of WMT yet."
                    : push === 'unsupported'
                      ? "This browser can't show notifications."
                      : 'Checking this device…'}
            </p>
          )}
          {/* NOTIF-1/2/3: each kind on its own, for push and the bell alike. */}
          {NOTIFICATION_TOPICS.filter((t) => !t.adminsOnly || runsSpace).map((t) => (
            <Toggle
              key={t.topic}
              title={t.title}
              subline={t.subline}
              checked={!topicsOff.data?.has(t.topic)}
              disabled={!topicsOff.data || setTopic.isPending}
              onChange={(on) => setTopic.mutate({ topic: t.topic, on }, { onError: () => setError("We couldn't save that. Please try again.") })}
            />
          ))}
          {push === 'on' && testPushAvailable() && (
            <>
              <p className={s.help}>Check it works: we'll send the last-call reminder to every device you've turned on.</p>
              <Button variant="secondary" disabled={busy !== null} onClick={() => void sendTest()}>
                Send a test
              </Button>
              {testNote && <p className={s.help} role="status">{testNote}</p>}
            </>
          )}
        </section>
        {userId && <WhatsappReminders userId={userId} />}

        <section className={s.section} aria-labelledby="zone-h">
          <h2 id="zone-h">Time zone</h2>
          <label className={s.label} htmlFor="time-zone">
            Your time zone
          </label>
          <select id="time-zone" className={s.input} value={zoneShown} onChange={(e) => setZone(e.target.value)}>
            {timeZones().map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          {zonePending && profile.data?.time_zone_from && (
            <p className={s.readOnly}>
              Changes from {zoneNow.replace(/_/g, ' ')} to {zonePending.replace(/_/g, ' ')} on {shortDate(profile.data.time_zone_from)}.
            </p>
          )}
          <p className={s.help}>A change starts the next day, once every 30 days.</p>
          <div className={s.actions}>
            <Button variant="secondary" disabled={busy !== null || !profile.data || zoneShown === (zonePending ?? zoneNow)} onClick={() => void changeZone()}>
              Change time zone
            </Button>
          </div>
        </section>

        <section className={s.section} aria-labelledby="privacy-h">
          <h2 id="privacy-h">Your Buddy Family</h2>
          <p className={s.help}>
            {sharing
              ? 'Your Buddy Family sees your goals, daily actions and day results, as you agreed when you joined.'
              : "Your Buddy Family sees your daily %, but not your goals, daily actions or day results."}{' '}
            {/* FAMILY-MUST */}
            When you’re at 80% or more with a non-negotiable still open, they also see how many are left, never which.{' '}
            To leave your family, ask an admin.
          </p>
        </section>

        {cards.on && (
          <section className={s.section} aria-labelledby="cards-h">
            <h2 id="cards-h">Share cards</h2>
            <Toggle
              title="Don’t offer me worship share cards"
              subline="Hides Share for khatm, Faith goals and ayat. Nothing is ever shared unless you tap Share."
              checked={cards.worship_hidden}
              disabled={busy !== null}
              onChange={(hidden) =>
                void run('cards', async () => {
                  await setWorshipCardsHidden(userId as string, hidden);
                  await queryClient.invalidateQueries({ queryKey: shareCardsKey(space.id, userId) });
                }, hidden ? 'You won’t be offered worship share cards.' : 'You’ll be offered worship share cards again.')
              }
            />
          </section>
        )}

        <section className={s.section} aria-labelledby="data-h">
          <h2 id="data-h">Your data</h2>
          <div className={s.actions}>
            <Button variant="secondary" disabled={busy !== null} onClick={() => void download()}>
              {busy === 'download' ? 'Preparing…' : 'Download my data'}
            </Button>
          </div>
          {(progress || dataDone) && (
            <p className={s.notice} role="status">
              {progress ?? dataDone}
            </p>
          )}
        </section>

        {space.slug === 'wmt' && userId && <MoveMe spaceId={space.id} userId={userId} />}

        <ReportProblem spaceId={space.id} />

        <section className={s.section} aria-labelledby="about-h">
          <h2 id="about-h">About</h2>
          <Link to="/you/manifesto" className={s.aboutLink}>
            Our manifesto
          </Link>
        </section>

        <section className={s.section} aria-labelledby="account-h">
          <h2 id="account-h">Account</h2>
          <SignOutEverywhere />
          <Link to="/you/delete" className={`${s.help} ${s.dangerLink}`}>
            Delete my account
          </Link>
        </section>

        {saved && (
          <p className={s.notice} role="status">
            {saved}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );
}

function testMessage(r: TestPushResult): string {
  if ('sent' in r) {
    if (r.sent === 0) return "None of your devices took it. Turn notifications off and on again here, then try once more.";
    return `Sent to ${r.sent} device${r.sent === 1 ? '' : 's'}. It should arrive in a few seconds.`;
  }
  switch (r.error) {
    case 'no_device': return 'No device has notifications on yet. Turn them on above, then try again.';
    case 'push_off': return "Notifications are switched off for your account, so reminders won't arrive.";
    case 'slow_down': return "You've sent 3 tests this hour. Please try again later.";
    case 'sending_off': return "Notifications aren't being sent on this version of WMT yet.";
    case 'not_signed_in': return 'Please sign in again, then try.';
    default: return "We couldn't send the test. Please try again.";
  }
}
