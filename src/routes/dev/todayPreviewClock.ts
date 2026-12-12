// D-19: the date and clock /dev/today shows, so Friday and Ramadan nights can be checked on any day.

/** 1 Ramadan and the last day of Ramadan, as private.ramadan_periods has them (D-19). */
const RAMADAN: Array<[string, string]> = [
  ['2027-02-08', '2027-03-08'], ['2028-01-28', '2028-02-25'], ['2029-01-16', '2029-02-13'],
  ['2030-01-05', '2030-02-03'], ['2030-12-26', '2031-01-23'],
];
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** Taraweeh is prayed from the evening before 1 Ramadan to the evening before the last day (taraweeh_night). */
export const taraweehNight = (day: string) => RAMADAN.some(([start, end]) => day >= shift(start, -1) && day <= shift(end, -1));

/** D-19: ?date=YYYY-MM-DD (else today) and ?at=HH:MM on a Lagos clock (else now; 21:30 on a Ramadan night). */
export function previewClock(search: string, realNow = Date.now()): { day: string; now: number; ramadan: boolean } {
  const params = new URLSearchParams(search);
  const asked = params.get('date') ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(`${asked}T12:00:00Z`)) ? asked : new Date(realNow).toISOString().slice(0, 10);
  const ramadan = params.has('ramadan') || taraweehNight(day);
  const at = /^([01]\d|2[0-3]):[0-5]\d$/.test(params.get('at') ?? '') ? params.get('at')! : ramadan && !params.has('locked') ? '21:30' : null;
  const now = at ? Date.parse(`${day}T${at}:00+01:00`) : day === new Date(realNow).toISOString().slice(0, 10) ? realNow : Date.parse(`${day}T12:00:00+01:00`);
  return { day, now, ramadan };
}
