/** "23:00:00" as "11pm", "21:30:00" as "9:30pm". Its own file so the membership words (on Today's path) can use it. */
export function clockLabel(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
