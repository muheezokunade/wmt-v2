import { useState } from 'react';
import { openOutside, type InAppBrowser } from '../lib/inAppBrowser';
import s from './OpenOutside.module.css';

/** OPEN-OUTSIDE (Muheez, 29 Dec): where Google's button would be, inside another app's browser. */
export function OpenOutside({ browser, address, button, plainButton }: { browser: InAppBrowser; address: string; button?: string; plainButton?: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const to = browser.phone === 'android' ? 'Chrome' : 'Safari';
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  }
  return (
    <section className={s.box} aria-label="Open in Chrome or Safari">
      <p className={s.lead}>Open in Chrome or Safari</p>
      <p>Google sign-in doesn’t work inside {browser.app ?? 'this app'}.</p>
      {browser.canOpen && <a className={button} href={openOutside(address, browser.phone)}>Open in {to}</a>}
      <p>{browser.canOpen ? 'If nothing opens, tap' : 'Tap'} <span aria-label="the three dots">⋯</span> at the top of the screen, then “Open in browser” or “Open in external browser”.</p>
      <button type="button" className={browser.canOpen ? plainButton : button} onClick={() => void copy()}>
        {copied === 'yes' ? 'Link copied' : 'Copy the link'}
      </button>
      {copied && (
        <p role="status">
          {copied === 'yes' ? `Now open ${to} and paste it.` : <>Type this in {to}: <strong className={s.address}>{address.replace(/^https:\/\//, '')}</strong></>}
        </p>
      )}
    </section>
  );
}
