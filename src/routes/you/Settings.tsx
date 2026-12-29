import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, FieldHelp, SubHeader, TextButton, Toggle } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { quranLanguages, quranLanguageKey, useQuranLanguage, type QuranLanguage } from '../../lib/quranAyah';
import { writeQuran } from '../../lib/quran';
import { useMyBuddy } from '../../lib/myBuddy';
import { useSpace } from '../../app/space';
import { hasFamilyConsent, useFamilyConsent } from '../../lib/onboarding';
import { useAuth } from '../../lib/auth';
import { NOTIFICATION_TOPICS, useSetTopic, useTopicsOff } from '../../lib/notificationTopics';
import { SALAH_TOPIC, useSalahAlertsFlag } from '../../lib/salahAlerts';
import { pushState, sendTestPush, testPushAvailable, turnOffPush, turnOnPush, type PushState, type TestPushResult } from '../../lib/push';
import { useMySpaces } from '../../lib/spaces';
import { METHODS, PRAYERS, placeNotFound, salahMustKey, setSalahMust, usePrayerTimes, useSalahMust } from '../../lib/prayer';
import { everyPrayerLine, usePrayersApartFrom } from '../../lib/prayersApartDay';
import { downloadFailure, downloadMyData } from '../../lib/downloadMyData';
import { isNameTaken, NAME_TAKEN, profileKey, savePrayerMethod, savePrayerPlace, setMyTimeZone, timeZones, updateProfile, useProfile, zoneCity } from '../../lib/you';
import { setWorshipCardsHidden, shareCardsKey, useMyShareCards } from '../../lib/shareCards';
import { clearPrayerLocation, locationLabel, prayerLocationKey, prayerPlaceOf, todayIn, usePrayerLocation } from '../../lib/prayerLocation';
import { wentWrong } from '../../lib/wentWrong';
import { UseMyLocation } from '../../components/UseMyLocation';
import { CoachButton } from './CoachButton';
import { CoachStop } from './CoachStop';
import { MoveMe } from './MoveMe';
import { LookPicker } from './LookPicker';
import { ReportProblem } from './ReportProblem';
import { SignOutEverywhere } from './SignOutEverywhere';
import { WhatsappReminders } from './WhatsappReminders';
import { YourGroups } from './YourGroups';
import s from './You.module.css';

/** What a setting has to say, shown beside it: saved, or why not and a way to try again. */
type Note = { text: string; bad?: boolean; retry?: () => void };

