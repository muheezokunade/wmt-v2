import { isValidElement, type ReactNode } from 'react';
import { HelpButton } from './HelpButton';
import s from './Controls.module.css';

/** The plain text of a label, for "About <label>". */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

/**
 * A field's label with its explanation one tap away (Dec-35). Since the UI audit (6 Dec, finding 13)
 * the "What's this?" is a 44px info button that opens the explanation in a sheet, so a form keeps
 * its shape. `about` names it when the label isn't plain text.
 */
export function FieldHelp({ label, help, about }: { label: ReactNode; help?: ReactNode; about?: string }) {
  // N-07: a field that needs no explaining keeps the same label line, without the (i).
  return (
    <div className={s.help}>
      {label}
      {help && <HelpButton about={about ?? (textOf(label).trim() || 'this field')}>{help}</HelpButton>}
    </div>
  );
}
