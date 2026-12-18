import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { HOLD_MS, useMotion } from '../../lib/motion';
import { buttonClass } from './buttonClass';
import s from './Button.module.css';

type HoldButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children'> & {
  /** What happens once she has held it (or, with the motion switch off, tapped it). */
  onConfirm: () => void;
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'soft';
  block?: boolean;
  /** A control with its own look (Sign out on You) passes its class and no variant. */
  bare?: boolean;
};

/**
 * UI-MOTION: hold to confirm, for sign out, leaving and deleting. With the motion switch on, a finger
 * or mouse has to hold for about 600 ms while the button fills; letting go early cancels it. A press
 * from the keyboard or a screen reader (a click with no pointer) confirms at once, since holding is
 * hard there. With the switch off, or the phone set to reduce motion, it's an ordinary button.
 */
export function HoldButton({ onConfirm, children, variant = 'primary', block, bare, className, disabled, ...rest }: HoldButtonProps) {
  const motion = useMotion();
  const hintId = useId();
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;

  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => cancel, []);

  const classes = bare ? className : buttonClass(variant, block, className);
  if (!motion) {
    return (
      <button type="button" className={classes} disabled={disabled} onClick={() => onConfirm()} {...rest}>
        {children}
      </button>
    );
  }

  const start = (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || e.button !== 0) return;
    cancel();
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      confirm.current();
    }, HOLD_MS);
  };

  return (
    <>
      <button
        type="button"
        className={`${classes ?? ''} ${s.hold}`}
        data-hold={holding ? 'on' : undefined}
        style={{ ['--hold-ms' as string]: `${HOLD_MS}ms` }}
        disabled={disabled}
        aria-describedby={hintId}
        onPointerDown={start}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        // A click with no pointer behind it (detail 0) is the keyboard or a screen reader: confirm now.
        onClick={(e) => { if (e.detail === 0) onConfirm(); }}
        {...rest}
      >
        {children}
      </button>
      <span id={hintId} className={s.holdHint}>Press and hold</span>
    </>
  );
}