/**
 * Settings and covenant (/you/settings; 07 C18): four cards (UX audit M-19), each setting saved as it changes, with a
 * button only where a change has a rule (the time zone). Profile, Space switcher, what the Buddy Family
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
  // PRAYERS-APART: once a start date is set, every prayer is a must and the switch has nothing left to do.
  const apartFrom = usePrayersApartFrom(space.id);
  const quranLanguage = useQuranLanguage(space.id, userId ?? undefined);
  const cards = useMyShareCards(space.id, userId);
  const topicsOff = useTopicsOff(userId);
  const setTopic = useSetTopic(userId);
  const runsSpace = space.role === 'owner' || space.role === 'admin';

  const [firstName, setFirstName] = useState('');
  // One for each setting, so saving the calculation method doesn't wipe "Not saved" off her name.
  const [notes, setNotes] = useState<Record<string, Note | undefined>>({});
  const setNote = (at: string, note?: Note) => setNotes((all) => ({ ...all, [at]: note }));
  const [busy, setBusy] = useState<string | null>(null);
  const [dataDone, setDataDone] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [push, setPush] = useState<PushState | null>(null);

  useEffect(() => {
    // SALAH-ALERTS preview: drawn as for someone whose notifications are on.
    // Previews: ?salah, or ?push=on for this phone's notifications on without salah alerts (the fair "now" picture).
    const devParams = window.location.pathname.startsWith('/dev/') ? new URLSearchParams(window.location.search) : null;
    if (devParams && (devParams.has('salah') || devParams.get('push') === 'on')) { setPush('on'); return; }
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
    setNote('push');
    try {
      setPush(on ? await turnOnPush() : await turnOffPush());
    } catch {
      setNote('push', { text: "We couldn't change notifications on this device. Please try again.", bad: true });
    } finally {
      setBusy(null);
    }
  }
  const [zone, setZone] = useState<string>('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [method, setMethod] = useState(3);
  /** For a save tried again later: the method she has now, not the one she had then. */
  const methodNow = useRef(3);
  const prayerLocation = usePrayerLocation(userId);
  // SALAH-ALERTS: one switch for all five (their own notification_settings row, topic 'salah'), once the flag is on.
  // "Turn off Salah alerts" on an alert opens /you/settings?salah=off: off at once, and said here.
  const salahPreview = window.location.pathname.startsWith('/dev/') && new URLSearchParams(window.location.search).has('salah');
  const salahFlag = useSalahAlertsFlag(salahPreview ? null : space.id);
  const salahShown = salahPreview || salahFlag.data === true;
  // PLACE-NOT-FOUND (Reviewer, #830 29 Dec 16:12): the same lookup as Today's, asked only while the switch shows.
  // A place from "Use my location" has no city to correct, so it keeps the usual line (Reviewer, 17:03).
  const salahPlace = salahShown && !salahPreview ? prayerPlaceOf(profile.data, prayerLocation.data) : null;
  const salahTimes = usePrayerTimes(salahPlace, todayIn(profile.data?.time_zone));
  const salahLost = (Boolean(salahPlace?.city) && placeNotFound(salahTimes.error)) || (salahPreview && new URLSearchParams(window.location.search).get('salah') === 'lost');
  const salahOffAsked = useRef(new URLSearchParams(window.location.search).get('salah') === 'off');
  const [salahPreviewOff, setSalahPreviewOff] = useState(false);
  // Opened from the alert, the switch and what happened are brought into view: they sit far down the page.
  const showSalahSwitch = () => window.setTimeout(() => document.getElementById('salah-alerts')?.scrollIntoView({ block: 'center' }), 300);
  useEffect(() => {
    // The preview draws the moment after the alert's "Turn off Salah alerts" (?salah=off), saving nothing.
    if (salahOffAsked.current && salahPreview) {
      setSalahPreviewOff(true);
      setNote('salah-alerts', { text: 'Salah alerts are off. You can turn them on again here.' });
      showSalahSwitch();
      return;
    }
    if (!salahOffAsked.current || !userId || salahPreview) return;
    salahOffAsked.current = false;
    const url = new URL(window.location.href);
    url.searchParams.delete('salah');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setTopic.mutate({ topic: SALAH_TOPIC, on: false }, {
      onSuccess: () => { setNote('salah-alerts', { text: 'Salah alerts are off. You can turn them on again here.' }); showSalahSwitch(); },
      onError: () => setNote('salah-alerts', { text: "We couldn't turn Salah alerts off. Please try again.", bad: true }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Each field follows its own saved value, so a refresh after one is saved never wipes what she's typing in another.
  const mine = profile.data;
  const loaded = Boolean(mine);
  const savedName = mine?.first_name ?? '';
  const savedCity = mine?.prayer_city ?? '';
  const savedCountry = mine?.prayer_country ?? '';
  const savedMethod = mine?.prayer_method ?? 3;
  useEffect(() => { if (loaded) setFirstName(savedName); }, [loaded, savedName]);
  useEffect(() => { if (loaded) setCity(savedCity); }, [loaded, savedCity]);
  useEffect(() => { if (loaded) setCountry(savedCountry); }, [loaded, savedCountry]);
  useEffect(() => { if (loaded) { setMethod(savedMethod); methodNow.current = savedMethod; } }, [loaded, savedMethod]);

  async function run(name: string, action: () => Promise<void>, done?: string) {
    if (!userId) return;
    setBusy(name);
    setNote(name);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      if (done) setNote(name, { text: done });
    } catch (err) {
      setNote(name, { text: wentWrong(err), bad: true });
    } finally {
      setBusy(null);
    }
  }

  /** Saves a field she has just left. Nothing is switched off meanwhile: that would swallow the tap that left it. */
  async function autosave(at: string, action: () => Promise<void>, refused?: (error: unknown) => Note | undefined) {
    if (!userId) return;
    setNote(at);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      setNote(at, { text: 'Saved' });
    } catch (error) {
      setNote(at, refused?.(error) ?? { text: 'Not saved. Check your connection and try again.', bad: true, retry: () => void autosave(at, action, refused) });
    }
  }
  function leaveName() {
    const name = firstName.trim();
    // Back to the saved name: nothing to save, and a "taken" from before no longer applies.
    if (!loaded || name === savedName) { if (loaded && notes.name?.bad) setNote('name'); return; }
    if (!name) { setFirstName(savedName); setNote('name'); return; }
    // UNIQUE-NAMES: a taken name keeps what she typed, says so under the box, and she can change it and leave again.
    void autosave('name', () => updateProfile(userId as string, { first_name: name }), (error) => (isNameTaken(error) ? { text: NAME_TAKEN, bad: true } : undefined));
  }
  /** City and country are one answer: saved once she leaves the pair, not between the two. */
  function leavePlace(e: FocusEvent<HTMLElement>) {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    const [c, k] = [city.trim(), country.trim()];
    if (!loaded || (c === savedCity && k === savedCountry)) return;
    if (Boolean(c) !== Boolean(k)) {
      setNote('place', { text: c ? 'Add the country too.' : 'Add the city too.', bad: true });
      return;
    }
    void autosave('place', async () => {
      await savePrayerPlace(userId as string, c, k, methodNow.current);
      await queryClient.invalidateQueries({ queryKey: prayerLocationKey(userId) });
    });
  }
  function pickMethod(next: number) {
    setMethod(next);
    methodNow.current = next;
    void autosave('method', async () => {
      await savePrayerMethod(userId as string, next);
      await queryClient.invalidateQueries({ queryKey: prayerLocationKey(userId) });
    });
  }

  const say = (at: string) => { const note = notes[at]; return note && (
    <p className={note.bad ? s.error : s.notice} role={note.bad ? 'alert' : 'status'}>{note.text}</p>
  ); };
  /** Beside a field's label, so nothing moves when it appears. */
  const tick = (at: string) => { const note = notes[at]; return note && !note.bad && (
    <span className={s.saved} role="status">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      {note.text}
    </span>
  ); };
  /** Under the box: beside the label it doesn't fit on a phone. */
  const unsaved = (at: string) => { const note = notes[at]; return note?.bad && (
    <p id={'unsaved-' + at} className={s.error} role="alert">
      {note.text}
      {note.retry && <button type="button" className={s.retry} onClick={note.retry}>Try again</button>}
    </p>
  ); };

  async function download() {
    setBusy('download');
    setDataDone(null);
    setNote('download');
    // D-15 follow-up: say what's happening next to the button, then that it's done.
    setProgress('Preparing your data…');
    try {
      setDataDone(await downloadMyData(setProgress));
    } catch (err) {
      setNote('download', { bad: true, text: downloadFailure(err) });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }


  // A-02: what this Space's Buddy Family sees follows the consent on this Space's membership.
  const sharing = hasFamilyConsent(familyConsent.data, profile.data?.family_visibility_at);
  // SOLO: a solo member's day is seen by their buddy only; everyone else's by their family and their buddy.
  const solo = Boolean(useMyBuddy(space.id, userId).data?.solo);
  const who = solo ? 'Your buddy sees' : 'Your family and your buddy see';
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
    setNote('zone');
    try {
      const from = await setMyTimeZone(zoneShown);
      await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      await queryClient.invalidateQueries({ queryKey: ['my-day'] });
      setZone('');
      setNote('zone', { text: from ? `Your time zone changes on ${shortDate(from)}.` : 'Saved.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setNote('zone', { bad: true,
        text: message.includes('too_soon') && nextChange
          ? `You changed your time zone less than 30 days ago. You can change it again from ${shortDate(nextChange)}.`
          : wentWrong(err),
      });
    } finally {
      setBusy(null);
    }
  }
  const gender = profile.data?.gender;

  return (
    <>
      <SubHeader title="Settings" subline="Profile, privacy and your data" backTo="/you" />
      <div className={s.body}>
        <section className={s.card} aria-labelledby="card-you">
          <h2 id="card-you" className={s.cardTitle}>You</h2>
          <section className={s.section} aria-label="Profile">
            {/* Not an empty name and "Not set yet" when the profile couldn't be read. */}
            {notLoaded(profile) ? <LoadError what="your profile" reads={[profile]} /> : (
            <>
            <form onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
              <div className={s.labelRow}>
                <label className={s.label} htmlFor="first-name">
                  First name
                </label>
                {tick('name')}
              </div>
              <input id="first-name" className={s.input} maxLength={40} autoComplete="given-name" enterKeyHint="done" value={firstName} onChange={(e) => setFirstName(e.target.value)} onBlur={leaveName}
                aria-invalid={notes.name?.bad ? true : undefined} aria-describedby={notes.name?.bad ? 'unsaved-name' : undefined} />
              {unsaved('name')}
            </form>
            <span className={s.label}>Brother or sister</span>
            <p className={s.readOnly}>{gender === 'brother' ? 'Brother' : gender === 'sister' ? 'Sister' : 'Not set yet'}</p>
            <p className={s.help}>Ask an admin to change it.</p>
            </>
            )}
          </section>
          <LookPicker />
          {userId && <CoachButton userId={userId} />}
          <section className={s.section} aria-labelledby="zone-h">
            <h3 id="zone-h">Time zone</h3>
            <label className={s.label} htmlFor="time-zone">
              Your time zone
            </label>
            <select id="time-zone" className={s.input} value={zoneShown} onChange={(e) => setZone(e.target.value)}>
              {timeZones().map((z) => (
                <option key={z} value={z}>
                  {zoneCity(z)}
                </option>
              ))}
            </select>
            {zonePending && profile.data?.time_zone_from && (
              <p className={s.readOnly}>
                Changes from {zoneCity(zoneNow)} to {zoneCity(zonePending)} on {shortDate(profile.data.time_zone_from)}.
              </p>
            )}
            <p className={s.help}>A change starts the next day, once every 30 days.</p>
            <div className={s.actions}>
              <Button variant="secondary" disabled={busy !== null || !profile.data || zoneShown === (zonePending ?? zoneNow)} onClick={() => void changeZone()}>
                Change time zone
              </Button>
            </div>
            {say('zone')}
          </section>
          {userId && spaces.data && <YourGroups userId={userId} groups={spaces.data} />}
        </section>

        <section className={s.card} aria-labelledby="card-prayer">
          <h2 id="card-prayer" className={s.cardTitle}>Prayer and Qur’an</h2>
          <section className={s.section} aria-labelledby="prayer-h">
            <h3 id="prayer-h">Prayer times</h3>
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
              <UseMyLocation userId={userId} method={method} day={todayIn(profile.data?.time_zone)} onDone={() => setNote('place')} />
            )}
            {say('prayer-location')}
            <form onBlur={leavePlace} onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
              <div className={s.labelRow}>
                <label className={s.label} htmlFor="prayer-city">
                  {prayerLocation.data ? 'Or a city' : 'Or type your city'}
                </label>
                {tick('place')}
              </div>
              <input id="prayer-city" className={s.input} maxLength={80} placeholder="Lagos" value={city} onChange={(e) => setCity(e.target.value)} />
              <label className={s.label} htmlFor="prayer-country">
                Country
              </label>
              <input id="prayer-country" className={s.input} maxLength={80} placeholder="Nigeria" enterKeyHint="done" value={country} onChange={(e) => setCountry(e.target.value)} />
              {unsaved('place')}
            </form>
            <div className={s.labelRow}>
              <label className={s.label} htmlFor="prayer-method">
                Calculation method
              </label>
              {tick('method')}
            </div>
            <select id="prayer-method" className={s.input} value={method} onChange={(e) => pickMethod(Number(e.target.value))}>
              {METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            {unsaved('method')}
          </section>
          {apartFrom.data && salahMust.data && Object.keys(salahMust.data).length > 0 && (
            <section className={s.section} aria-labelledby="salah-h">
              <h3 id="salah-h">Your five prayers</h3>
              <p className={s.help}>{everyPrayerLine(apartFrom.data, new Date().toISOString().slice(0, 10))}</p>
            </section>
          )}
          {!apartFrom.data && salahMust.data && Object.keys(salahMust.data).length > 0 && (
            <section className={s.section} aria-labelledby="salah-h">
              <h3 id="salah-h">Prayers you must not miss</h3>
              <p className={s.help}>
                Switch on the prayers you must not miss. If you miss one, the day counts as missed. Changes start tomorrow.
              </p>
              {PRAYERS.filter((p) => p.key in (salahMust.data ?? {})).map((p) => (
                <Toggle
                  key={p.key}
                  title={p.label}
                  checked={Boolean(salahMust.data?.[p.key])}
                  disabled={busy !== null}
                  onChange={(on) =>
                    void run('salah', async () => {
                      await setSalahMust(space.id, p.key, on);
                      await queryClient.invalidateQueries({ queryKey: salahMustKey(space.id, userId) });
                    }, on ? `${p.label} is a must from tomorrow.` : `${p.label} is no longer a must from tomorrow.`)
                  }
                />
              ))}
              {say('salah')}
            </section>
          )}
          {quranLanguage.data && <section className={s.section} aria-labelledby="quran-language-h">
            <h3 id="quran-language-h">Qur’an reader</h3>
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
            {say('quran-language')}
            {/* Muheez (6 Dec): the Qur'an's sources are credited here, once, not on every page and card. */}
            <p className={s.help}>
              {/* QF Connected Apps guide: this exact sentence, once, somewhere members can find it. */}
              Quran data provided by <a href="https://quran.foundation/">Quran Foundation</a>: the Arabic text, recitations,
              English translation and tafsir. The Yoruba (Abu Rahima Mikail) and Hausa (Abubakar Gumi) translations are from{' '}
              <a href="https://quranenc.com/">QuranEnc.com</a>. All unchanged.
            </p>
          </section>}
        </section>

        <section className={s.card} aria-labelledby="card-reminders">
          <h2 id="card-reminders" className={s.cardTitle}>Reminders and sharing</h2>
          <section className={s.section} aria-labelledby="push-h">
            <h3 id="push-h">Notifications</h3>
            {push === 'on' || push === 'off' ? (
              <Toggle
                title="Notifications on this device"
                subline="Your morning plan, an 8pm nudge, the last call before the day closes and deadline reminders."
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
                      ? 'Reminders are coming soon.'
                      : push === 'unsupported'
                        ? "This browser can't show notifications."
                        : 'Checking this device…'}
              </p>
            )}
            {/* SALAH-ALERTS (Reviewer, #830 25 Dec 19:26): one switch for all five, as Muheez saw it. */}
            {push !== 'not-configured' && salahShown && (() => {
              const where = prayerLocation.data ? locationLabel(prayerLocation.data) : profile.data?.prayer_city;
              return (
                <div id="salah-alerts">
                <Toggle
                  title="Salah alerts"
                  subline={where && salahLost
                    ? `We can't find prayer times for ${where}, so no alerts can come. Check your city above, or use your location.`
                    : where
                    ? `An alert at each prayer time, for ${where}. Your phone's own sound. They come on time, even in quiet hours.`
                    : 'Add your city or location above, so the times are right.'}
                  checked={!salahPreviewOff && !topicsOff.data?.has(SALAH_TOPIC) && Boolean(where)}
                  disabled={!where || (!salahPreview && (!topicsOff.data || setTopic.isPending))}
                  onChange={(on) => setTopic.mutate({ topic: SALAH_TOPIC, on }, { onSuccess: () => setNote('salah-alerts'), onError: () => setNote('salah-alerts', { text: "We couldn't save that. Please try again.", bad: true }) })}
                />
                {say('salah-alerts')}
                </div>
              );
            })()}
            {/* NOTIF-1/2/3: each kind on its own, for push and the bell alike. */}
            {/* N-10 (UX audit): none while this version sends nothing, as a switch that looks on says it does. */}
            {push !== 'not-configured' && NOTIFICATION_TOPICS.filter((t) => !t.adminsOnly || runsSpace).map((t) => (
              <Toggle
                key={t.topic}
                title={t.title}
                subline={t.subline}
                checked={!topicsOff.data?.has(t.topic)}
                disabled={!topicsOff.data || setTopic.isPending}
                onChange={(on) => setTopic.mutate({ topic: t.topic, on }, { onError: () => setNote('push', { text: "We couldn't save that. Please try again.", bad: true }) })}
              />
            ))}
            {say('push')}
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
          <section className={s.section} aria-labelledby="privacy-h">
            <h3 id="privacy-h">{solo ? 'Your buddy' : 'Your family'}</h3>
            <p className={s.help}>
              {sharing
                ? `${who} your daily %, and if you’re paused or go quiet, as you agreed when you joined. They don’t see your goals or actions.`
                : `${who} your daily %, and if you’re paused or go quiet. They don’t see your goals or actions.`}{' '}
              {/* FAMILY-MUST: they see the number left beside the %, never which one. */}
              When you’re at 80% or more with a MUST action still open, they also see how many are left, never which.{' '}
              {solo ? 'To join a family, ask an admin.' : 'To leave your family, ask an admin.'}
            </p>
          </section>
          {cards.on && (
            <section className={s.section} aria-labelledby="cards-h">
              <h3 id="cards-h">Share cards</h3>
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
              {say('cards')}
            </section>
          )}
        </section>

        <section className={s.card} aria-labelledby="card-account">
          <h2 id="card-account" className={s.cardTitle}>Account and data</h2>
          <section className={s.section} aria-labelledby="data-h">
            <h3 id="data-h">Your data</h3>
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
            {say('download')}
          </section>
          {userId && <CoachStop userId={userId} />}
          {space.slug === 'wmt' && userId && <MoveMe spaceId={space.id} userId={userId} />}

          <ReportProblem spaceId={space.id} />

          <section className={s.section} aria-labelledby="about-h">
            <h3 id="about-h">About</h3>
            <Link to="/you/manifesto" className={s.aboutLink}>
              Our manifesto
            </Link>
          </section>

          <section className={s.section} aria-labelledby="account-h">
            <h3 id="account-h">Account</h3>
            <SignOutEverywhere />
            <Link to="/you/delete" className={`${s.help} ${s.dangerLink}`}>
              Delete my account
            </Link>
          </section>
        </section>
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
