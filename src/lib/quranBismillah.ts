// QURAN-TEXT-OUT (Reviewer, #830 27 Dec 15:00): the Qur'an page's basmalah comes from the Qur'an Worker, never written in the
// app. The one the reader last received is shown at once; with none remembered, its place is kept, page 2 (which opens with
// one) is asked for, and it's remembered and shown when it comes. Offline on a new phone the place stays empty.
import { useEffect, useState } from 'react';
import { lastBismillah, pageBismillah, readerContent, rememberBismillah, type MushafPage } from './quranReader';

export function useBismillah(load: typeof readerContent = readerContent): string | null {
  const [text, setText] = useState<string | null>(lastBismillah);
  useEffect(() => {
    if (text) return;
    const stop = new AbortController();
    load<MushafPage>('/v1/mushaf/2', stop.signal).then((page) => {
      rememberBismillah(page);
      const found = pageBismillah(page);
      if (found && !stop.signal.aborted) setText(found);
    }, () => undefined);
    return () => stop.abort();
  }, [text, load]);
  return text;
}
