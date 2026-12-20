import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BackIcon } from './icons';
import s from './Header.module.css';
import { BuildBadge } from './BuildBadge';

type SubHeaderProps = {
  title: string;
  subline?: string;
  /** Where Back goes; without it, Back goes one step back in history. */
  backTo?: string;
  /** Back as an action instead (a step inside one screen, like leaving an editor). */
  onBack?: () => void;
  /** One optional text action on the right: Mark all read, Delete. */
  action?: { label: string; onClick: () => void };
  /** One optional 44px icon button after it (the reader's settings). */
  iconAction?: { label: string; icon: ReactNode; onClick: () => void };
};

/** Header of a screen one tap behind a tab (07 A3). */
export function SubHeader({ title, subline, backTo, onBack, action, iconAction }: SubHeaderProps) {
  const navigate = useNavigate();
  return (
    <header className={s.subHeader}>
      <button
        type="button"
        className={s.iconBtn}
        aria-label="Back"
        onClick={() => (onBack ? onBack() : backTo ? navigate(backTo) : navigate(-1))}
      >
        <BackIcon />
      </button>
      <div className={s.subBody}>
        <div className={s.titleRow}>
          <h1 className={s.subTitle}>{title}</h1>
          <BuildBadge />
        </div>
        {subline && <p className={s.subSub}>{subline}</p>}
      </div>
      {action && (
        <button type="button" className={s.textAction} onClick={action.onClick}>
          {action.label}
        </button>
      )}
      {iconAction && (
        <button type="button" className={s.iconBtn} aria-label={iconAction.label} onClick={iconAction.onClick}>
          {iconAction.icon}
        </button>
      )}
    </header>
  );
}
