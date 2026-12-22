import { useState } from 'react';
import { Row, TextLink } from '../../components/ui';
import { readForm, type CircleDetails, type CircleMember, type QuranCircle, type QuranWrite } from '../../lib/quran';
import { memorisePath, practicePortion } from '../../lib/quranMemorise';
import { Field, QuranForm } from './QuranForms';
import s from './Quran.module.css';

export function CircleWeek({ members, user }: { members: CircleMember[]; user?: string }) {
  return (
    <ul aria-label="Pages read this week" className={s.circles}>
      {members.map((member) => {
        const name = member.first_name || 'Circle member';
        const words = name.split(/\s+/).filter(Boolean);
        const initials = (words.length > 1 ? words.map((word) => word[0]).join('') : name).slice(0, 2).toUpperCase();
        return <li key={member.user_id} className={s.member}>
          <span className={s.memberFace + (member.pages ? ' ' + s.tookPart : '')} aria-hidden="true">{initials}</span>
          <span className={s.memberName}>{member.user_id === user ? 'You' : name}</span>
          <span className={s.muted}>{member.pages ? member.pages : 'none yet'}<span className={s.srOnly}> {member.pages === 1 ? 'page' : 'pages'}</span></span>
        </li>;
      })}
    </ul>
  );
}

/** "Friday 25 Dec, 8:00pm", in her own time zone. */
export function meetingTime(iso: string) {
  const at = new Date(iso);
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).format(at).replace(',', '');
  const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${day}, ${part('hour')}:${part('minute')}${part('dayPeriod').replace(/\W/g, '').toLowerCase()}`;
}

function MemberPicker({ members, label, help, field = 'person' }: { members: CircleMember[]; label: string; help: string; field?: string }) {
  return <Field label={label} help={help}>
    {(id) => <select id={id} name={field} required defaultValue="">
      <option value="" disabled>Select a member</option>
      {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.first_name || 'Circle member'}</option>)}
    </select>}
  </Field>;
}

export function CircleWorkspace({ circle, details, user, save, checkTo, memoriseTo = "/grow/quran/memorise" }: {
  circle: QuranCircle; details: CircleDetails; user: string; save?: QuranWrite; checkTo: string; memoriseTo?: string;
}) {
  const members = details.members.filter((m) => m.member_status === 'active');
  const others = members.filter((m) => m.user_id !== user);
  const admin = circle.role === 'facilitator' || circle.role === 'deputy';
  const me = members.find((m) => m.user_id === user);
  const portions = details.checks.filter((check) => check.member_id === user).flatMap((check) => {
    const range = practicePortion(check.portion);
    return range ? [[check.portion, memorisePath(memoriseTo, range)] as const] : [];
  });
  const name = (id: string) => members.find((m) => m.user_id === id)?.first_name || 'Circle member';
  const send: QuranWrite = (action, args) => save!(action, { ...args, p_circle: circle.id });
  const done = members.filter((m) => m.goal_done).length;
  const waiting = details.checks.filter((check) => check.checker_id === user && check.rating === null).length;
  const next = [...details.meetings].filter((m) => +new Date(m.starts_at) >= Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  return (
    <section className={s.block} aria-label={circle.name}>
      {/* UX-GROW (Qur'an home board): the circle as one card: who read this week, the week's shared goal, then rows. */}
      <div className={s.weekHead}><h3>{circle.name}</h3><span className={s.muted}>pages this week</span></div>
      <CircleWeek members={members} user={user} />
      {circle.goal && <div className={s.together}>
        <p className={s.togetherLabel}>This week together</p>
        <p className={s.togetherGoal}>{circle.goal}</p>
        <div className={s.togetherProgress}>
          <span className={s.togetherTrack} role="progressbar" aria-valuemin={0} aria-valuemax={members.length} aria-valuenow={done}
            aria-label={`${done} of ${members.length} members have done it`}><span style={{ width: `${members.length ? done / members.length * 100 : 0}%` }} /></span>
          <span className={s.togetherCount}>{done} of {members.length} done</span>
        </div>
        {save && <QuranForm button={me?.goal_done ? 'Undo goal completion' : 'Mark circle goal done'}
          save={() => send('set_quran_circle_goal', { p_done: !me?.goal_done })} />}
      </div>}
      {[...new Map(portions)].map(([portion, to]) => <Row key={portion} title="Your portion" subline={portion} to={to} />)}
      {circle.role !== 'member' && <Row title="Recitation checks" to={checkTo}
        subline={waiting ? `${waiting} waiting for you to listen to` : 'Nothing waiting for you'}
        value={waiting ? <span className={s.badge} aria-label={`${waiting} waiting`}>{waiting}</span> : undefined} />}
      {next && <Row title="Circle meeting" subline={(next.title === 'Circle meeting' ? '' : next.title + ' · ') + meetingTime(next.starts_at) + ' your time'} />}
      <details className={s.details}>
        <summary>Meetings and attendance</summary>
        {details.meetings.map((meeting) => {
          const start = new Date(meeting.starts_at);
          const attended = meeting.quran_attendance.some((item) => item.user_id === user);
          return <div key={meeting.id} className={s.block}>
            <Row title={meeting.title} subline={new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(start)}
              value={admin ? meeting.quran_attendance.length + ' attended' : attended ? 'Attended' : undefined} />
            {save && !attended && +start <= Date.now() && <QuranForm button="Mark attended" save={() => save('attend_quran_meeting', { p_meeting: meeting.id })} />}
          </div>;
        })}
        {!details.meetings.length && <p className={s.muted}>No meetings arranged yet.</p>}
        {save && admin && <QuranForm button="Add meeting" save={(data) => send('add_quran_meeting', {
          p_title: readForm(data, 'title'), p_start: new Date(readForm(data, 'start')).toISOString(),
        })}>
          <Field label="Meeting title" help="Give the members a short name for the session.">
            {(id) => <input id={id} name="title" required maxLength={100} />}
          </Field>
          <Field label="Meeting date and time" help="Enter the start in your local time. WMT shows it in each member’s local time.">
            {(id) => <input id={id} name="start" type="datetime-local" required />}
          </Field>
        </QuranForm>}
      </details>
      <details className={s.details}>
        <summary>Peer reviews and encouragement</summary>
        {details.notes.map((note) => <Row key={note.id} title={note.body}
          subline={(note.kind === 'review' ? 'Peer review' : 'Encouragement') + (note.sender_id === user ? ' · To ' + name(note.recipient_id) : ' · From ' + name(note.sender_id))} />)}
        {!details.notes.length && <p className={s.muted}>No messages here yet.</p>}
        {save && !!others.length && <QuranForm button="Send to member" save={(data) => send('send_quran_peer_note', {
          p_recipient: readForm(data, 'person'), p_kind: readForm(data, 'kind'), p_body: readForm(data, 'body'),
        })}>
          <MemberPicker members={others} label="Circle member" help="Your note is visible to this member and you." />
          <Field label="Kind of note" help="Choose review for practice feedback or encouragement to cheer them on.">
            {(id) => <select id={id} name="kind"><option value="encouragement">Encouragement</option><option value="review">Peer review</option></select>}
          </Field>
          <Field label="Message" help="Keep it kind and specific.">
            {(id) => <textarea id={id} name="body" maxLength={500} required />}
          </Field>
        </QuranForm>}
      </details>
      {save && admin && <details className={s.details}>
        <summary>Manage members</summary>
        {details.members.filter((m) => m.member_status === 'pending').map((request) =>
          <div key={request.user_id} className={s.block}>
            <p>{request.first_name || 'A Space member'} asked to join.</p>
            <div className={s.actions}>{[true, false].map((approve) => <QuranForm key={String(approve)} button={approve ? 'Accept request' : 'Decline request'}
              save={() => send('review_quran_join', { p_user: request.user_id, p_approve: approve })} />)}</div>
          </div>)}
        {circle.role === 'facilitator' && !!others.length && <QuranForm button="Save role" save={(data) => send('set_quran_circle_role', {
          p_user: readForm(data, 'person'), p_role: readForm(data, 'role'),
        })}>
          <MemberPicker members={others} label="Member to assign" help="Choose the circle member whose role you want to update." />
          <Field label="Circle role" help="Deputies manage requests and meetings. Checkers can rate recitations.">
            {(id) => <select id={id} name="role"><option value="member">Member</option><option value="deputy">Deputy</option><option value="checker">Checker</option></select>}
          </Field>
        </QuranForm>}
      </details>}
      {save && circle.role !== 'facilitator' && <details className={s.details}>
        <summary>Leave this circle</summary>
        <QuranForm button="Leave circle" save={() => send('request_quran_circle', { p_join: false })} />
      </details>}
    </section>
  );
}

export function CircleList({ circles, onSelect, save }: { circles: QuranCircle[]; onSelect: (id: string) => void; save: QuranWrite }) {
  const [creating, setCreating] = useState(false);
  return <>
    {circles.length === 0 && <p className={s.muted}>No circles yet.</p>}
    {circles.map((circle) => circle.status === 'active' ? (
      <Row key={circle.id} title={circle.name} subline={circle.goal} onClick={() => onSelect(circle.id)} />
    ) : (
      <div key={circle.id} className={s.block}>
        <Row title={circle.name} subline={circle.status === 'pending' ? 'Join request sent' : circle.goal} />
        <QuranForm button={circle.status === 'pending' ? 'Withdraw request' : 'Request to join'}
          save={() => save('request_quran_circle', { p_circle: circle.id, p_join: circle.status !== 'pending' })} />
      </div>
    ))}
    <details className={s.details} open={creating} onToggle={(event) => setCreating(event.currentTarget.open)}>
      <summary>Start a circle</summary>
      <QuranForm button="Create circle" save={async (data) => {
        const id = await save('create_quran_circle', { p_name: readForm(data, 'name'), p_goal: readForm(data, 'goal') });
        if (typeof id === 'string') onSelect(id);
        setCreating(false);
      }}>
        <Field label="Circle name" help="Other members of this Space can find the circle by this name.">
          {(id) => <input id={id} name="name" maxLength={80} required />}
        </Field>
        <Field label="Weekly circle goal (optional)" help="A shared practice members can mark done each week.">
          {(id) => <input id={id} name="goal" maxLength={160} />}
        </Field>
      </QuranForm>
    </details>
  </>;
}

const recitationRating = ['Waiting', 'Poor', 'Manageable', 'Strong · passed'];

export function CircleChecks({ circle, details, user, save, readerTo = '/grow/quran/read' }: {
  circle: QuranCircle; details: CircleDetails; user: string; save: QuranWrite; readerTo?: string;
}) {
  const members = details.members.filter((m) => m.member_status === 'active');
  const checkers = members.filter((m) => m.member_role !== 'member');
  const waiting = details.checks.filter((check) => check.checker_id === user && check.rating === null);
  const admin = circle.role === 'facilitator' || circle.role === 'deputy';
  const name = (id: string) => members.find((m) => m.user_id === id)?.first_name || 'Circle member';
  /** The portion in the reader, to follow along: `from=check` keeps their own place, and Back comes back here. */
  const openIn = (portion: string) => {
    const range = practicePortion(portion);
    return range && <TextLink to={readerTo + '?page=' + range.firstPage + '&from=check&circle=' + encodeURIComponent(circle.id)}>Open {portion}</TextLink>;
  };
  return <>
    <h2 className={s.waiting}>{waiting.length} {waiting.length === 1 ? 'recitation' : 'recitations'} waiting for you</h2>
    {details.checks.filter((check) => check.checker_id === user).map((check) => <div key={check.id} className={s.block}>
      <Row title={check.portion} subline={'Reciting · ' + name(check.member_id)} value={check.rating === null ? <span className={s.chip}>Waiting</span> : recitationRating[check.rating]} />
      {check.rating === null && <p>Listen to {name(check.member_id)} recite this portion, then rate it.</p>}
      {check.rating === null && openIn(check.portion)}
      {check.feedback && <p>{check.feedback}</p>}
      {check.rating === null && <QuranForm button="Save recitation rating" save={(data) => save('complete_quran_check', {
        p_check: check.id, p_rating: Number(readForm(data, 'rating')), p_feedback: readForm(data, 'feedback'),
      })}>
        <Field label="Recitation rating" help="Choose Strong if it passes. If they need more revision, choose Manageable or Poor.">
          {(id) => <select name="rating" id={id} required defaultValue="">
            <option value="" disabled>Choose a rating</option>
            <option value="3">Strong</option><option value="2">Manageable</option><option value="1">Poor</option>
          </select>}
        </Field>
        <Field label="Feedback (optional)" help="Give one practical thing to work on. Only the member and you can see this.">
          {(id) => <textarea id={id} name="feedback" maxLength={500} />}
        </Field>
      </QuranForm>}
    </div>)}
    {admin && members.length > 1 && <details className={s.details}>
      <summary>Assign a recitation</summary>
      <QuranForm button="Assign recitation" save={(data) => save('assign_quran_check', {
        p_circle: circle.id, p_member: readForm(data, 'member'), p_checker: readForm(data, 'checker'), p_portion: readForm(data, 'portion'),
      })}>
        <MemberPicker members={members} field="member" label="Member reciting" help="Choose the member who's preparing the portion." />
        <MemberPicker members={checkers} field="checker" label="Checker" help="Choose a different member who can rate the recitation." />
        <Field label="Portion to recite" help="Enter the surah and the ayat for this recitation.">
          {(id) => <input id={id} name="portion" required maxLength={120} />}
        </Field>
      </QuranForm>
    </details>}
  </>;
}
