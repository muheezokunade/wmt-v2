import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { useMotion } from '../../lib/motion';
import { buttonClass, type Variant } from './buttonClass';
import s from './Button.module.css';

/** UI-MOTION: a submit button's own progress: filling while it works, then a tick. */
export type Progress = 'busy' | 'done' | undefined;
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; block?: boolean; progress?: Progress };

/**
 * Nearly square buttons, at least 46px tall (07 A3). One primary per screen. UI-MOTION: with the
 * motion switch on (and reduce-motion off), `progress` fills the button while it works and shows a
 * tick when it's done, in place of a separate spinner; otherwise it's ignored.
 */
export function Button({ variant = 'primary', block, className, type = 'button', progress, children, ...rest }: ButtonProps) {
  const motion = useMotion();
  const shown = motion ? progress : undefined;
  return (
    <button type={type} className={buttonClass(variant, block, className)} data-progress={shown} aria-busy={progress === 'busy' || undefined} {...rest}>
      {shown === 'done' ? (
        <>
          <svg className={s.tick} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
          </svg>
          <span className={s.srOnly}>Done</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** A Link styled as a button, for actions that navigate. */
export function ButtonLink({ variant = 'primary', block, className, ...rest }: LinkProps & { variant?: Variant; block?: boolean }) {
  return <Link className={[s.btn, s[variant], block ? s.block : '', className].filter(Boolean).join(' ')} {...rest} />;
}

/** Text link: 14/600 with a 44px target and no underline (UI audit 13, 43); links in running text stay underlined. */
export function TextLink({ className, ...rest }: LinkProps) {
  return <Link className={[s.link, className].filter(Boolean).join(' ')} {...rest} />;
}

/** The same look as TextLink for an action that stays on the screen. */
export function TextButton({ className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={[s.link, className].filter(Boolean).join(' ')} {...rest} />;
}
