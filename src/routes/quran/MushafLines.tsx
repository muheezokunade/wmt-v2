import { Fragment, type ReactNode } from 'react';
import type { MushafPage } from '../../lib/quranReader';
import s from './Reader.module.css';

export function MushafLines({ data, renderLine }: {
  data: MushafPage;
  renderLine: (words: NonNullable<MushafPage['lines']>[number]) => ReactNode;
}) {
  const lines = data.lines ?? [];
  const headingsAt = (index: number) => data.headings?.filter((heading) => heading.before === index).map((heading) =>
    <div key={heading.kind} className={s.printHeading} data-kind={heading.kind}>{heading.text}</div>);
  return <div className={s.printed}>
    {lines.map((words, index) => <Fragment key={index}>
      {headingsAt(index)}
      {renderLine(words)}
    </Fragment>)}
    {headingsAt(lines.length)}
  </div>;
}
