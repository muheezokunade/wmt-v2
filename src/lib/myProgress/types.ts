// MY-PROGRESS (Reviewer, #830 27 Dec 12:48): the monthly report. This is the shape `public.my_progress(p_month)` returns
// (Claude 4, #830 13:02, with the Reviewer's 13:03 changes and Claude 5's 13:25 answer): rows, never sentences. Everything the
// pages say is worked out on the phone by findings.ts, so the rules live in one place.

export type DayStatus = 'perfect' | 'met' | 'missed' | 'out' | 'before';
export type Area = 'faith' | 'health' | 'learning' | 'work';

export type ProgressAct = {
  /** A prayer's name ('Fajr') or a goal action's id. */
  k: string;
  prayer: boolean;
  must: boolean;
  done: boolean;
  /** Hours from the start of that day in the member's time zone (6.25 = 6:15am; past midnight before the lock is 24.5). Null when
   *  there's no real time to give, never made up. */
  at: number | null;
};

export type ProgressDay = {
  /** Day of the month, 1 to 31. */
  d: number;
  /** 0 = Monday. */
  wd: number;
  status: DayStatus;
  /** Null for out and before. */
  pct: number | null;
  acts: ProgressAct[];
};

export type ProgressGoal = {
  id: string;
  title: string;
  area: Area | null;
  /** Weekdays it's on, 0 = Monday. */
  on: number[];
  per: number | null;
  unit: string | null;
  /** The same action's % in [two months before, last month], oldest first; null where it didn't exist. */
  before: [number | null, number | null];
};

export type MyProgressRows = {
  /** First of the month, '2027-01-01'. */
  month: string;
  first_month: boolean;
  name: string | null;
  /** First of the month they joined. */
  joined: string;
  /** Closed days only: no day after yesterday. */
  days: ProgressDay[];
  goals: ProgressGoal[];
  /** [] where the Space has no built-in salah. */
  prayers: string[];
  /** Each month since the first, before this one: [first of the month, % of days that counted]. */
  months: Array<[string, number]>;
  prev_counted: number | null;
  /** PRAYERS-APART (#977, Claude 4): the group's start date, when set. From it a day's % is the member's own actions and the
   *  five prayers stand on their own, so no month before it is compared with one after it (prev_counted is then null). */
  apart_from?: string | null;
  since: { counted: number; best: number; pages: number };
  /** [belt, first of the month it was earned]. */
  belts: Array<[string, string]>;
  review: { worked: string | null; change: string | null } | null;
  /** Pages logged each day, one number per day of the month. */
  quran: number[];
  khatm_page: number | null;
};
