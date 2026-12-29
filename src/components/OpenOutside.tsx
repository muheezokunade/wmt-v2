import { useState } from 'react';
import { openOutside, type InAppBrowser } from '../lib/inAppBrowser';
import s from './OpenOutside.module.css';

/** OPEN-OUTSIDE (Muheez, 29 Dec): where Google's button would be, inside another app's browser. */
export function OpenOutside({ browser, address, button }: { browser: InAppBrowser; address: string; button?: string }) {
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
  const dots = <span className={s.dots} role="img" aria-label="the three dots">⋯</span>;
  return (
    <section className={s.box} aria-label="Open in Chrome or Safari">
      <div>
        <p className={s.lead}>Open in Chrome or Safari</p>
        <p className={s.why}>Google sign-in doesn’t work inside {browser.app ?? 'this app'}.</p>
      </div>
      {browser.canOpen ? (
        <>
          <a className={button} href={openOutside(address, browser.phone)}>Open in {to}</a>
          <p className={s.why}>Nothing opened? Tap {dots} at the top, then “Open in browser”.</p>
        </>
      ) : (
        <ol className={s.steps}>
          <li><span>Tap {dots} at the top of the screen</span></li>
          <li><span>Choose “Open in external browser”</span></li>
        </ol>
      )}
      <button type="button" className={s.copy} onClick={() => void copy()}>
        {copied === 'yes' ? 'Link copied' : browser.canOpen ? 'Copy the link' : 'Or copy the link'}
      </button>
      {copied && (
        <p role="status">
          {copied === 'yes' ? `Now open ${to} and paste it.` : <>Type this in {to}: <strong className={s.address}>{address.replace(/^https:\/\//, '')}</strong></>}
        </p>
      )}
    </section>
  );
}
