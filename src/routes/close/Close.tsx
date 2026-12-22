import { notLoaded } from '../../lib/loaded';
import { Fragment, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ButtonLink, FieldHelp, ScreenSkeleton, SubHeader, Toggle, skyEnd } from '../../components/ui';
import { useTick } from '../../lib/motion';
import { VoiceRecorder, type Recording } from '../../components/VoiceRecorder';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { familyTitle } from '../../lib/families';
import { uploadFile } from '../../lib/files';
import {
  MOODS,
  draftShare,
  flushEntries,
  loadDraft,
  promptFor,
  queueEntry,
  saveDraft,
  useHasMentor,
  tomorrowGroups,
  useTomorrowActions,
  type Mood,
  type ShareTarget,
} from '../../lib/journal';
import { clockIn, score, useMyDay } from '../../lib/today';
import { PastEntries } from './PastEntries';
import s from './Close.module.css';

/**
 * Close your day (D-04; 07 C4; canvas "Today › Close your day"): about a minute at the end of the
 * day. How was today, one thing you're grateful for, your reflection (typed or a 60-second voice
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

function CloseDay({ userId }: { userId: string | null }) {
  const space = useSpace();
  const queryClient = useQueryClient();
  const day = useMyDay(space.id, userId);
  const d = day.data;
  const tomorrow = useTomorrowActions(space.id, Boolean(d));

  const [mood, setMood] = useState<Mood | null>(null);
  const [gratitude, setGratitude] = useState('');
  const [reflection, setReflection] = useState('');
  const [share, setShare] = useState<ShareTarget[]>([]);
  const hasMentor = useHasMentor(space.id, userId);
  const [offset, setOffset] = useState(0);
  const [mode, setMode] = useState<'write' | 'record'>('write');
  const [voiceId, setVoiceId] = useState<string | null>(null);
  // Bug 4: a note recorded but not sent yet is sent by Close my day, never dropped.
  const [voiceState, setVoiceState] = useState<{ recording: boolean; unsent: Recording | null }>({ recording: false, unsent: null });
  const [closing, setClosing] = useState(false);
  // UI-MOTION: Close my day shows its own progress, then a tick.
  const tick = useTick();
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<{ streak: number | null; offline: boolean } | null>(null);

  // Pick up a draft for this day (a refresh or a lost connection keeps what was typed).
  useEffect(() => {
    if (!d || !userId) return;
    const draft = loadDraft(userId, d.day);
    if (draft) {
      setMood((draft.mood as Mood | null) ?? null);
      setGratitude(draft.gratitude ?? '');
      setReflection(draft.reflection ?? '');
      setShare(draftShare(draft));
    }
  }, [d, userId]);
  useEffect(() => {
    if (d && userId) saveDraft(userId, { day: d.day, mood, gratitude, reflection, share_with: share });
  }, [d, userId, mood, gratitude, reflection, share]);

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
  const prompt = promptFor(d.day, offset);
  const now = new Date();
  const lock = clockIn(d.time_zone, new Date(d.lock_at));
  // M-12: an empty form closes nothing. One answer is enough, and a recording counts.
  const answered = Boolean(mood !== null || gratitude.trim() || reflection.trim() || voiceId || (mode === 'record' && (voiceState.recording || voiceState.unsent)));
  // M-12: closing saves the entry; the day itself stays open until its lock.
  const saved = done < d.tasks.length && now < new Date(d.lock_at) ? `Saved. You can still tick until ${lock}.` : 'Saved.';
  // P-06: one date form across these screens, "Mon 21 Dec".
  const dateLine = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d.day}T12:00:00Z`));

  async function onVoice(recording: Recording) {
    setError(null);
    try {
      const file = await uploadFile({ spaceId: space.id, kind: 'journal_note', blob: recording.blob, seconds: recording.seconds });
      setVoiceId(file.id);
    } catch (err) {
      setError("We couldn't upload your voice note. Write it instead, or try again with a connection.");
      throw err;
    }
  }

  async function close() {
    if (!d || !userId) return;
    setError(null);
    let voice = voiceId;
    if (mode === 'record' && !voice) {
      if (voiceState.recording) {
        setError('Stop your recording first, then close your day.');
        return;
      }
      if (voiceState.unsent) {
        try {
          const file = await uploadFile({ spaceId: space.id, kind: 'journal_note', blob: voiceState.unsent.blob, seconds: voiceState.unsent.seconds });
          voice = file.id;
          setVoiceId(file.id);
        } catch {
          setError("We couldn't upload your voice note, so your day isn't closed yet. Try again, or write it instead.");
          return;
        }
      }
    }
    queueEntry(userId, { space_id: space.id, day: d.day, mood, gratitude: gratitude.trim(), reflection: reflection.trim(), voice_file_id: voice, prompt, share_with: share });
    const result = await flushEntries(userId);
    // Today's entry joins the past entries and the gratitude count on the thanks screen.
    await Promise.all(
      [['journal-closed'], ['journal-history'], ['gratitude-streak']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
    // Closing earns XP, and that can earn a belt: Today shows both when the member goes back, not up to a minute later.
    if (!result.offline) for (const queryKey of [['my-day', space.id], ['my-belt', space.id]]) void queryClient.invalidateQueries({ queryKey });
    if (result.refused) {
      setError(result.refusedReason === 'wrong_file'
        ? "Your voice note couldn't be attached. Record it again, or write it instead."
        : "This day can't be closed any more.");
      return;
    }
    setClosed({ streak: result.streak, offline: result.offline });
  }

  if (closed) {
    return (
      <>
        <SubHeader title="Close your day" subline={dateLine} backTo="/today" />
        <div className={`${s.body} ${s.done}`}>
          <div data-sky-end="" ref={skyEnd}>
            <h2 className={s.doneTitle}>Jazaakumullahu khayran for showing up today.</h2>
            <p className={s.doneLine} role="status">
              {closed.offline
                ? "Saved on this phone. It'll sync when you're back online."
                : closed.streak
                  ? `${saved} ${closed.streak} day${closed.streak === 1 ? '' : 's'} of gratitude.`
                  : saved}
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

  return (
    <>
      <SubHeader title="Close your day" subline={`${dateLine} · Muhasabah`} backTo="/today" />
      <div className={s.body}>
        <section data-sky-end="" ref={skyEnd} className={s.hero} aria-label="Today so far">
          {/* N-21, N-29: the clock time in capitals said nothing the page didn't. */}
          <div className={s.heroLabel}>TODAY</div>
          <div className={s.heroPct}>
            {sc.pct}
            <span className={s.heroUnit}>%</span>
          </div>
          <div className={s.heroLine}>
            {done} of {d.tasks.length} done · locks {lock}
          </div>
        </section>

        <div className={s.lookCard}>
          <div className={s.helpRow}><FieldHelp label={<h2 className={`${s.h2} ${s.inHelp}`} id="mood-h">How was today?</h2>}
            help="Pick the word that fits. It's for you: it shows in your past entries, and only goes to someone if you share this entry below." /></div>
          <div className={s.moods} role="radiogroup" aria-labelledby="mood-h">
            {MOODS.map((m) => (
              <button key={m.value} type="button" role="radio" aria-checked={mood === m.value} className={`${s.mood} ${mood === m.value ? s.moodOn : ''}`} onClick={() => setMood(m.value)}>
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className={s.lookCard}>
          <div className={s.helpRow}><FieldHelp label={<label className={`${s.h2} ${s.inHelp}`} htmlFor="gratitude" style={{ display: 'block' }}>One thing you are grateful for</label>}
            help="One line. Your weekly story can show it back to you as a moment from your week." /></div>
          <input id="gratitude" className={s.input} maxLength={200} placeholder="e.g. Praying Fajr with my father." value={gratitude} onChange={(e) => setGratitude(e.target.value)} />
        </div>

        <div className={`${s.lookCard} ${s.reflectionCard}`}>
          <div className={s.helpRow}><FieldHelp label={<h2 className={`${s.h2} ${s.inHelp}`}>Your reflection</h2>}
            help="Up to a minute of talking, or a few lines, on the prompt or anything about today. It's private: admins never see it, and it only goes to someone if you share this entry below." /></div>
          <div className={s.promptRow}>
            <p className={s.prompt}>{prompt}</p>
            <button type="button" className={s.textBtn} onClick={() => setOffset((o) => o + 1)}>
              Another prompt
            </button>
          </div>
          {/* N-29: a choice of how, drawn as tabs, so the chosen one doesn't look like the button to press. */}
          <div className={s.tabs} role="radiogroup" aria-label="How to reflect">
            {([['record', 'Record 60 seconds'], ['write', 'Write it']] as const).map(([id, name]) => (
              <button key={id} type="button" role="radio" aria-checked={mode === id} className={`${s.tab} ${mode === id ? s.tabOn : ''}`} onClick={() => setMode(id)}>
                {name}
              </button>
            ))}
          </div>
          {mode === 'write' ? (
            <textarea aria-label="Your reflection" className={s.textarea} maxLength={2000} placeholder="Write a few lines…" value={reflection} onChange={(e) => setReflection(e.target.value)} />
          ) : voiceId ? (
            <p className={s.muted} role="status">
              Voice reflection saved. It goes with your entry.
            </p>
          ) : (
            <VoiceRecorder targetSeconds={60} minSeconds={1} maxSeconds={60} onSend={onVoice} sendError={error} onState={setVoiceState} />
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
                      {a.must && <span className={s.must}>MUST</span>}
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
            <div className={s.helpRow}><FieldHelp label={<h2 className={`${s.h2} ${s.inHelp}`} id="share-h">Share this entry with</h2>}
              help="Private unless you turn one on. Whoever you choose sees this entry: how today was, your gratitude line and your reflection." /></div>
            {targets.map((t) => (
              <Toggle
                key={t.id}
                title={t.title}
                subline={t.subline}
                checked={share.includes(t.id)}
                onChange={(on) => setShare((cur) => (on ? [...cur.filter((x) => x !== t.id), t.id] : cur.filter((x) => x !== t.id)))}
              />
            ))}
          </div>
        )}

        {/* Bug 4: errors show in both modes (a refused voice note was silent before). */}
        {error && (mode === 'write' || !voiceState.unsent) && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {/* UI audit finding 30: past entries sit behind a row, and Close my day stays in reach.
            TH-01: the button comes before Past entries, as in the designs. */}
        <div className={s.actions}>
          {!answered && <p className={s.hint} id="close-hint">Answer at least one question to close your day.</p>}
          <Button className={s.closeButton} block disabled={closing || !answered} aria-describedby={answered ? undefined : 'close-hint'} progress={tick.done ? 'done' : closing ? 'busy' : undefined} onClick={() => {
            setClosing(true);
            void close().then(() => tick.flash()).catch(() => setError('Something went wrong. Your entry is saved on this phone.')).finally(() => setClosing(false));
          }}>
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

