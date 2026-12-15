// Synthetic app source for the F-13 contract reader's tests. Not part of the app.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stand-in client for the parser, never run
declare const supabase: () => any;
declare const x: unknown;
export async function sample() {
  await supabase().rpc('join_space', { p_code: 'abc' });
  await supabase().rpc('set_task_done', { p_task: x, p_day: x, p_done: true });
  await supabase().rpc('my_day');
  await supabase().from('goals').select('id, title, owner:profiles(first_name), why::text').eq('space_id', x).order('position');
  await supabase().from('tasks').insert({ title: 'a', goal_id: x }).select('id');
  await supabase().from('profiles').update({ first_name: 'b' }).eq('id', x);
  await supabase().storage.from('voice-notes').upload('a', x);
  return Array.from('abc');
}
