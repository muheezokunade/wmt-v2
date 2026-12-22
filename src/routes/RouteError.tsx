import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { Button, ButtonLink } from '../components/ui';
import { reportError } from '../lib/monitoring';
import { NotFound } from './NotFound';
import { isChunkError } from '../lib/newVersion';
import { reloadIfAllowed } from '../lib/reload';
import { PublicPage } from './public/PublicPage';
import s from './public/PublicPage.module.css';
import look from './RouteError.module.css';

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
  return (
    <div className={`${s.appError} ${look.appError}`}>
    <PublicPage
      documentTitle="Something went wrong"
      eyebrow="Sorry"
      title="Something went wrong"
      lead={
        chunk
          ? 'A new version of the app is out. Try again to load it.'
          : 'This screen hit a problem. Try again, and if it keeps happening, report it from You → Settings.'
      }
    >
      <div className={s.actions}>
        <Button onClick={() => window.location.reload()}>Try again</Button>
        <ButtonLink to="/today" variant="secondary" reloadDocument>
          Open Today
        </ButtonLink>
      </div>
      <p className={s.detail}>Details: {detail.slice(0, 200)}</p>
    </PublicPage>
    </div>
  );
}
