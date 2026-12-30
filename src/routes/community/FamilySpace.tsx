import { dayKey } from '../../lib/dayKey';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { laterFirstDay } from '../../lib/firstDay';
import { useFirstCountedDay } from '../../lib/firstDayQuery';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { EmptyState, Button, ButtonLink, FieldError, STORY_WORD, ScreenSkeleton, StoryCircle, LoadError, type StoryStatus } from '../../components/ui';
import { MicIcon, ShareIcon } from '../../components/ui/feedIcons';
import { useAboveTabBar } from '../../components/ui/useAboveTabBar';
import { notLoaded } from '../../lib/loaded';
import { LeaveNote } from '../../components/LeaveNote';
import { VoiceRecorder, type Recording, type VoiceState } from '../../components/VoiceRecorder';
import { uploadFile } from '../../lib/files';
import { useSpace } from '../../app/space';
import { useSpaceRules } from '../../lib/onboarding';
import { apartOn, reachedWord, usePrayersApartFrom } from '../../lib/prayersApartDay';
import { isoDate } from '../../lib/goals';
import { useAuth } from '../../lib/auth';
import { buddyAction, owedNote, type Buddy } from '../../lib/buddy';
import { useMyBuddy } from '../../lib/myBuddy';
import { BuddyRow } from './BuddyRow';
import { useMyMissItems } from '../../lib/missed';
import { buddyOf, familyTitle, initials, useMyFamily } from '../../lib/families';
import {
  familySpaceKey,
  nudgeFamilyMember,
  postFamilyMessage,
  postFamilyVoice,
  reportFamilyMessage,
  threadKey,
  useFamilySpace,
  useFamilyThread,
  type NudgeResult,
} from '../../lib/familySpace';
import { CardOffer } from '../../components/CardOffer';
import { useShareCard } from '../../components/useShareCard';
import { familyWeekCard } from '../../lib/shareCard';
import { useMyShareCards } from '../../lib/shareCards';
import { overLong, overLongLine } from '../../lib/longWords';
import s from './FamilySpace.module.css';
import { TOO_MANY, tooMany, useCommunityWrite } from '../../lib/community';
import { FamilyMessages } from './FamilyMessages';
import { useMyInitials, useProfile } from '../../lib/you';
import { useUnreadCount } from '../../lib/inbox';
import { CommunityHead } from './CommunityHead';
import { onTrackCount, statusOf } from './FamilyStrip';
import { newId } from '../../lib/ticks';
import { mustLeftWords } from '../../lib/today';

/** The family target: 80% of the week, as a family (07 C8). */
const FAMILY_TARGET = 80;

const NUDGE_WORDS: Record<NudgeResult, string> = {
  sent: 'Sent. They get a notification.',
  too_soon: 'You checked in less than 2 hours ago.',
  limit: "That's 3 check-ins with them today.",
};
const wordFor = (status: StoryStatus) => STORY_WORD[status][0]!.toUpperCase() + STORY_WORD[status].slice(1);
/** "yesterday", or "Mon 14 Dec" when the note is late. */
const missedDay = (day: string, zone?: string) => dayIn(new Date(`${day}T12:00:00Z`), zone).replace('Yesterday', 'yesterday');
/** "Today", "Yesterday" or "Mon 14 Dec", on the member's own clock. */
function dayIn(at: Date, timeZone?: string) {
  const key = (d: Date) => dayKey(d, timeZone);
  const ago = Math.round((Date.parse(key(new Date())) - Date.parse(key(at))) / 86_400_000);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(at);
}

/**
 * Community → Family (07 C8; approved board, 22 Dec): how many are on track today and the week against the 80% target;
 * everyone in one list, whoever has gone quiet first with Check in beside them (D-13's nudge); then the family's chat.
 */
