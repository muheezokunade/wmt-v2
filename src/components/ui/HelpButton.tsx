import { useState, type ReactNode } from 'react';
import { Sheet } from './Sheet';
import s from './Controls.module.css';

/**
 * UI audit 6 Dec, finding 13 (and Dec-35's "What's this?"): one help control everywhere. A 44px tap
 * area with an 18px info icon, named "About <thing>", that opens the explanation in a bottom sheet
 * instead of pushing the form down.
 */
export function HelpButton({ about, children }: { about: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={s.helpIcon} aria-label={`About ${about}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </button>
      {open && (
        <Sheet title={about.charAt(0).toUpperCase() + about.slice(1)} onClose={() => setOpen(false)}>
          {children}
        </Sheet>
      )}
    </>
  );
}
