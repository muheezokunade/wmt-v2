import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { LoadError, Button, FieldError, ScreenSkeleton, SubHeader } from '../../components/ui';
import {
  EVENT_PHOTOS, adminEventsKey, checkEventDraft, draftFromEvent, emptyEventDraft, eventWhen, eventsKey, feedbackCsv, registrationsCsv,
  saveEvent, searchRegistrations, setEvent, slugify, useAdminEvents, useEventFeedback, useEventRegistrations, FEEDBACK_WMT,
  type AdminEventRow, type DraftField, type EventDraft, type EventFeedback, type EventFeedbackRow, type EventRegistrations, type PublicEvent,
} from '../../lib/events';
import a from './Admin.module.css';
import s from './Events.module.css';

/**
 * EVENTS (#27, Reviewer 20 Dec): Admin › Events. Owners and admins, after the second sign-in step (the admin gate and
 * every RPC ask), list events, create and edit them, publish or unpublish, close an event that's over (it leaves the
 * home page and the next open event takes its place), and see, search and export who registered.
 */

export type EventsActions = {
  save: (key: string, draft: EventDraft) => Promise<void>;
  set: (key: string, change: { published?: boolean; status?: PublicEvent['status'] }) => Promise<void>;
};

// N-111: each state as a short chip in words, not caps codes.
const STATUS: Record<PublicEvent['status'], string> = { draft: 'Draft', open: 'Taking sign-ups', closed: 'Sign-ups closed', past: 'Over' };
const errorText = (cause: unknown) => (cause instanceof Error && cause.message === 'invalid_event'
  ? 'Check the event’s details: something isn’t allowed.' : 'We couldn’t save that. Check your connection and try again.');

function EventCard({ event, actions, onEdit, onRegistrations, onFeedback }: {
  event: AdminEventRow; actions: EventsActions; onEdit: () => void; onRegistrations: () => void; onFeedback: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // N-111: the public page's link, copied for WhatsApp (the full address, as members open it).
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + '/events/' + event.key);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };
  const run = async (change: { published?: boolean; status?: PublicEvent['status'] }) => {
    setBusy(true);
    setError('');
    try { await actions.set(event.key, change); } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  };
  return (
    <li className={s.card}>
      <div className={s.cardHead}>
        <h2 className={s.cardTitle}>{event.title}</h2>
        <span className={s.badges}>
          <span className={`${s.chip} ${event.status === 'open' ? s.chipOn : ''}`}>{STATUS[event.status]}</span>
          <span className={`${s.chip} ${event.published ? s.chipOn : ''}`}>{event.published ? 'Has a public page' : 'Hidden'}</span>
        </span>
      </div>
      <p className={s.cardLine}>{eventWhen(event.starts_at)}</p>
      <p className={s.cardLine}><strong>{event.count}</strong> registered{event.published ? <> · <a className={s.publicPage} href={'/events/' + event.key} aria-label={`View public page: ${event.title}`}>View public page</a>
        {' · '}<button type="button" className={s.copyLink} onClick={() => void copy()} aria-label={`Copy link: ${event.title}`}>Copy link</button></> : ' · No public page until you publish it'}</p>
      {copied === 'yes' && <p role="status" className={s.cardLine}>Link copied.</p>}
      {copied === 'no' && <p role="status" className={s.cardLine} style={{ overflowWrap: 'anywhere' }}>Copy this link: {window.location.origin + '/events/' + event.key}</p>}
      {error && <p role="alert" className={s.error}>{error}</p>}
      <div className={s.cardActions}>
        <Button variant="secondary" onClick={onEdit} disabled={busy}>Edit</Button>
        <Button variant="secondary" onClick={onRegistrations} disabled={busy}>Registrations</Button>
        <Button variant="secondary" onClick={onFeedback} disabled={busy}>Feedback</Button>
      </div>
      {/* N-111: the two that change what people see, quieter and on their own row, each saying what it does. The
          pair is named alike both ways: Close event / Reopen event. */}
      <div className={s.quietActions}>
        <span className={s.quietAction}>
          <button type="button" className={s.textAction} onClick={() => void run({ published: !event.published })} disabled={busy}>
            {event.published ? 'Unpublish' : 'Publish'}
          </button>
          <span className={s.consequence}>{event.published ? 'Takes its public page down' : 'Gives it a public page'}</span>
        </span>
        <span className={s.quietAction}>
          {event.status === 'open'
            ? <button type="button" className={s.textAction} onClick={() => void run({ status: 'closed' })} disabled={busy}>Close event</button>
            : <button type="button" className={s.textAction} onClick={() => void run({ status: 'open' })} disabled={busy}>{event.status === 'draft' ? 'Open sign-ups' : 'Reopen event'}</button>}
          <span className={s.consequence}>{event.status === 'open' ? 'Stops sign-ups and takes it off the home page' : event.status === 'draft' ? 'Starts taking sign-ups' : 'Takes sign-ups again'}</span>
        </span>
      </div>
    </li>
  );
}

