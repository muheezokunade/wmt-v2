import type { MouseEvent } from 'react';
import s from './SkipLink.module.css';

/** M-08: the first Tab stop on every page. It goes to the page's heading, past the header's links. */
export function SkipLink() {
  function skip(event: MouseEvent) {
    // The router owns the address, so this moves focus itself instead of adding a name to it.
    event.preventDefault();
    const target = document.querySelector<HTMLElement>('main h1, h1') ?? document.querySelector('main');
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
  }
  // #root is on every page, preview screens too; a link to a missing name fails the accessibility check.
  return <a href="#root" className={s.skip} onClick={skip}>Skip to content</a>;
}
