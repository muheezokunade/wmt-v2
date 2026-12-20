/** EVENTS: "Wednesday 30 December · 8:30pm WAT", the time where WMT is, which is how members read event times. */
export function eventWhen(startsAt: string) {
  const at = new Date(startsAt);
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' }).format(at);
  const time = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' })
    .format(at).replace(/\s/g, '').replace(':00', '').toLowerCase();
  return `${day} · ${time} WAT`;
}

/** EVENTS-DESIGN: where else members join from, at the start: "7:30pm London · 10:30pm Riyadh · …". */
const ELSEWHERE: Array<[string, string]> = [['London', 'Europe/London'], ['Riyadh', 'Asia/Riyadh'], ['Dubai', 'Asia/Dubai'], ['New York', 'America/New_York']];
export function timesElsewhere(startsAt: string) {
  const at = new Date(startsAt);
  return ELSEWHERE.map(([place, timeZone]) => new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone })
    .format(at).replace(/\s/g, '').replace(':00', '').toLowerCase() + ' ' + place).join(' · ');
}

/** "the 30th": the event's day of the month where WMT is. */
export function dayOfMonth(startsAt: string) {
  const day = Number(new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date(startsAt)));
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th';
  return `the ${day}${suffix}`;
}