export function FamilyPanel() {
  const space = useSpace();
  const standard = useSpaceRules(space.id).data?.standard;
  const apart = apartOn(usePrayersApartFrom(space.id).data, isoDate(new Date()));   // SAYS-OTHERWISE 8
  const auth = useAuth();
  const family = useMyFamily(space.id, auth.user?.id ?? null);
  const live = useFamilySpace(space.id, auth.user?.id ?? null);
  // SOLO: "my buddy" from the one source: in this family, in another, or a solo pair.
  const mine = useMyBuddy(space.id, auth.user?.id ?? null);
  const owed = useMyMissItems(space.id, auth.user?.id ?? null, Boolean(family.data || mine.data?.buddy));
  // NEWCOMERS: "before your first day" while it's more than a day away.
  const firstCounted = useFirstCountedDay(space.id, family.data === null ? auth.user?.id : null);
  const practise = laterFirstDay(firstCounted.data, dayKey(new Date()));
  const thread = useFamilyThread(family.data?.id ?? null);
  // Post times on the member's own clock, not the browser's.
  const zone = useProfile(auth.user?.id ?? null).data?.time_zone;
  const queryClient = useQueryClient();
  const moderate = useCommunityWrite();
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useAboveTabBar(bar);
  const over = overLong(draft);
  // The box grows with the words, up to its max-height.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = '';
    if (draft) el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft]);
  const lastWeek = useMyShareCards(space.id, auth.user?.id).family;
  const { share, sheet } = useShareCard();
  const [notice, setNotice] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const uploaded = useRef<{ blob: Blob; id: string; tried: boolean } | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState | null>(null);
  const [posting, setPosting] = useState(false);
  /** The send under way. Cancel and leaving empty it, and then nothing is posted. */
  const sendingNote = useRef<object | null>(null);
  useEffect(() => () => { sendingNote.current = null; }, []);
  const sending = useRef<{ body: string; id: string } | null>(null);

  if (notLoaded(family)) return <div className={s.body}><LoadError what="your family" reads={[family, live]} /></div>;
  if (family.data === undefined || (family.data && live.isLoading)) return <div className={s.body}><ScreenSkeleton label="Loading your family" rows={5} /></div>;
  if (!family.data && mine.data?.solo) {
    return <SoloFamily buddy={mine.data.buddy} owed={owed.data ?? []} standard={standard ?? 80} zone={zone}
      onNudge={async (id) => { try { return NUDGE_WORDS[await nudgeFamilyMember(space.id, id)]; } catch { return 'Something went wrong. Please try again.'; } }} />;
  }
  if (!family.data) {
    return (
      <section className={s.noFamily}>
        {/* QA-1g: owners and admins aren't matched into a family; they see every family in Admin. */}
        {space.role === 'owner' || space.role === 'admin' ? (
          <EmptyState art="family" action={<ButtonLink variant="secondary" to="/admin/families">See all families</ButtonLink>}>You&apos;re not in a family.</EmptyState>
        ) : <EmptyState art="family">We&apos;ll match you with a family {practise ? 'before your first day' : 'within 24 hours'}.</EmptyState>}
      </section>
    );
  }

  const me = auth.user?.id ?? '';
  const buddy = mine.data ? (family.data.members.find((m) => m.userId === mine.data?.buddy?.userId) ?? null) : buddyOf(family.data, me);
  // SOLO: a buddy who isn't in this family is shown above it, with their day, never in its list.
  const buddyOut = mine.data?.buddy && !buddy ? mine.data.buddy : null;
  const count = family.data.members.length;
  const stats = new Map((live.data?.members ?? []).map((m) => [m.user_id, m]));
  // A missed day comes first (only its buddy sees it); then whoever has gone quiet, longest first; then me; then everyone else.
  const note = owedNote(owed.data ?? [], buddy?.userId);
  // FAMILY-MUST: someone at 80% or more with a MUST action still open comes next, while there's time to reach them.
  const left = (id: string) => (id === me || stats.get(id)?.paused ? null : mustLeftWords(stats.get(id)?.must_left));
  const rank = (id: string) => (id === note?.member_id ? -Infinity : left(id) ? -1000 : statusOf(stats.get(id), id === me, standard) === 'quiet' ? -(stats.get(id)?.quiet_days ?? 0) : id === me ? 1 : 2);
  const ordered = [...family.data.members].sort((a, b) => rank(a.userId) - rank(b.userId));
  const names = new Map(family.data.members.map((m) => [m.userId, m.userId === me ? 'You' : (m.firstName ?? 'Member')]));
  const week = live.data?.week_pct ?? null;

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

  function stopRecording() {
    sendingNote.current = null;
    setPosting(false);
    setVoiceError(null);
    setVoiceState(null);
    setRecording(false);
  }

  // D-13 follow-up: a voice note to the family (up to 5 minutes), sent as its own post. Cancel, or leaving, before it's posted means gone.
  async function sendVoice(note: Recording) {
    setVoiceError(null);
    const mine = {};
    sendingNote.current = mine;
    try {
      // OWN-IDS: sending the same recording again uses the file that already went up.
      if (uploaded.current?.blob !== note.blob) {
        const { id } = await uploadFile({ spaceId: space.id, kind: 'post_voice_note', blob: note.blob, seconds: note.seconds });
        if (sendingNote.current !== mine) return;
        uploaded.current = { blob: note.blob, id, tried: false };
      }
      const file = uploaded.current;
      // The answer to an earlier try may have been lost: it goes again only if it isn't in the chat.
      if (file.tried) {
        const { data, error } = await thread.refetch();
        if (sendingNote.current !== mine) return;
        if (error) throw error;
        if (data?.some((p) => p.voice_file_id === file.id)) return stopRecording();
      }
      file.tried = true;
      setPosting(true);
      await postFamilyVoice(space.id, file.id);
      stopRecording();
      await queryClient.invalidateQueries({ queryKey: threadKey(family.data?.id ?? null) });
    } catch (err) {
      if (sendingNote.current !== mine) return;
      setPosting(false);
      setVoiceError(tooMany(err) ? TOO_MANY : "Couldn't send your voice note. Check your connection and try again.");
      throw err;
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || over) return;
    setBusy(true);
    setChatError(null);
    try {
      // OWN-IDS: other words are another message.
      if (sending.current?.body !== draft) sending.current = { body: draft, id: newId() };
      await postFamilyMessage(space.id, draft, sending.current.id);
      sending.current = null;
      setDraft('');
      await queryClient.invalidateQueries({ queryKey: threadKey(family.data?.id ?? null) });
    } catch (err) {
      setChatError(tooMany(err) ? TOO_MANY : "Couldn't send that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${s.body} ${s.two}`}>
      <div className={s.col}>
      {/* SOLO: their buddy isn't in this family (another one, or solo): only the buddy's own day, above the family. */}
      {buddyOut && (
        <>
          <BuddyRow buddy={buddyOut} standard={standard ?? 80}
            action={dueOnly(buddyAction(buddyOut, owed.data ?? [], null, zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone))} />
          <div className={s.soloActions}>
            <Button variant="secondary" disabled={busy} onClick={() => void nudge(buddyOut.userId)}>Check on {buddyOut.firstName}</Button>
          </div>
        </>
      )}
      <section aria-labelledby="family-h">
        <h2 id="family-h" className={`${s.label} ${s.onSky}`}>{familyTitle(family.data.name)} · today</h2>
        {/* Only the day is missing: the names and the chat are still here, with nothing said about anyone. */}
        {live.data ? <p className={s.hero}>{apart
          ? <><strong>{onTrackCount(family.data, live.data, me, standard)} of {count}</strong> <span className={s.nowrap}>{onTrackCount(family.data, live.data, me, standard) === 1 ? 'has' : 'have'} {reachedWord(standard)}</span></>
          : <><strong>{onTrackCount(family.data, live.data, me, standard)} of {count}</strong> on track</>}</p> : <LoadError what="your family" reads={[live]} />}
        {week !== null && <p className={s.week}>{week}% this week. The family target is {FAMILY_TARGET}%.</p>}
        {buddy && live.data && notLoaded(owed) && <LoadError what="your buddy's missed days" reads={[owed]} />}
        <ul className={s.people} aria-label="Family members">
          {ordered.map((m) => {
            const isMe = m.userId === me;
            const name = m.firstName ?? (isMe ? 'You' : 'Member');
            const st = stats.get(m.userId);
            const missed = note?.member_id === m.userId ? note : null;
            const status = missed ? 'missed' : statusOf(st, isMe, standard);
            const mustLeft = missed ? null : left(m.userId);
            return (
              <li key={m.userId} className={s.person}>
                <span aria-hidden="true"><StoryCircle name={name} face={initials(m.firstName)} status={status} size="sm" showName={false} /></span>
                <div className={s.who}>
                  <span className={s.nameRow}>
                    <strong>{name}</strong>
                    {isMe && <span className={s.tag}>You</span>}
                    {buddy?.userId === m.userId && <span className={`${s.tag} ${s.buddy}`}>Your buddy</span>}
                  </span>
                  {missed ? <span className={`${s.status} ${s.bad}`}>Missed {missedDay(missed.day, zone)}</span>
                    : mustLeft ? <span className={`${s.status} ${s.bad}`}>{st?.pct}% · {mustLeft}</span>
                    : live.data && <span className={status === 'onTrack' ? `${s.status} ${s.good}` : s.status}>{status === 'quiet' ? `Quiet for ${st?.quiet_days} days` : status === 'behind' ? 'Not yet on track' : status === 'onTrack' && apart ? `Reached ${standard ?? 80}%` : status === 'none' && apart ? 'No actions ticked yet' : wordFor(status)}</span>}
                </div>
                {missed ? (
                  <ButtonLink to={`/today/item/${missed.id}`} aria-label={`Voice note for ${name}`}>Voice note</ButtonLink>
                ) : mustLeft ? (
                  <Button disabled={busy} aria-label={`Nudge ${name}`} onClick={() => void nudge(m.userId)}>Nudge</Button>
                ) : status === 'quiet' ? (
                  <Button disabled={busy} aria-label={`Check in with ${name}`} onClick={() => void nudge(m.userId)}>Check in</Button>
                ) : typeof st?.pct === 'number' && status !== 'paused' && status !== 'none' && (
                  <span className={status === 'onTrack' ? `${s.pct} ${s.good}` : s.pct}>{st.pct}%</span>
                )}
              </li>
            );
          })}
        </ul>
        <p role="status" className={s.said}>{notice}</p>
      </section>

      {/* CARD-02: last week's card, only when the family reached its target. */}
      {lastWeek && (
        <CardOffer text={`Your family averaged ${lastWeek.pct}% last week, alhamdulillah.`} label="Share your family’s week"
          onShare={() => share(familyWeekCard({ ...lastWeek, title: familyTitle(lastWeek.name), names: lastWeek.names ?? [] }))} />
      )}

      </div>
      <div className={s.col}>
      <section aria-labelledby="chat-h">
        <h2 id="chat-h" className={s.label}>Family chat</h2>
        {notLoaded(thread) && <LoadError what="the family chat" reads={[thread]} />}
        {thread.data?.length === 0 && <p className={s.muted}>Say salaam to your family. Share a win or ask for a hand.</p>}
        <FamilyMessages posts={thread.data ?? []} me={me} names={names} dayOf={(at) => dayIn(at, zone)} zone={zone}
          canHide={space.role === 'owner' || space.role === 'admin'} onReport={reportFamilyMessage}
          onModerate={async (id, act) => {
            await moderate('moderate_message', { p_what: 'family', p_id: id, p_do: act });
            await queryClient.invalidateQueries({ queryKey: threadKey(family.data?.id ?? null) });
          }} />
      </section>

      <LeaveNote when={Boolean(voiceState?.inHand)} busy={posting} onLeave={stopRecording}>
        Your voice note hasn&apos;t been sent to your family yet. If you leave now, it will be lost.
      </LeaveNote>
      <div ref={bar} className={s.write}>
        {chatError && <p role="alert" className={s.error}>{chatError}</p>}
        <FieldError id="family-over">{over ? overLongLine(over) : null}</FieldError>
        {recording ? (
          <div className={s.recorder}>
            <VoiceRecorder targetSeconds={60} minSeconds={1} maxSeconds={300} onSend={sendVoice} sendError={voiceError} onState={setVoiceState} />
            <Button variant="secondary" block disabled={posting} onClick={stopRecording}>
              Cancel voice note
            </Button>
          </div>
        ) : (
          <form className={s.composer} onSubmit={(e) => void send(e)}>
            <button type="button" className={s.mic} aria-label="Record a voice note" onClick={() => setRecording(true)}><MicIcon size={20} /></button>
            <textarea rows={1} aria-label="Message to your family" placeholder="Write to your family" aria-invalid={over > 0 || undefined} aria-describedby={over ? 'family-over' : undefined} value={draft} ref={box} onChange={(e) => setDraft(e.target.value)} />
            <button type="submit" className={s.send} aria-label="Send" disabled={busy || !draft.trim() || over > 0}><ShareIcon size={20} /></button>
          </form>
        )}
      </div>
      </div>
      {sheet}
    </div>
  );
}

/** /community/family, where Today, You and notifications point: Community with the Family tab open. */
export function Component() {
  const unread = useUnreadCount();
  const navigate = useNavigate();
  const solo = Boolean(useMyBuddy(useSpace().id, useAuth().user?.id ?? null).data?.solo);
  return (
    <CommunityHead tab="family" unread={unread} initials={useMyInitials()} solo={solo} onTab={(id) => navigate('/community?tab=' + (id === 'feed' ? 'all' : id))}>
      <FamilyPanel />
    </CommunityHead>
  );
}

/** SOLO: on this page "Check in" would open this page again: only a voice note owed or sent stays as the card's button; checking on
 *  them is the button beside it, which sends the check-in. */
const dueOnly = (a: ReturnType<typeof buddyAction>) => (a.label === 'Check in' ? null : a);

/**
 * SOLO (Muheez, 25 Dec; Reviewer, #830): a member set as solo has a buddy and no family. Here: what that means, the buddy's day
 * and what's due between them (a voice note owed, Check on them), and the voice notes. No family chat, turns or family notes.
 */
function SoloFamily({ buddy, owed, standard, zone, onNudge }: {
  buddy: Buddy | null; owed: Parameters<typeof owedNote>[0]; standard: number; zone?: string | null; onNudge: (id: string) => Promise<string>;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tz = zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <section className={s.body} aria-labelledby="solo-title">
      <h2 id="solo-title" className={s.soloTitle}>You&apos;re solo</h2>
      <p className={s.soloLead}>{buddy ? 'No family, only your buddy. You see each other’s day, and look out for each other.' : 'A buddy and no family.'}</p>
      {buddy ? (
        <>
          <BuddyRow buddy={buddy} standard={standard} action={dueOnly(buddyAction(buddy, owed, null, tz))} />
          <div className={s.soloActions}>
            <Button variant="secondary" disabled={busy} onClick={async () => { setBusy(true); setNotice(await onNudge(buddy.userId)); setBusy(false); }}>
              Check on {buddy.firstName}
            </Button>
            <ButtonLink variant="secondary" to="/community?tab=voices">Voice notes</ButtonLink>
          </div>
          {notice && <p className={s.soloNotice} role="status">{notice}</p>}
        </>
      ) : (
        <EmptyState art="family">We&apos;ll pair you with a buddy. You&apos;ll get a notification when they&apos;re ready.</EmptyState>
      )}
    </section>
  );
}
