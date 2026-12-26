/** FEE-DEADLINE (Reviewer, #830 25 Dec): a deadline always comes with its hour, in the member's zone: "11pm on Wednesday 6 January". */
export function deadlineWords(at: string | number | Date, timeZone = 'Africa/Lagos') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, weekday: 'long', day: 'numeric', month: 'long', timeZone })
    .formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  const hour = `${Number(parts.hour)}${parts.minute === '00' ? '' : `:${parts.minute}`}${String(parts.dayPeriod).toLowerCase().replace(/[^apm]/g, '')}`;
  return `${hour} on ${parts.weekday} ${parts.day} ${parts.month}`;
}
