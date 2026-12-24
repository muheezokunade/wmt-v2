import { useEffect, useRef, type ReactNode } from 'react';

/**
 * FAILURE-FOCUS (Reviewer, 24 Dec): something couldn't be saved or sent. The button that was pressed is usually disabled
 * while it works, and the keyboard's place falls back to the page. So when the message appears, it takes that place: a screen
 * reader says it and the next Tab carries on from it. It takes it again when its words change. Where the screen has already
 * put the keyboard somewhere on purpose (a refused Save goes to the wrong field), it stays there; the message is still an alert.
 */
function placeLost(): boolean {
  const here = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
  return !here || here === document.body || !here.isConnected || here.disabled === true || here.getAttribute('aria-disabled') === 'true';
}

export function Failure({ children, className, id, as = 'p' }: { children: ReactNode; className?: string | undefined; id?: string; as?: 'p' | 'div' }) {
  const ref = useRef<HTMLParagraphElement & HTMLDivElement>(null);
  const words = typeof children === 'string' ? children : null;
  useEffect(() => { if (placeLost()) ref.current?.focus({ preventScroll: false }); }, [words]);
  const Tag = as;
  return <Tag ref={ref} id={id} className={className} role="alert" tabIndex={-1} style={{ outline: 'none' }}>{children}</Tag>;
}
