/** EVENTS: "Wednesday 30 December · 8:30pm WAT", the time where WMT is, which is how members read event times. */
export function eventWhen(startsAt: string) {
  const at = new Date(startsAt);
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' }).format(at);
  const time = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' })
    .format(at).replace(/\s/g, '').replace(':00', '').toLowerCase();
  return `${day} · ${time} WAT`;
}