function PhotoChoice({ name, value, onChange, legend }: { name: string; value: string; onChange: (v: string) => void; legend: string }) {
  return (
    <fieldset className={s.photos}>
      <legend className={a.label}>{legend}</legend>
      <div className={s.photoGrid}>
        {EVENT_PHOTOS.map((photo) => (
          <label key={photo.name} className={s.photo}>
            <input type="radio" name={name} value={photo.name} checked={value === photo.name} onChange={() => onChange(photo.name)} />
            <img src={'/img/website/' + photo.name + '-1x.webp'} alt="" loading="lazy" />
            <span>{photo.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function EventEditor({ initial, isNew, onSave, onCancel }: {
  initial: EventDraft; isNew: boolean; onSave: (key: string, draft: EventDraft) => Promise<void>; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [keyTouched, setKeyTouched] = useState(!isNew);
  const [problems, setProblems] = useState<Partial<Record<DraftField, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const field = (id: DraftField, label: string, input: ReactNode, help?: string) => (
    <div className={s.field}>
      <label className={a.label} htmlFor={'event-' + id}>{label}</label>
      {help && <p className={a.muted} id={'event-' + id + '-help'}>{help}</p>}
      {input}
      <FieldError id={'event-' + id + '-error'}>{problems[id]}</FieldError>
    </div>
  );
  const props = (id: DraftField, help?: boolean) => ({
    id: 'event-' + id, className: a.input, 'aria-invalid': problems[id] ? true : undefined,
    'aria-describedby': [help ? 'event-' + id + '-help' : '', problems[id] ? 'event-' + id + '-error' : ''].filter(Boolean).join(' ') || undefined,
  });
  async function save() {
    const found = checkEventDraft(draft, isNew);
    setProblems(found);
    const first = (['key', 'title', 'startsAt', 'endsAt', 'meetLink', 'whatsappLink', 'recordingLink'] as DraftField[]).find((f) => found[f]);
    if (first) document.getElementById('event-' + first)?.focus();
    if (Object.keys(found).length) return;
    setBusy(true);
    setError('');
    try { await onSave(draft.key, draft); } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  }
  return (
    <form className={a.body} onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate aria-label={isNew ? 'New event' : 'Edit event'}>
      {field('title', 'Title', <input {...props('title')} value={draft.title} maxLength={80}
        onChange={(e) => set({ title: e.target.value, ...(keyTouched ? {} : { key: slugify(e.target.value) }) })} />)}
      {isNew && field('key', 'Web address', <input {...props('key', true)} value={draft.key} maxLength={60}
        onChange={(e) => { setKeyTouched(true); set({ key: e.target.value.toLowerCase() }); }} />,
        'The end of the event’s link: /events/' + (draft.key || 'pre-ramadan-2027') + '. It can’t change once saved.')}
      <div className={s.field}>
        <label className={a.label} htmlFor="event-subline">One line under the title</label>
        <input id="event-subline" className={a.input} value={draft.subline} maxLength={140}
          placeholder="Wednesday 30 December · 8:30pm WAT. Online and free." onChange={(e) => set({ subline: e.target.value })} />
      </div>
      <div className={s.field}>
        <label className={a.label} htmlFor="event-description">What happens</label>
        <p className={a.muted}>Short paragraphs, with an empty line between them. Shown above the form.</p>
        <textarea id="event-description" className={a.textarea} rows={5} maxLength={4000} value={draft.description}
          onChange={(e) => set({ description: e.target.value })} />
      </div>
      <div className={a.row2}>
        {field('startsAt', 'Starts (Lagos time)', <input {...props('startsAt')} type="datetime-local" value={draft.startsAt}
          onChange={(e) => set({ startsAt: e.target.value })} />)}
        {field('endsAt', 'Ends (Lagos time)', <input {...props('endsAt')} type="datetime-local" value={draft.endsAt}
          onChange={(e) => set({ endsAt: e.target.value })} />)}
      </div>
      {field('meetLink', 'Meeting link', <input {...props('meetLink', true)} type="url" inputMode="url" value={draft.meetLink}
        placeholder="https://meet.google.com/…" onChange={(e) => set({ meetLink: e.target.value })} />,
        'Shown only to people who have registered, and in their calendar.')}
      {field('whatsappLink', 'WhatsApp group link', <input {...props('whatsappLink', true)} type="url" inputMode="url" value={draft.whatsappLink}
        placeholder="https://chat.whatsapp.com/…" onChange={(e) => set({ whatsappLink: e.target.value })} />,
        'Shown only after registering.')}
      {field('recordingLink', 'Recording link', <input {...props('recordingLink', true)} type="url" inputMode="url" value={draft.recordingLink}
        placeholder="https://youtu.be/…" onChange={(e) => set({ recordingLink: e.target.value })} />,
        'The YouTube video. People see it after they send their feedback.')}
      <PhotoChoice name="hero" legend="Main photo" value={draft.heroImage} onChange={(heroImage) => set({ heroImage })} />
      <fieldset className={s.scenes}>
        <legend className={a.label}>More scenes (optional, up to 3)</legend>
        <p className={a.muted}>Each is a photo with a title and one line, after the first scene.</p>
        {draft.scenes.map((scene, i) => (
          <div key={i} className={s.scene}>
            <label className={a.label} htmlFor={'scene-title-' + i}>Scene {i + 2} title</label>
            <input id={'scene-title-' + i} className={a.input} value={scene.title} maxLength={80}
              onChange={(e) => set({ scenes: draft.scenes.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
            <label className={a.label} htmlFor={'scene-text-' + i}>Scene {i + 2} line</label>
            <input id={'scene-text-' + i} className={a.input} value={scene.text} maxLength={200}
              onChange={(e) => set({ scenes: draft.scenes.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            <label className={a.label} htmlFor={'scene-image-' + i}>Scene {i + 2} photo</label>
            <select id={'scene-image-' + i} className={a.select} value={scene.image}
              onChange={(e) => set({ scenes: draft.scenes.map((x, j) => (j === i ? { ...x, image: e.target.value } : x)) })}>
              {EVENT_PHOTOS.map((photo) => <option key={photo.name} value={photo.name}>{photo.label}</option>)}
            </select>
            <Button variant="secondary" onClick={() => set({ scenes: draft.scenes.filter((_, j) => j !== i) })}>Remove scene {i + 2}</Button>
          </div>
        ))}
        <FieldError id="event-scenes-error">{problems.scenes}</FieldError>
        {draft.scenes.length < 3 && (
          <Button variant="secondary" onClick={() => set({ scenes: [...draft.scenes, { title: '', text: '', image: draft.heroImage }] })}>Add a scene</Button>
        )}
      </fieldset>
      {error && <p role="alert" className={s.error}>{error}</p>}
      <div className={s.formActions}>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Save as draft' : 'Save changes'}</Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
      {isNew && <p className={a.muted}>A new event stays hidden until you publish it.</p>}
    </form>
  );
}

/** OWNER-ONLY (800000): who registered, with their email and number, is the owner's. An admin sees how many. */
export function RegistrationsPanel({ title, data, onExport, owner = true }: { title: string; data: EventRegistrations; onExport: () => void; owner?: boolean }) {
  const [query, setQuery] = useState('');
  const rows = searchRegistrations(data.registrations, query);
  return (
    <div className={a.body}>
      <h2 className={s.h2}>{title}</h2>
      <p className={s.count} aria-live="polite"><strong>{data.count}</strong> {data.count === 1 ? 'person has' : 'people have'} registered</p>
      {owner && (
        <div className={s.tools}>
          <label className={s.search}>
            <span>Search</span>
            <input type="search" className={a.input} value={query} placeholder="Name, email or WhatsApp" onChange={(e) => setQuery(e.target.value)} />
          </label>
          <Button variant="secondary" disabled={data.count === 0} onClick={onExport}>Export CSV</Button>
        </div>
      )}
      {data.count === 0 && <p className={a.empty}>No one has registered yet.</p>}
      {!owner && data.count > 0 && <p className={a.muted}>Who registered, with their email and WhatsApp number, is for the owner.</p>}
      {owner && data.count > 0 && rows.length === 0 && <p className={a.empty}>No one matches “{query.trim()}”.</p>}
      {rows.length > 0 && (
        <ul className={s.list} aria-label="Registrations">
          {rows.map((r) => (
            <li key={r.email}>
              <span className={s.name}>{r.first_name}</span>
              <span className={s.line}>{r.email} · {r.whatsapp}</span>
              <span className={s.line}>
                {[r.reminder_ok && 'Reminders', r.contact_ok && 'Future events'].filter(Boolean).join(' · ') || 'No ticks'}
                {r.source === 'import' ? ' · from the old page' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** EVENT-RECORDING: what people said before watching. The counts are for owners and admins; who said what is the owner's. */
export function FeedbackPanel({ title, data, onExport, owner = true }: { title: string; data: EventFeedback; onExport: () => void; owner?: boolean }) {
  const counts: [string, number][] = [
    ...([4, 3, 2, 1] as const).map((n): [string, number] => [`Rated it ${n} of 4`, data.ratings[n]]),
    ['Weren’t there', data.not_there],
  ];
  return (
    <div className={a.body}>
      <h2 className={s.h2}>{title}</h2>
      <p className={s.count}><strong>{data.count}</strong> {data.count === 1 ? 'person has' : 'people have'} sent feedback</p>
      {data.count === 0 ? <p className={a.empty}>No one has sent feedback yet.</p> : (
        <>
          <div className={s.tallies}>
            <Tally name="The event" rows={counts} />
            <Tally name="WMT 2027" rows={(['in', 'want', 'not_now'] as const).map((k) => [FEEDBACK_WMT[k], data.wmt[k]])} />
          </div>
          {owner ? <Button variant="secondary" onClick={onExport}>Export CSV</Button>
            : <p className={a.muted}>Who sent it, and what they wrote, is for the owner.</p>}
        </>
      )}
      {data.feedback.length > 0 && (
        <ul className={s.list} aria-label="Feedback">{data.feedback.map((f) => <Answer key={f.email} f={f} />)}</ul>
      )}
    </div>
  );
}

function Tally({ name, rows }: { name: string; rows: [string, number][] }) {
  return (
    <section className={s.tally} aria-label={name}>
      <h3>{name}</h3>
      <dl>{rows.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
    </section>
  );
}

function Answer({ f }: { f: EventFeedbackRow }) {
  return (
    <li>
      <span className={s.name}>{f.first_name}</span>
      <span className={s.line}>{f.email}</span>
      <span className={s.line}>{f.rating === null ? 'Wasn’t there' : `Rated it ${f.rating} of 4`} · {FEEDBACK_WMT[f.wmt]}</span>
      {f.takeaway && <p className={s.said}><strong>Takeaway:</strong> {f.takeaway}</p>}
      {f.better && <p className={s.said}><strong>What would be better:</strong> {f.better}</p>}
    </li>
  );
}

function download(name: string, csv: string) {
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'wmt-' + name + '-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type View = { kind: 'list' } | { kind: 'new' } | { kind: 'edit'; key: string } | { kind: 'registrations'; key: string } | { kind: 'feedback'; key: string };

/** The whole screen, also used by tests and the /dev preview. */
export function EventsAdmin({ events, actions, registrations, feedback }: {
  events: AdminEventRow[]; actions: EventsActions; registrations: (event: AdminEventRow) => ReactNode;
  feedback: (event: AdminEventRow) => ReactNode;
}) {
  const [view, setView] = useState<View>({ kind: 'list' });
  const back = () => setView({ kind: 'list' });
  const current = 'key' in view ? events.find((e) => e.key === view.key) : undefined;
  if (view.kind === 'new' || (view.kind === 'edit' && current)) {
    return (
      <>
        <SubHeader title={view.kind === 'new' ? 'New event' : 'Edit event'} subline={current?.title ?? 'Saved as a draft'} onBack={back} />
        <EventEditor initial={current ? draftFromEvent(current) : emptyEventDraft} isNew={view.kind === 'new'} onCancel={back}
          onSave={async (key, draft) => { await actions.save(key, draft); back(); }} />
      </>
    );
  }
  if (view.kind === 'registrations' && current) {
    return (
      <>
        <SubHeader title="Registrations" subline={current.title} onBack={back} />
        {registrations(current)}
      </>
    );
  }
  if (view.kind === 'feedback' && current) {
    return (
      <>
        <SubHeader title="Feedback" subline={current.title} onBack={back} />
        {feedback(current)}
      </>
    );
  }
  return (
    <>
      <SubHeader title="Events" subline="Set up events and see who registered" backTo="/you" />
      <div className={a.body}>
        <div className={s.top}>
          <p className={a.muted}>The home page shows the next published, open event. Close one when it’s over and the next takes its place.</p>
          <Button onClick={() => setView({ kind: 'new' })}>New event</Button>
        </div>
        {events.length === 0 && <p className={a.empty}>No events yet.</p>}
        <ul className={s.cards} aria-label="Events">
          {events.map((event) => (
            <EventCard key={event.key} event={event} actions={actions}
              onEdit={() => setView({ kind: 'edit', key: event.key })}
              onRegistrations={() => setView({ kind: 'registrations', key: event.key })}
              onFeedback={() => setView({ kind: 'feedback', key: event.key })} />
          ))}
        </ul>
      </div>
    </>
  );
}

function LiveRegistrations({ event }: { event: AdminEventRow }) {
  const owner = useSpace().role === 'owner';
  const list = useEventRegistrations(event.key, true);
  if (list.isPending) return <ScreenSkeleton label="Loading registrations" hero={false} rows={4} />;
  if (list.isError) return <div className={a.body}><LoadError what="the registrations" reads={[list]} /></div>;
  return <RegistrationsPanel title={event.title} data={list.data} onExport={() => download(event.key, registrationsCsv(list.data.registrations))} owner={owner} />;
}

function LiveFeedback({ event }: { event: AdminEventRow }) {
  const owner = useSpace().role === 'owner';
  const list = useEventFeedback(event.key);
  if (list.isPending) return <ScreenSkeleton label="Loading feedback" hero={false} rows={4} />;
  if (list.isError) return <div className={a.body}><LoadError what="the feedback" reads={[list]} /></div>;
  return <FeedbackPanel title={event.title} data={list.data} onExport={() => download(event.key + '-feedback', feedbackCsv(list.data.feedback))} owner={owner} />;
}

/** /admin/events */
export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const isAdmin = space.role === 'owner' || space.role === 'admin';
  const list = useAdminEvents(isAdmin);
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: adminEventsKey });
    await queryClient.invalidateQueries({ queryKey: eventsKey });
  };
  const actions: EventsActions = {
    save: async (key, draft) => { await saveEvent(key, draft); await refresh(); },
    set: async (key, change) => { await setEvent(key, change); await refresh(); },
  };
  if (!isAdmin) return <><SubHeader title="Events" backTo="/you" /><div className={a.body}><p className={a.empty}>Only the group’s owner and admins see this.</p></div></>;
  if (list.isPending) return <><SubHeader title="Events" backTo="/you" /><ScreenSkeleton label="Loading events" hero={false} rows={3} /></>;
  if (list.isError) {
    return (
      <><SubHeader title="Events" backTo="/you" />
        <div className={a.body}>
          <LoadError what="the events" reads={[list]} />
        </div>
      </>
    );
  }
  return <EventsAdmin events={list.data} actions={actions} registrations={(event) => <LiveRegistrations event={event} />}
    feedback={(event) => <LiveFeedback event={event} />} />;
}
