import { notLoaded } from '../../lib/loaded';
import { Fragment, useEffect, useReducer, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ButtonLink, ScreenSkeleton, SegmentedControl, Sheet, SubHeader, Toggle, skyEnd, Tag } from '../../components/ui';
import { useTick } from '../../lib/motion';
import { LeaveNote } from '../../components/LeaveNote';
import { VoiceRecorder, type Recording, type VoiceState } from '../../components/VoiceRecorder';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { familyTitle } from '../../lib/families';
import { uploadFile } from '../../lib/files';
import { useWakeLock } from '../../lib/wakeLock';
import {
  MOODS,
  flushEntries,
  loadDraft,
  pendingEntries,
  promptFor,
  queueEntry,
  saveDraft,
  useHasMentor,
  useSavedEntry,
  tomorrowGroups,
  useTomorrowActions,
  type ShareTarget,
} from '../../lib/journal';
import { closeForm, EMPTY_FORM } from '../../lib/closeForm';
import { clockIn, score, useMyDay } from '../../lib/today';
import { PastEntries } from './PastEntries';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import s from './Close.module.css';

/**
 * Close your day (D-04; 07 C4; canvas "Today › Close your day"): about a minute at the end of the
 * day. How was today, one thing you're grateful for, your reflection (typed or a voice
 * note) with a rotating muhasabah prompt, tomorrow's first actions, and an optional share with
 * any of your family, buddy and mentor (D-18, Dec-40). Private by default, never seen by admins.
 * Works offline: it saves here and syncs when the connection is back. Your past entries are below
 * (D-18), and on the thanks screen.
 */
export function Component() {
  const userId = useAuth().user?.id ?? null;
  // JOURNAL-OWNER: a screen of its own for each member, so nothing typed by one is still here for the next.
  return <CloseDay key={userId} userId={userId} />;
}

const DAY_OVER = "This day can't be closed any more.";

