/** CARD-NO-PHOTO: a ready-made look for a share card with no photo. */
export type CardStyle = {
  id: string;
  /** One word, under its round button. */
  name: string;
  /** The CSS background of its round button. */
  swatch: string;
};

const LAST = 'wmt.card-style';

/** The style picked last on this phone, or the first one. Null when there are none to pick from. */
export function lastStyle(styles: readonly CardStyle[]): string | null {
  let last: string | null = null;
  try { last = window.localStorage.getItem(LAST); } catch { /* not kept: the first one */ }
  return (styles.find((x) => x.id === last) ?? styles[0])?.id ?? null;
}
export function rememberStyle(id: string): void {
  try { window.localStorage.setItem(LAST, id); } catch { /* the choice still counts while the sheet is open */ }
}
