import s from './Button.module.css';

export type Variant = 'primary' | 'secondary' | 'soft';

/** The classes of a button, for a control that draws its own <button> (HoldButton). */
export const buttonClass = (variant: Variant = 'primary', block?: boolean, className?: string) =>
  [s.btn, s[variant], block ? s.block : '', className].filter(Boolean).join(' ');
