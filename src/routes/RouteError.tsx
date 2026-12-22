import { useEffect } from 'react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import { signedInHere } from '../lib/auth/storage';
import { reportError } from '../lib/monitoring';
import { NotFound } from './NotFound';
import { isChunkError } from '../lib/newVersion';
import { reloadIfAllowed } from '../lib/reload';
import { PublicPage } from './public/PublicPage';
import site from './website/Website.module.css';
import s from './public/PublicPage.module.css';

/**
 * The app's error screen (Reviewer, 12 Dec): a crash says so and offers a retry, instead of
 * looking like a missing page. A real 404 still shows Page not found. Every crash is logged to
 * the console and sent to error reporting (F-08) with the screen's path, never its query. A screen
 * whose code is gone after a deploy reloads once by itself to get the new version.
 */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const chunk = isChunkError(error);
  useEffect(() => {
    if (notFound) return;
    if (chunk && reloadIfAllowed()) return;
    console.error('WMT: this screen crashed', error);
    reportError(error, { screen: window.location.pathname });
  }, [error, notFound, chunk]);

  if (notFound) return <NotFound />;
  const detail = error instanceof Error ? error.message : isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : String(error);
  const member = signedInHere();
  return (
    <PublicPage
      documentTitle="Something went wrong"
      title={chunk ? 'Something went wrong' : 'Sorry, something went wrong'}
      lead={
        chunk
          ? 'A new version of the app is out. Try again to load it.'
          : <>Try again. If it keeps happening, <Link className={s.leadLink} to="/contact" reloadDocument>tell us</Link>.</>
      }
    >
      <div className={s.actions}>
        <button type="button" className={site.button} onClick={() => window.location.reload()}>Try again</button>
        <Link className={site.ghost} to={member ? '/today' : '/'} reloadDocument>{member ? 'Open Today' : 'Back to home'}</Link>
      </div>
      <details className={s.detail}>
        <summary>Show details</summary>
        <p>{detail.slice(0, 200)}</p>
      </details>
    </PublicPage>
  );
}
