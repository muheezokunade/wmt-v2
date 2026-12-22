import type { MouseEvent } from 'react';
import s from './SkipLink.module.css';

/** M-08: the first Tab stop on every page. It goes to the page's heading, past the header's links. */
export function SkipLink() {
  function skip(event: MouseEvent) {
    // The router owns the address, so this moves focus itself instead of adding #main to it.
    event.preventDefault();
    const target = document.querySelector<HTMLElement>('main h1, h1') ?? document.querySelector('main');
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
  }
  return <a href="#main" className={s.skip} onClick={skip}>Skip to content</a>;
}
