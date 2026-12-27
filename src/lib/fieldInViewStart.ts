/**
 * FIELD-IN-VIEW (split, Reviewer #830 24 Dec 17:11): the keeper (fieldInView.ts) loads on the first Tab or the first typing in a
 * box, so it isn't in Today's first download. The field that got the focus on that Tab, or the box being typed in, is kept clear
 * as soon as it has loaded.
 */
const NOT_TYPED = new Set(['file', 'checkbox', 'radio', 'range', 'color', 'button', 'submit', 'reset', 'image', 'hidden']);
/** A box someone types in: a text field, a text area, or something editable. */
export const typedIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !NOT_TYPED.has(target.type)) || (target instanceof HTMLElement && target.isContentEditable === true);

export function startFieldsInView(): void {
  let started = false;
  const start = (e: Event) => {
    if (started) return;
    const tab = e.type === 'keydown' && (e as KeyboardEvent).key === 'Tab';
    // Typing only: choosing a photo, a box or a slider fires `input` too, and nothing needs keeping clear then (the share
    // sheet's photo stays on the phone with no request at all: e2e/share-cards.spec.ts).
    if (!tab && (e.type !== 'input' || !typedIn(e.target))) return;
    started = true;
    document.removeEventListener('keydown', start, true);
    document.removeEventListener('input', start, true);
    void import('./fieldInView').then(({ keepFieldsInView, keepClearNow }) => {
      keepFieldsInView(tab);
      // The browser has moved the focus (or added the line) by now: after its own scroll, move it clear.
      requestAnimationFrame(() => keepClearNow(!tab));
    }, () => { started = false; });
  };
  document.addEventListener('keydown', start, true);
  document.addEventListener('input', start, true);
}
