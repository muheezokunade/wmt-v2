import { useState } from 'react';
import { lastBismillah } from '../../lib/quranReader';
import './quranFont.css';
import s from './Reader.module.css';

/** The isti'adha is a du'a, not an ayah, so it is written here; the Bismillah is only ever the API's own text. */
const ISTIADHA = 'أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيْطَٰنِ ٱلرَّجِيمِ';

/** G-15d: what the reader shows while it opens, in place of grey bars. */
export function ReaderOpening({ label }: { label: string }) {
  const [bismillah] = useState(lastBismillah);
  return <div className={s.opening} data-opening="">
    <p className={s.openingIstiadha} lang="ar" dir="rtl">{ISTIADHA}</p>
    {bismillah && <p className={s.openingBismillah} lang="ar" dir="rtl" data-kind="bismillah">{bismillah}</p>}
    <p className={s.openingStatus} role="status">{label}</p>
  </div>;
}
