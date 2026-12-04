export const value = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

export function scheduleArgs(data: FormData) {
  return {
    p_frequency: Number(value(data, 'frequency')),
    p_weekdays: data.getAll('weekday').map(Number),
    p_target_minutes: Number(value(data, 'target')),
    p_due_time: value(data, 'due'),
  };
}

