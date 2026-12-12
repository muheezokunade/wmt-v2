import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import s from './Button.module.css';

type Variant = 'primary' | 'secondary' | 'soft';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; block?: boolean };

/** Nearly square buttons, at least 46px tall (07 A3). One primary per screen. */
export function Button({ variant = 'primary', block, className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={[s.btn, s[variant], block ? s.block : '', className].filter(Boolean).join(' ')} {...rest} />;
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
