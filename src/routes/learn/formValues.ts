export const value = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

export function scheduleArgs(data: FormData) {
  const days = data.getAll('weekday').map(Number);
  return {
    p_frequency: days.length,
    p_weekdays: days,
    p_target_minutes: Number(value(data, 'target')),
    p_due_time: value(data, 'due'),
  };
}

/** What to tell the member when a course or its study days weren't saved. */
export function saveProblem(error: unknown) {
  const message = (error as { message?: string } | null)?.message;
  return message === 'choose_matching_study_days' ? 'Choose at least one study day.'
    : message === 'invalid_course_lessons' ? 'Use lesson dates on or after the course start.'
      : 'We couldn’t save that. Check your connection and try again.';
}
