import { useEffect, useState, type MouseEvent } from 'react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import { signedInHere } from '../lib/auth/storage';
import { reportError } from '../lib/monitoring';
import { NotFound } from './NotFound';
import { isBrokenCopy, isChunkError } from '../lib/newVersion';
import { askServer, openAfresh, type Answer } from '../lib/reload';
import { PublicPage } from './public/PublicPage';
import site from './website/Website.module.css';
import s from './public/PublicPage.module.css';

/**
 * The app's error screen (Reviewer, 12 Dec): a crash says so and offers a retry, instead of
 * looking like a missing page. A real 404 still shows Page not found. Every crash is logged to
 * the console and sent to error reporting (F-08) with the screen's path, never its query. A screen
 * whose code didn't come says why, a new version or her line, and never reloads by itself (lib/reload.ts).
 */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const chunk = isChunkError(error);
  // SAFARI-IMPORT: the stored copy of a file is broken; Try again opens the app from WMT itself, not from that copy.
  const broken = isBrokenCopy(error);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [opening, setOpening] = useState(false);
  const [noLine, setNoLine] = useState(false);
  useEffect(() => {
    if (!chunk) return;
    let here = true;
    void askServer().then((said) => { if (here) setAnswer(said); });
    return () => { here = false; };
  }, [chunk]);
  useEffect(() => {
    if (notFound) return;
    console.error('WMT: this screen crashed', error);
    reportError(error, { screen: window.location.pathname });
  }, [error, notFound, chunk]);

  if (notFound) return <NotFound />;
  const detail = error instanceof Error ? error.message : isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : String(error);
  const member = signedInHere();
  async function open(path?: string) {
    setOpening(true);
    setNoLine(false);
    if (await (broken ? openAfresh(path, undefined, true) : openAfresh(path))) return;
    setOpening(false);
    setNoLine(true);
  }
  // A plain tap waits to hear from WMT first; one that opens a new tab is the browser's.
  const go = (path: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void open(path);
  };
  return (
    <PublicPage
      documentTitle={answer === 'new' ? 'WMT has been updated' : chunk ? 'This page didn’t load' : 'Something went wrong'}
      title={answer === 'new' ? 'WMT has been updated' : chunk ? 'This page didn’t load' : 'Sorry, something went wrong'}
      lead={
        chunk
          ? answer === 'new' ? 'Tap Try again to open the new version.' : 'Check your internet and try again.'
          : <>Try again. If it keeps happening, <Link className={s.leadLink} to="/contact" onClick={go('/contact')}>tell us</Link>.</>
      }
    >
      <div className={s.actions}>
        <button type="button" className={site.button} disabled={opening} onClick={() => void open()}>{opening ? 'Trying…' : 'Try again'}</button>
        <Link className={site.ghost} to={member ? '/today' : '/'} onClick={go(member ? '/today' : '/')}>{member ? 'Open Today' : 'Back to home'}</Link>
      </div>
      <p className={s.noLine} role="status">{noLine ? 'No connection. Check your internet and try again.' : ''}</p>
      <details className={s.detail}>
        <summary>Show details</summary>
        <p>{detail.slice(0, 200)}</p>
      </details>
    </PublicPage>
  );
}
