import { useEffect, useState } from 'react';
import { Logo } from '../../components/Logo';
import { isIosBrowser } from '../../app/installPrompt';
import { APP_ORIGIN } from '../../lib/mainAddress';
import { WHATSAPP } from '../../lib/support';
import s from './Website.module.css';
import p from '../public/PublicPage.module.css';

const ADDRESS = new URL(APP_ORIGIN).host;
/** An iPhone's icon hides which browser it came from; both have their Share button. */
const iphone = () => (navigator as { standalone?: boolean }).standalone === true || isIosBrowser();

/** MAIN-ADDRESS: what the old app's icon on a home screen opens from 29 December. The icon can't be changed from here, only replaced. */
export function Moved() {
  const [copied, setCopied] = useState(false);
  useEffect(() => { document.title = 'WMT has a new app · We Move Tomorrow'; }, []);
  const copy = () => void navigator.clipboard?.writeText(APP_ORIGIN).then(() => setCopied(true), () => undefined);
  return (
    <div className={s.site}>
      <header className={s.nav}><Logo height={44} variant="coloured" alt="We Move Tomorrow" /></header>
      <main id="main" className={s.info}>
        <h1>WMT has a new app</h1>
        <p className={p.lead}>This icon opened the old one, which is now closed. It takes three steps to change over.</p>
        <div className={p.body}>
          <ol>
            <li>Open <strong>{ADDRESS}</strong> in {iphone() ? 'Safari' : 'Chrome'}, and sign in with the same email you used here.</li>
            <li>{iphone() ? 'Tap the Share button, then Add to Home Screen.' : 'Tap Install WMT, or the ⋮ menu, then Add to Home screen.'}</li>
            <li>Delete this old icon.</li>
          </ol>
          <div className={s.stack}>
            <a className={s.button} href={APP_ORIGIN + '/signin'}>Open the new app</a>
            {typeof navigator.clipboard?.writeText === 'function' && (
              <button type="button" className={s.ghost} onClick={copy}>{copied ? 'Copied' : 'Copy the address'}</button>
            )}
          </div>
          <p>Can’t get in? <a href={WHATSAPP}>Message us on WhatsApp</a>.</p>
        </div>
      </main>
    </div>
  );
}
