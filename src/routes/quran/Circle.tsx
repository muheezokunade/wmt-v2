import { useState } from 'react';
import { Row } from '../../components/ui';
import { readForm, type CircleDetails, type CircleMember, type QuranCircle, type QuranWrite } from '../../lib/quran';
import { Field, QuranForm, Rating } from './QuranForms';
import s from './Quran.module.css';

export function CircleWeek({ members }: { members: CircleMember[] }) {
  return (
    <ul aria-label="Pages read this week" className={s.circles}>
      {members.map((member) => {
        const name = member.first_name || 'Circle member';
        const initials = name.split(/\s+/).map((word) => word[0]).join('').slice(0, 2).toUpperCase();
        return <li key={member.user_id} className={s.member}>
          <span className={s.memberFace + (member.pages ? ' ' + s.tookPart : '')} aria-label={name} role="img">{initials}</span>
          <span className={s.muted}>{member.pages} {member.pages === 1 ? 'page' : 'pages'}</span>
        </li>;
      })}
    </ul>
  );
}

function MemberPicker({ members, label, help }: { members: CircleMember[]; label: string; help: string }) {
  return <Field label={label} help={help}>
    {(id) => <select id={id} name="person" required defaultValue="">
      <option value="" disabled>Select a member</option>
      {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.first_name || 'Circle member'}</option>)}
    </select>}
  </Field>;
}

export function CircleWorkspace({ circle, details, user, save }: {
  circle: QuranCircle; details: CircleDetails; user: string; save?: QuranWrite;
}) {
  const members = details.members.filter((m) => m.member_status === 'active');
  const others = members.filter((m) => m.user_id !== user);
  const checkers = others.filter((m) => m.member_role !== 'member');
  const admin = circle.role === 'facilitator' || circle.role === 'deputy';
  const me = members.find((m) => m.user_id === user);
  const name = (id: string) => members.find((m) => m.user_id === id)?.first_name || 'Circle member';
  const send: QuranWrite = (action, args) => save!(action, { ...args, p_circle: circle.id });
  return (
    <section className={s.block} aria-label={circle.name}>
      <h3>{circle.name}</h3>
      <CircleWeek members={members} />
      {circle.goal && <>
        <p>{circle.goal}</p>
        <p className={s.muted}>{members.filter((m) => m.goal_done).length} of {members.length} done this week.</p>
        {save && <QuranForm button={me?.goal_done ? 'Undo goal completion' : 'Mark circle goal done'}
          save={() => send('set_quran_circle_goal', { p_done: !me?.goal_done })} />}
      </>}
      <details className={s.details}>
        <summary>Recitation checks</summary>
        {details.checks.map((check) => <div key={check.id} className={s.block}>
          <Row title={check.portion} subline={check.member_id === user ? 'Checker · ' + name(check.checker_id) : 'Reciting · ' + name(check.member_id)}
            value={check.rating === null ? 'Waiting' : check.rating + '/5'} />
          {check.feedback && <p>{check.feedback}</p>}
          {save && check.checker_id === user && circle.role !== 'member' && check.rating === null &&
            <QuranForm button="Save recitation check" save={(data) => save('complete_quran_check', {
              p_check: check.id, p_rating: Number(readForm(data, 'rating')), p_feedback: readForm(data, 'feedback'),
            })}>
              <Rating label="Recitation rating" />
              <Field label="Feedback (optional)" help="Give one practical thing the member can improve. Only you and the member can see this.">
                {(id) => <textarea id={id} name="feedback" maxLength={500} />}
              </Field>
            </QuranForm>}
        </div>)}
        {!details.checks.length && <p className={s.muted}>No checks yet.</p>}
        {save && checkers.length > 0 && <QuranForm button="Request a check" save={(data) => send('request_quran_check', {
          p_checker: readForm(data, 'person'), p_portion: readForm(data, 'portion'),
        })}>
          <MemberPicker members={checkers} label="Recitation checker" help="Choose a facilitator, deputy or checker. They can rate your recitation after hearing it." />
          <Field label="Portion to recite" help="Enter the surah and the ayat you want them to hear.">
            {(id) => <input id={id} name="portion" required maxLength={120} />}
          </Field>
        </QuranForm>}
      </details>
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
        <p>Your private reading and memorisation logs stay with you.</p>
        <QuranForm button="Leave circle" save={() => send('request_quran_circle', { p_join: false })} />
      </details>}
    </section>
  );
}

export function CircleList({ circles, onSelect, save }: { circles: QuranCircle[]; onSelect: (id: string) => void; save: QuranWrite }) {
  const [creating, setCreating] = useState(false);
  return <>
    {circles.length === 0 && <p className={s.muted}>There aren’t any circles in this Space yet.</p>}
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
