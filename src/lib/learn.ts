import { useQuery } from '@tanstack/react-query';
import { useSpace } from '../app/space';
import { useAuth } from './auth';
import { supabase } from './supabase';

export type Lesson = { id: string; title: string; study_on: string; position: number; completed_at: string | null };
export type Schedule = { frequency: number; weekdays: number[]; target_minutes: number; due_time: string; effective_on: string };
export type Course = {
  id: string;
  title: string;
  provider: string;
  starts_on: string;
  learn_lessons: Lesson[];
  learn_schedules: Schedule[];
  learn_milestones: { id: string; title: string; due_on: string }[];
  learn_breaks: { starts_on: string; ends_on: string }[];
};
export type StudyDay = { day: string; minutes: number; target_minutes: number; status: 'voluntary' | 'planned' | 'met' | 'below_standard' | 'excused' };

export function courseProgress(course: Course) {
  const lessons = [...course.learn_lessons].sort((a, b) => a.position - b.position);
  const finished = lessons.filter((lesson) => lesson.completed_at).length;
  const percent = lessons.length ? Math.floor(100 * finished / lessons.length) : 0;
  return { lessons, finished, percent, next: lessons.find((lesson) => !lesson.completed_at) };
}

export function courseSchedule(course: Course) {
  return [...course.learn_schedules].sort((a, b) => b.effective_on.localeCompare(a.effective_on))[0];
}

export const courseWeekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const atUtc = (date: string) => Date.parse(date + 'T00:00:00Z');
export const courseWeek = (start: string, day: string) => Math.max(1, Math.floor((atUtc(day) - atUtc(start)) / 604_800_000) + 1);
/**
 * Suggested dates for a new course's lessons: the study days from the start onward, one lesson each.
 * Weekdays are ISO (1 = Mon … 7 = Sun). With no study days chosen yet, every lesson sits on the start.
 */
export function lessonDates(start: string, weekdays: number[], count: number): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(atUtc(start))) return Array(count).fill(start);
  const days = new Set(weekdays.filter((d) => d >= 1 && d <= 7));
  if (days.size === 0) return Array(count).fill(start);
  const out: string[] = [];
  for (let t = atUtc(start); out.length < count; t += 86_400_000) {
    const iso = ((new Date(t).getUTCDay() + 6) % 7) + 1;
    if (days.has(iso)) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}
export const courseDate = (date: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(atUtc(date));

/** The next day the member studies this course: from today or, if later, the day it starts, past any provider break. */
export function nextStudyDay(course: Course, today: string): string | null {
  const days = courseSchedule(course)?.weekdays ?? [];
  return lessonDates(today > course.starts_on ? today : course.starts_on, days, days.length ? 60 : 0).find((day) => !course.learn_breaks.some((b) => day >= b.starts_on && day <= b.ends_on)) ?? null;
}
/** "study day today", "next study day Tue", or with its date once a weekday alone would read as this week. */
export function studyDayLine(day: string, today: string): string {
  if (day === today) return 'study day today';
  const name = courseWeekdays[(new Date(day).getUTCDay() + 6) % 7];
  return `next study day ${name}${atUtc(day) - atUtc(today) >= 7 * 86_400_000 ? ' ' + courseDate(day) : ''}`;
}
/** The course's own page, when the member gave a link for the provider. Web addresses only. */
export function courseLink(provider: string): URL | null {
  if (!/^(https?:\/\/|www\.)\S+$/i.test(provider)) return null;
  try { return new URL(/^www\./i.test(provider) ? 'https://' + provider : provider); } catch { return null; }
}

export function useLearn() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const queryKey = ['learn', space, user] as const;
  const query = useQuery({
    queryKey,
    enabled: !!user,
    queryFn: async () => {
      const [settings, courses, day] = await Promise.all([
        supabase().from('space_settings').select('module_courses').eq('space_id', space).single(),
        supabase().from('learn_courses')
          .select('id,title,provider,starts_on,learn_lessons(id,title,study_on,position,completed_at),learn_schedules(frequency,weekdays,target_minutes,due_time,effective_on),learn_milestones(id,title,due_on),learn_breaks(starts_on,ends_on)')
          .eq('space_id', space).order('created_at'),
        supabase().rpc('learn_today', { p_space: space }),
      ]);
      if (settings.error) throw settings.error;
      if (!settings.data.module_courses) return { enabled: false, courses: [], today: '' };
      if (courses.error) throw courses.error;
      if (day.error) throw day.error;
      return { enabled: true, courses: courses.data as Course[], today: day.data as string };
    },
  });
  return { ...query, queryKey, space };
}

export async function learnWrite(action: string, args: Record<string, unknown>) {
  const { error, data } = await supabase().rpc(action, args);
  if (error) throw error;
  return data;
}

export async function readStudyPlan(id: string): Promise<StudyDay[]> {
  const { error, data } = await supabase().rpc('learn_plan', { p_course: id });
  if (error) throw error;
  return data as StudyDay[];
}
