import { useEffect, useRef } from 'react';

/** A form that opens below a long list: bring it into view, start from its heading, and go back to the row after. */
export function useFormInView() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'start' });
    return () => before?.focus?.();
  }, []);
  return heading;
}