function CloseDay({ userId }: { userId: string | null }) {
  const space = useSpace();
  const queryClient = useQueryClient();
  const day = useMyDay(space.id, userId);
  const d = day.data;
  const tomorrow = useTomorrowActions(space.id, Boolean(d));

  /** SECOND-CLOSE (#1064): opened again, the form shows what they already wrote, and closing changes only what they changed. */
  const [form, step] = useReducer(closeForm, EMPTY_FORM);
  const { mood, gratitude, reflection, share } = form;
  const saved = useSavedEntry(space.id, userId, d?.day).data;
  const hasMentor = useHasMentor(space.id, userId);
  const [offset, setOffset] = useState(0);
  const [chosen, setMode] = useState<'write' | 'record' | null>(null);
  // An entry that's only a voice note opens on it.
  const mode = chosen ?? (form.voice && !reflection.trim() ? 'record' : 'write');
  const [voiceId, setVoiceId] = useState<string | null>(null);
  // Bug 4: a note recorded but not sent yet is sent by Close my day, never dropped.
  const [voiceState, setVoiceState] = useState<VoiceState>({ recording: false, unsent: null });
  /** The note on its way up, whichever button sent it: Close my day waits for it, and it never goes twice. */
  const uploading = useRef<{ blob: Blob; going: Promise<string> } | null>(null);
  const [sendingVoice, setSendingVoice] = useState(false);
  useWakeLock(sendingVoice);
  /** Once opened, the recorder stays on the page, out of sight: going to Write it and back doesn't lose the note. */
  const [recorder, setRecorder] = useState(false);
  /** Closing in writing with a note that wasn't sent asks first. */
  const [asking, setAsking] = useState(false);
  /** The entry itself is on its way. */
  const [saving, setSaving] = useState(false);
  /** FULL-PHONE: the note of an entry held while the app is open. It still goes when there's a connection, so leaving this page doesn't lose it. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const [closing, setClosing] = useState(false);
  // UI-MOTION: Close my day shows its own progress, then a tick.
  const tick = useTick();
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<{ streak: number | null; offline: boolean } | null>(null);

  // The thank-you takes the form's place. She was at the form's last button, so without this it is off the top of a small phone.
  const thanks = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!closed) return;
    window.scrollTo({ top: 0 });
    thanks.current?.focus({ preventScroll: true });
  }, [closed]);

  // Pick up a draft for this day (a refresh or a lost connection keeps what was typed), or else the entry waiting to be sent.
  const today = d?.day;
  useEffect(() => {
    if (!today || !userId) return;
    step({ do: 'open', draft: loadDraft(userId, today), waiting: pendingEntries(userId).find((e) => e.space_id === space.id && e.day === today) ?? null });
  }, [today, userId, space.id]);
  // After the one above, so the saved entry only fills what isn't theirs already.
  useEffect(() => {
    if (saved) step({ do: 'saved', entry: saved });
  }, [saved, today]);
  useEffect(() => {
    if (today && userId && form.edited) {
      saveDraft(userId, { day: today, mood: form.mood, gratitude: form.gratitude, reflection: form.reflection, share_with: form.share, changed: form.changed, seen: form.seen });
    }
  }, [today, userId, form]);

  if (!d) {
    return (
      <>
        <SubHeader title="Close your day" backTo="/today" />
        {notLoaded(day) ? <div className={s.body}><LoadError what="your day" reads={[day]} /></div> : <div className={s.body}><ScreenSkeleton label="Loading your day" hero={false} rows={5} /></div>}
      </>
    );
  }

  // Who this entry can be shared with: only the people the member has now.
  const buddy = d.family?.members.find((m) => m.buddy && !m.me);
  const targets: Array<{ id: ShareTarget; title: string; subline: string }> = [
    ...(d.family ? [{ id: 'family' as const, title: 'My family', subline: `Everyone in ${familyTitle(d.family.name)} sees it` }] : []),
    ...(buddy ? [{ id: 'buddy' as const, title: `My buddy${buddy.first_name ? ` (${buddy.first_name})` : ''}`, subline: 'Only my buddy sees it' }] : []),
    ...(hasMentor.data ? [{ id: 'mentor' as const, title: 'My mentor', subline: 'Only my mentor sees it' }] : []),
  ];
  const done = d.tasks.filter((t) => t.done).length;
  const sc = score(done, d.tasks.length, d.standard_pct);
  const prompt = (offset === 0 && form.prompt) || promptFor(d.day, offset);
  const now = new Date();
  const lock = clockIn(d.time_zone, new Date(d.lock_at));
  // M-12: an empty form closes nothing. One answer is enough, and a recording counts.
  const answered = Boolean(mood !== null || gratitude.trim() || reflection.trim() || voiceId || form.voice || sendingVoice || (mode === 'record' && (voiceState.recording || voiceState.unsent)));
  // M-12: closing saves the entry; the day itself stays open until its lock.
  const savedLine = done < d.tasks.length && now < new Date(d.lock_at) ? `Saved. You can still tick until ${lock}.` : 'Saved.';
  const dateLine = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d.day}T12:00:00Z`)).replace(',', '');

  /** The same note is sent once, whichever button asks. Another note is a new upload, and the last one asked for counts. */
  function upload(recording: Recording): Promise<string> {
    if (uploading.current?.blob === recording.blob) return uploading.current.going;
    setSendingVoice(true);
    const mine = { blob: recording.blob, going: uploadFile({ spaceId: space.id, kind: 'journal_note', blob: recording.blob, seconds: recording.seconds }).then((file) => file.id) };
    uploading.current = mine;
    const over = (id?: string) => {
      if (uploading.current !== mine) return;
      uploading.current = null;
      setSendingVoice(false);
      if (id) setVoiceId(id);
    };
    void mine.going.then(over, () => over());
    return mine.going;
  }

  async function onVoice(recording: Recording) {
    setError(null);
    try {
      await upload(recording);
    } catch (err) {
      setError("We couldn't upload your voice note. Write it instead, or try again with a connection.");
      throw err;
    }
  }

  const recorderShown = mode === 'record' && !voiceId;

  /** True once the day is closed. */
  async function close(): Promise<boolean> {
    if (!d || !userId) return false;
    setError(null);
    let voice = voiceId;
    if (!voice) {
      if (mode === 'record' && voiceState.recording) {
        setError('Stop your recording first, then close your day.');
        return false;
      }
      // In writing, only a note they sent goes with it.
      const note = mode === 'record' && voiceState.unsent ? upload(voiceState.unsent) : uploading.current?.going;
      if (note) {
        try {
          voice = await note;
        } catch {
          setError("We couldn't upload your voice note, so your day isn't closed yet. Try again, or write it instead.");
          return false;
        }
      }
    }
    if (!here.current) return false; // they left without it, and the day stays open
    setSaving(true);
    const { client_id: id } = queueEntry(userId, {
      space_id: space.id, day: d.day, mood, gratitude: gratitude.trim(), reflection: reflection.trim(), voice_file_id: voice ?? form.voice, prompt, share_with: share,
      changed: voice ? [...new Set([...form.changed, 'voice_file_id' as const])] : form.changed, seen: form.seen,
    });
    step({ do: 'queued', id });
    const result = await flushEntries(userId).catch((why: unknown) => { setSaving(false); throw why; });
    // Today's entry joins the past entries and the gratitude count on the thanks screen.
    await Promise.all(
      [['journal-closed'], ['journal-day'], ['journal-history'], ['gratitude-streak']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
    // Closing earns XP, and that can earn a belt: Today shows both when the member goes back, not up to a minute later.
    if (!result.offline) for (const queryKey of [['my-day', space.id], ['my-belt', space.id]]) void queryClient.invalidateQueries({ queryKey });
    if (result.refused) {
      setSaving(false);
      // The file can't go with it, but the recorder still has the note: it comes back, to send or record again.
      if (result.refusedReason === 'wrong_file') { setVoiceId(null); step({ do: 'dropVoice' }); }
      setError(result.refusedReason === 'wrong_file'
        ? "Your voice note couldn't be attached. Record it again, or write it instead."
        : DAY_OVER);
      return false;
    }
    if (result.unkept) {
      setSaving(false);
      setWaiting(voice);
      // FULL-PHONE: not sent, and not on the phone either, so the words stay in the boxes and nothing says "Saved".
      setError("We couldn't send this, and your phone has no room to keep it. Your words are still here: keep this page open, and try again when you have a connection.");
      return false;
    }
    setClosed({ streak: result.streak, offline: result.offline });
    return true;
  }

  if (closed) {
    return (
      <>
        <SubHeader title="Close your day" subline={dateLine} backTo="/today" />
        <div className={`${s.body} ${s.done}`}>
          <div data-sky-end="" ref={skyEnd}>
            <h2 className={s.doneTitle} ref={thanks} tabIndex={-1}>Jazaakumullahu khayran for showing up today.</h2>
            <p className={s.doneLine} role="status">
              {closed.offline
                ? "Saved on this phone. It'll sync when you're back online."
                : closed.streak
                  ? `${savedLine} ${closed.streak} day${closed.streak === 1 ? '' : 's'} of gratitude.`
                  : savedLine}
            </p>
            <ButtonLink to="/today" block>
              Back to Today
            </ButtonLink>
          </div>
          <PastEntries spaceId={space.id} userId={userId} today={d.day} />
        </div>
      </>
    );
  }

  function closeNow() {
    setClosing(true);
    void close().then((done) => { if (done) tick.flash(); }).catch(() => setError('Something went wrong. Your entry is saved on this phone.')).finally(() => setClosing(false));
  }

  return (
    <>
      <SubHeader title="Close your day" subline={`${dateLine} · Muhasabah`} backTo="/today" />
      {/* Once the day can't be closed any more, asking about its note helps nobody. */}
      <LeaveNote when={(voiceId ? voiceId !== waiting : Boolean(voiceState.inHand)) && error !== DAY_OVER} held={Boolean(voiceId) && voiceId === waiting}
        busy={saving} onLeave={() => { here.current = false; }}>
        Your voice note isn&apos;t saved with your day yet. If you leave now, it will be lost.
      </LeaveNote>
      {asking && (
        <Sheet title="Close without your voice note?" onClose={() => { setAsking(false); setMode('record'); }} closeLabel="Go back to it"
          instead={<Button variant="secondary" block onClick={() => { setAsking(false); closeNow(); }}>Close without it</Button>}>
          <p>You recorded a voice note, but you haven&apos;t sent it. If you close your day in writing, it will be lost.</p>
        </Sheet>
      )}
      <div className={s.body}>
        <section data-sky-end="" ref={skyEnd} className={s.hero} aria-label="Today so far">
          <div className={s.heroLabel}>TODAY</div>
          {/* DAY-ONE: before her first day there's no "0%", and nothing closes. */}
          {d.tasks.length > 0 && (
            <div className={s.heroPct}>
              {sc.pct}
              <span className={s.heroUnit}>%</span>
            </div>
          )}
          <div className={s.heroLine}>
            {d.tasks.length > 0 ? `${done} of ${d.tasks.length} done · ticking closes at ${lock}` : 'Nothing to tick today.'}
          </div>
        </section>

        <div className={s.lookCard}>
          <h2 className={s.h2} id="mood-h">
            How was today?
          </h2>
          <div className={s.moods} role="radiogroup" aria-labelledby="mood-h">
            {MOODS.map((m) => (
              <button key={m.value} type="button" role="radio" aria-checked={mood === m.value} className={`${s.mood} ${mood === m.value ? s.moodOn : ''}`} onClick={() => step({ do: 'edit', to: { mood: m.value } })}>
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className={s.lookCard}>
          <label className={s.h2} htmlFor="gratitude" style={{ display: 'block' }}>
            One thing you are grateful for
          </label>
          <LongText grow id="gratitude" className={s.input} placeholder="e.g. Praying Fajr with my father." value={gratitude} onChange={(e) => step({ do: 'edit', to: { gratitude: e.target.value } })} />
        </div>

        <div className={`${s.lookCard} ${s.reflectionCard}`}>
          <h2 className={s.h2}>Your reflection</h2>
          <div className={s.promptRow}>
            <p className={s.prompt}>{prompt}</p>
            <button type="button" className={s.textBtn} onClick={() => setOffset((o) => o + 1)}>
              Another prompt
            </button>
          </div>
          <div className={s.modes}>
            <SegmentedControl label="How to reflect" value={mode} onChange={(to) => { setMode(to); if (to === 'record') setRecorder(true); }}
              options={[{ id: 'record', name: 'Record it' }, { id: 'write', name: 'Write it' }]} />
          </div>
          {mode === 'write' ? (
            <LongText aria-label="Your reflection" placeholder="Write a few lines…" className={s.textarea} value={reflection} onChange={(e) => { setMode('write'); step({ do: 'edit', to: { reflection: e.target.value } }); }} />
          ) : voiceId || (form.voice && !voiceState.inHand) ? (
            <p className={s.muted} role="status">
              Voice reflection saved. It goes with your entry.
            </p>
          ) : null}
          {(recorder || mode === 'record') && (
            <div hidden={!recorderShown}>
              <VoiceRecorder targetSeconds={60} minSeconds={1} maxSeconds={300} onSend={onVoice} sendError={error} onState={setVoiceState}
                away={!recorderShown} sending={sendingVoice} />
            </div>
          )}
        </div>

        <div className={s.lookCard}>
          <h2 className={s.h2}>Tomorrow starts with</h2>
          <div className={s.tomorrow}>
            {tomorrowGroups(tomorrow.data ?? []).map((g) => (
              <div key={g.when} className={s.tRow}>
                <span className={s.tWhen}>{g.when}</span>
                <span>
                  {g.actions.map((a, i) => (
                    <Fragment key={a.title}>
                      {i > 0 && ' · '}
                      {a.title}
                      {a.must && <Tag kind="must" className={s.must} />}
                    </Fragment>
                  ))}
                </span>
              </div>
            ))}
            {tomorrow.data && tomorrow.data.length === 0 && <p className={s.muted}>Nothing set for tomorrow yet.</p>}
          </div>
        </div>

        {/* D-18 (Dec-40): share this entry with any of family, buddy, mentor. Private by default. */}
        {targets.length > 0 && (
          <div className={s.shareGroup} role="group" aria-labelledby="share-h">
            <h2 className={s.h2} id="share-h">
              Share this entry with
            </h2>
            {targets.map((t) => (
              <Toggle
                key={t.id}
                title={t.title}
                subline={t.subline}
                checked={share.includes(t.id)}
                onChange={(on) => step({ do: 'edit', to: { share: [...share.filter((x) => x !== t.id), ...(on ? [t.id] : [])] } })}
              />
            ))}
          </div>
        )}

        {/* Bug 4: errors show in both modes (a refused voice note was silent before). */}
        {error && !(recorderShown && voiceState.unsent) && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {error === DAY_OVER && <ButtonLink to="/today" variant="secondary" block className={s.dayOver}>Back to Today</ButtonLink>}
        {/* UI audit finding 30: past entries sit behind a row, and Close my day stays in reach.
            TH-01: the button comes before Past entries, as in the designs. */}
        <div className={s.actions}>
          {!answered && <p className={s.hint} id="close-hint">Answer at least one question to close your day.</p>}
          <Button className={s.closeButton} block disabled={closing || !answered || overLong(gratitude, reflection) > 0} aria-describedby={answered ? undefined : 'close-hint'} progress={tick.done ? 'done' : closing ? 'busy' : undefined}
            onClick={() => (mode === 'write' && (voiceState.recording || voiceState.unsent) && !voiceId && !sendingVoice ? setAsking(true) : closeNow())}>
            {closing ? 'Closing…' : 'Close my day'}
          </Button>
        </div>
        <PastEntriesRow spaceId={space.id} userId={userId} today={d.day} />
      </div>
    </>
  );
}

function PastEntriesRow({ spaceId, userId, today }: { spaceId: string; userId: string | null; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className={s.pastRow} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Past entries</summary>
      {open && <PastEntries spaceId={spaceId} userId={userId} today={today} />}
    </details>
  );
}

