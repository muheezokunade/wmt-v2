/**
 * P-09 (UX audit): a daily target under an action's name says nothing new when the name already holds it: "Drink 2 litres
 * of water" over "2L", "Read 10 pages" over "10 pages a day", "30-minute walk" over "30 mins". Every word of the target,
 * with units read alike and "a day" left out, is already in the name.
 */
const UNIT: Record<string, string> = {
  l: 'litre', ltr: 'litre', litre: 'litre', litres: 'litre', liter: 'litre', liters: 'litre',
  ml: 'ml', min: 'min', mins: 'min', minute: 'min', minutes: 'min', hr: 'hour', hrs: 'hour', hour: 'hour', hours: 'hour',
  pg: 'page', pgs: 'page', page: 'page', pages: 'page', time: 'time', times: 'time', x: 'time', rep: 'rep', reps: 'rep',
  step: 'step', steps: 'step', km: 'km', k: 'thousand', glass: 'glass', glasses: 'glass', cup: 'cup', cups: 'cup',
};
const DAILY = /\b(per|a|each|every)\s+day\b|\bdaily\b|\/\s*day\b|\btoday\b/g;

function words(text: string): string[] {
  return text.toLowerCase().replace(DAILY, ' ')
    .replace(/(\d)[,](\d{3})/g, '$1$2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .split(/[^a-z0-9.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean)
    .map((w) => UNIT[w] ?? w);
}

export function repeatsTitle(title: string, target: string): boolean {
  const have = new Set(words(title));
  const say = words(target);
  return say.length > 0 && say.every((w) => have.has(w));
}
