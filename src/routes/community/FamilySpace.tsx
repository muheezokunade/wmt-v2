import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { EmptyState, Button, Hero, StoryCircle, SubHeader, VoiceNote, LoadError, storyStatus, skyEnd, useThemed } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { VoiceRecorder, type Recording } from '../../components/VoiceRecorder';
import { fileLink, uploadFile } from '../../lib/files';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { buddyOf, familyTitle, initials, useMyFamily } from '../../lib/families';
import {
  QUIET_DAYS,
  familySpaceKey,
  nudgeFamilyMember,
  postFamilyMessage,
  postFamilyVoice,
  threadKey,
  useFamilySpace,
  useFamilyThread,
  type NudgeResult,
} from '../../lib/familySpace';
import { CardOffer } from '../../components/CardOffer';
import { useShareCard } from '../../components/useShareCard';
import { familyWeekCard } from '../../lib/shareCard';
import { useMyShareCards } from '../../lib/shareCards';
import s from './FamilySpace.module.css';
import { formatRecentIn } from '../../lib/time';
import { useProfile } from '../../lib/you';
import { mustLeftWords } from '../../lib/today';

/** The family target: 80% of the week, as a family (07 C8). */
const FAMILY_TARGET = 80;

/**
 * Family space (/community/family; 07 C8, canvas FamilySpace): the week against the 80% family
 * target; all ten members as circles in two rows of five with today's percentage (only for those
 * who consented, DEC-15); the quiet-member alert with Nudge (D-13); the check-in thread (D-13).
 */
