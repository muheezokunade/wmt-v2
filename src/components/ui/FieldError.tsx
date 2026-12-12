import s from './Controls.module.css';

/**
 * UI audit 6 Dec, finding 12: a field's own error under it (13px danger text with an alert icon), in
 * place of the browser's "Please fill out this field". Give the field aria-invalid and
 * aria-describedby={id}, and focus the first field with an error.
 */
export function FieldError({ id, children }: { id: string; children?: string | null }) {
  if (!children) return null;
  return (
    <p id={id} className={s.fieldError}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6M12 16.5h.01" />
      </svg>
      <span>{children}</span>
    </p>
  );
}
