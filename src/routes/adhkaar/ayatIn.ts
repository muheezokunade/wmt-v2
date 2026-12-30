import { entriesOf, type AdhkaarSet } from '../../lib/adhkaar';

const SETS: AdhkaarSet[] = ['morning', 'evening', 'salah', 'everyday'];
/** Every ayah the shown adhkaar need, each once. */
export const ayatIn = (live?: boolean): string[] => [...new Set(SETS.flatMap((set) => entriesOf(set, live)).flatMap((entry) => entry.ayat ?? []))];