const NUDGE_WORDS: Record<NudgeResult, string> = {
  sent: 'Nudge sent. They get a notification.',
  too_soon: 'You nudged them less than 2 hours ago.',
  limit: "That's 3 nudges to them today.",
};
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const family = useMyFamily(space.id, auth.user?.id ?? null);
  const live = useFamilySpace(space.id, auth.user?.id ?? null);
  const thread = useFamilyThread(family.data?.id ?? null);
  // Post times on the member's own clock, not the browser's.
  const zone = useProfile(auth.user?.id ?? null).data?.time_zone;
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const themed = useThemed();
  const lastWeek = useMyShareCards(space.id, auth.user?.id).family;
  const { share, sheet } = useShareCard();
  const [notice, setNotice] = useState<string | null>(null);

  if (family.isLoading) {
    return (
      <>
        <SubHeader title="Family" backTo="/community?tab=family" />
        <div aria-busy="true" style={{ minHeight: 200 }} />
      </>
    );
  }

  if (notLoaded(family) || (family.data && notLoaded(live))) {
    return (
      <>
        <SubHeader title="Family" backTo="/community?tab=family" />
        <LoadError what="your family" reads={[family, live]} />
      </>
    );
  }

  if (!family.data) {
    return (
      <>
        <SubHeader title="Family" backTo="/community?tab=family" />
        {/* QA-1g: owners and admins aren't matched into a family; they see every family in Admin. */}
        {/* The sky ends under this, so the skyline is never behind the words. */}
        <section className={s.noFamily} data-sky-end="" ref={skyEnd}>
          <EmptyState art="family">
            {space.role === 'owner' || space.role === 'admin' ? (
              <>
                You&apos;re not in a family. Admins can see every family in{' '}
                <Link to="/admin/families" className={s.emptyLink}>Admin › Families</Link>.
              </>
            ) : "We'll match you with a family within 24 hours."}
          </EmptyState>
        </section>
      </>
    );
  }

  const me = auth.user?.id ?? '';
  const buddy = buddyOf(family.data, me);
  const others = family.data.members.filter((m) => m.userId !== me);
  const ordered = [...family.data.members.filter((m) => m.userId === me), ...others];
  const count = family.data.members.length;
  const stats = new Map((live.data?.members ?? []).map((m) => [m.user_id, m]));
  const quiet = (live.data?.members ?? []).filter((m) => !m.me && (m.quiet_days ?? 0) >= QUIET_DAYS);
  // FAMILY-MUST: at 80% or more with a non-negotiable still open, and not already listed as quiet.
  const mustOpen = (live.data?.members ?? []).filter((m) => !m.me && mustLeftWords(m.must_left) && !quiet.includes(m));
  const names = new Map(family.data.members.map((m) => [m.userId, m.userId === me ? 'You' : (m.firstName ?? 'Member')]));
  const week = live.data?.week_pct ?? 0;

  async function nudge(memberId: string) {
    setBusy(true);
    setNotice(null);
    try {
      setNotice(NUDGE_WORDS[await nudgeFamilyMember(space.id, memberId)]);
      await queryClient.invalidateQueries({ queryKey: familySpaceKey(space.id, me) });
    } catch {
      setNotice('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // D-13 follow-up: a voice note to the family (up to 2 minutes), sent as its own post.
  async function sendVoice(note: Recording) {
    setVoiceError(null);
    try {
      const file = await uploadFile({ spaceId: space.id, kind: 'post_voice_note', blob: note.blob, seconds: note.seconds });
      await postFamilyVoice(space.id, file.id);
      setRecording(false);
      await queryClient.invalidateQueries({ queryKey: threadKey(family.data?.id ?? null) });
    } catch (err) {
      setVoiceError("Couldn't send your voice note. Check your connection and try again.");
      throw err;
    }
  }
  async function play(fileId: string) {
    setNotice(null);
    try {
      await new Audio(await fileLink(fileId)).play();
    } catch {
      setNotice("That voice note won't play right now. Check your connection.");
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      await postFamilyMessage(space.id, draft);
      setDraft('');
      await queryClient.invalidateQueries({ queryKey: threadKey(family.data?.id ?? null) });
    } catch {
      setNotice("Couldn't send that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader
        title={familyTitle(family.data.name)}
        subline={`${count} ${count === 1 ? 'member' : 'members'}${buddy ? ` · your buddy is ${buddy.firstName ?? 'set'}` : ''}`}
        backTo="/community?tab=family"
      />
      <div className={s.body}>
        <div className={s.heroBleed}>
          <Hero label="THIS WEEK" value={String(week)} unit="%" line={`Family target ${FAMILY_TARGET}%`} progress={week} progressLabel="Family this week" />
        </div>
        <ul data-sky-end="" ref={skyEnd} className={s.circles} aria-label="Family members">
          {ordered.map((m) => {
            const isMe = m.userId === me;
            const name = isMe ? 'You' : (m.firstName ?? 'Member');
            const st = stats.get(m.userId);
            const pct = st?.pct ?? null;
            const paused = Boolean(st?.paused);
            const left = paused ? null : mustLeftWords(st?.must_left);
            const status = storyStatus({ pct, target: FAMILY_TARGET, quietDays: isMe ? 0 : st?.quiet_days, quietAfter: QUIET_DAYS, paused, mustLeft: st?.must_left });
            return (
              <li key={m.userId} className={s.person}>
                <StoryCircle name={name} face={initials(m.firstName)} status={status} size="sm" me={isMe} />
                <span className={s.pct} aria-label={paused ? `${name}: on pause` : pct === null ? `${name}: no ticks yet today` : `${name}: ${pct}% today${left ? `, ${left}` : ''}`}>
                  {paused ? 'On pause' : pct === null ? '—' : `${pct}%`}
                </span>
                {left && <span className={s.mustLeft} aria-hidden="true">{left}</span>}
                {buddy?.userId === m.userId && <span className={s.tag}>Your buddy</span>}
              </li>
            );
          })}
        </ul>

        {/* CARD-02: last week's card, only when the family reached its target. */}
        {lastWeek && (
          <CardOffer text={`Your family averaged ${lastWeek.pct}% last week, alhamdulillah.`} label="Share your family’s week"
            onShare={() => share(familyWeekCard({ ...lastWeek, title: familyTitle(lastWeek.name), names: lastWeek.names ?? [] }))} />
        )}

        {/* FAMILY-MUST: one open non-negotiable makes the whole day missed, so the family can reach out in time. */}
        {mustOpen.length > 0 && (
          <section className={s.quiet} aria-label="A non-negotiable left">
            {mustOpen.map((m) => (
              <div key={m.user_id} className={s.quietRow}>
                <span>
                  <strong>{m.first_name ?? 'A member'}</strong> is at {m.pct}% with {mustLeftWords(m.must_left)}.
                </span>
                <Button variant={themed ? 'primary' : 'secondary'} disabled={busy} onClick={() => void nudge(m.user_id)}>
                  Nudge
                </Button>
              </div>
            ))}
          </section>
        )}

        {quiet.length > 0 && (
          <section className={s.quiet} aria-label="Quiet members">
            {quiet.map((m) => (
              <div key={m.user_id} className={s.quietRow}>
                <span>
                  <strong>{m.first_name ?? 'A member'}</strong> hasn&apos;t ticked anything for {m.quiet_days} days.
                </span>
                <Button variant={themed ? 'primary' : 'secondary'} disabled={busy} onClick={() => void nudge(m.user_id)}>
                  Nudge
                </Button>
              </div>
            ))}
          </section>
        )}

        <section className={s.thread} aria-labelledby="thread-h">
          <h2 id="thread-h" className={s.threadTitle}>
            Check-ins
          </h2>
          {notLoaded(thread) && <LoadError what="the check-ins" reads={[thread]} />}
          {thread.data?.length === 0 && <p className={s.muted}>Say salaam to your family. Share a win or ask for a hand.</p>}
          <ol className={s.posts}>
            {(thread.data ?? []).map((p) => (
              <li key={p.id} className={p.kind === 'prompt' ? s.prompt : s.post}>
                <span className={s.postHead}>
                  {p.kind === 'prompt' ? 'WMT check-in' : (names.get(p.author_id ?? '') ?? 'Former member')} · {formatRecentIn(new Date(p.created_at), zone)}
                </span>
                {p.body && <span className={s.postBody}>{p.body}</span>}
                {p.voice_file_id && (
                  <span className={s.postVoice}>
                    <VoiceNote
                      from={p.author_id === me ? 'you' : (names.get(p.author_id ?? '') ?? 'your family')}
                      seconds={p.voice?.duration_seconds ?? 30}
                      onPlay={() => void play(p.voice_file_id as string)}
                    />
                  </span>
                )}
              </li>
            ))}
          </ol>
          <form className={s.composer} onSubmit={(e) => void send(e)}>
            <textarea
              className={s.input}
              aria-label="Message to your family"
              placeholder="Write to your family"
              maxLength={1000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            {/* UI audit finding 40: a 44px send icon inside the field's right edge, like any chat. */}
            <button type="submit" className={s.send} aria-label="Send" disabled={busy || !draft.trim()}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 12 20 4l-6 16-3-7-7-1z" />
              </svg>
            </button>
          </form>
          {recording ? (
            <div className={s.recorder}>
              <VoiceRecorder targetSeconds={60} minSeconds={1} maxSeconds={120} onSend={sendVoice} sendError={voiceError} />
              <Button variant="secondary" block onClick={() => setRecording(false)}>
                Cancel voice note
              </Button>
            </div>
          ) : (
            <Button variant="secondary" block onClick={() => setRecording(true)}>
              Record a voice note
            </Button>
          )}
        </section>
        {notice && (
          <p className={s.muted} role="status">
            {notice}
          </p>
        )}
      </div>
      {sheet}
    </>
  );
}
