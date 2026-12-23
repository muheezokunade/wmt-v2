import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronIcon } from './icons';
import s from './Row.module.css';

export type TagKind = 'must' | 'hit' | 'missed' | 'done' | 'soon';
const TAG_WORD: Record<TagKind, string> = { must: 'Must do', hit: 'Hit', missed: 'Missed', done: 'Done', soon: 'Soon' };

/**
 * MUST DO, HIT, MISSED, DONE: the word carries the meaning, colour only supports it (07 A1). Design 1 (Muheez, 22 Dec):
 * MUST DO is a filled pill everywhere it's drawn, so the one thing that fails the day is hard to miss.
 */
export function Tag({ kind, className }: { kind: TagKind; className?: string }) {
  return <span className={`${s.tag} ${s[kind]}${className ? ` ${className}` : ''}`}>{TAG_WORD[kind]}</span>;
}

type RowProps = {
  title: ReactNode;
  subline?: ReactNode;
  /** A value on the right (82%), or a tag. */
  value?: ReactNode;
  tag?: TagKind;
  /** Before the text: a goal ring or a story circle. */
  leading?: ReactNode;
  to?: string;
  onClick?: () => void;
  /** Keep the chevron beside a value (a count or DUE that still opens something). Off by default, as before. */
  chevron?: boolean;
  /** For a row that opens something on the same page: whether it's open, and what it opens. */
  expanded?: boolean;
  controls?: string;
};

/** Title, one subline, value or tag, chevron when it opens something, hairline (07 A3). */
export function Row({ title, subline, value, tag, leading, to, onClick, chevron, expanded, controls }: RowProps) {
  const inner = (
    <>
      {leading}
      <span className={s.body}>
        <span className={s.title}>{title}</span>
        {subline && <span className={s.sub}>{subline}</span>}
      </span>
      {value !== undefined && <span className={s.value}>{value}</span>}
      {tag && <Tag kind={tag} />}
      {(to || onClick) && ((value === undefined && !tag) || chevron) && <ChevronIcon />}
    </>
  );
  if (to) return <Link to={to} className={s.row}>{inner}</Link>;
  if (onClick) return <button type="button" className={s.row} onClick={onClick} aria-expanded={expanded} aria-controls={controls}>{inner}</button>;
  return <div className={`${s.row} ${s.static}`}>{inner}</div>;
}
