import { useState, type ReactNode } from 'react';
import { Button, Sheet, Failure } from '../../components/ui';
import type { HideWhat, HideDo } from '../../lib/community';
import s from './Feed.module.css';

const NOUN: Record<HideWhat, string> = { post: 'post', comment: 'comment', family: 'message' };
export const hideWords = (what: HideWhat) => `Hide ${NOUN[what]}`;

/** Puts what was just hidden back in its place, so its Undo stays there after the list is read again. */
export function keepPlaces<T extends { id: string }>(list: T[], gone: Array<{ item: T; after: string | null }>): T[] {
  const rows = [...list];
  for (const { item, after } of gone) {
    if (rows.some((row) => row.id === item.id)) continue;
    rows.splice(after === null ? 0 : rows.findIndex((row) => row.id === after) + 1, 0, item);
  }
  return rows;
}

/**
 * HIDE: an owner, admin or moderator takes down a post, a comment or a family message. It asks first, then says so in its
 * place with Undo. The server decides who may (moderate_message).
 */
export function useHiding<T extends { id: string }>(what: HideWhat, list: T[], act: (id: string, act: HideDo) => Promise<void>) {
  const [gone, setGone] = useState<Array<{ item: T; after: string | null }>>([]);
  const [asking, setAsking] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id: string; words: string } | null>(null);
  const rows = keepPlaces(list, gone);

  async function run(item: T, next: HideDo) {
    setBusy(true);
    setError(null);
    try {
      const after = rows[rows.findIndex((row) => row.id === item.id) - 1]?.id ?? null;
      await act(item.id, next);
      setGone((before) => next === 'hide' ? [...before.filter((g) => g.item.id !== item.id), { item, after }] : before.filter((g) => g.item.id !== item.id));
      setAsking(null);
    } catch (e) {
      setError({ id: item.id, words: e instanceof Error && e.message === 'deleted_by_author' ? `Its author has deleted this ${NOUN[what]}, so there’s nothing to hide or show.`
        : e instanceof Error && e.message === 'moderator_required'
        ? 'This needs your second sign-in step. Open Admin tools from You, then try again.'
        : next === 'hide' ? `Couldn’t hide this ${NOUN[what]}. Try again.` : 'Couldn’t undo that. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  /** "Comment hidden. Undo", where it was; null when this one wasn't just hidden. */
  function undo(id: string): ReactNode {
    const item = gone.find((g) => g.item.id === id)?.item;
    if (!item) return null;
    return (
      <div className={s.gone}>
        <p role="status">{NOUN[what][0]!.toUpperCase() + NOUN[what].slice(1)} hidden.</p>
        <Button variant="secondary" disabled={busy} onClick={() => void run(item, 'show')}>Undo</Button>
        {error?.id === id && <Failure>{error.words}</Failure>}
      </div>
    );
  }

  const sheet = asking && (
    <Sheet title={`Hide this ${NOUN[what]}?`} closeLabel="Keep it" onClose={() => { setAsking(null); setError(null); }}>
      <p className={s.ask}>Nobody else will see it. Whoever wrote it still will, and is told an admin has hidden it. You can undo this.</p>
      {error?.id === asking.id && <Failure>{error.words}</Failure>}
      <Button block disabled={busy} onClick={() => void run(asking, 'hide')}>{hideWords(what)}</Button>
    </Sheet>
  );
  return { rows, ask: setAsking, undo, sheet };
}

export const HIDDEN_WORDS = 'An admin has hidden this. Other members can’t see it.';
