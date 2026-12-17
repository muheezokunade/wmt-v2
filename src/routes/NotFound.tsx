import { Link } from 'react-router-dom';
import site from './website/Website.module.css';
import { PublicPage } from './public/PublicPage';
import s from './public/PublicPage.module.css';
import look from './RouteError.module.css';

/** Shown for any unknown address (and if a page fails to load). */
export function NotFound() {
  return (
    <div className={`${s.appError} ${look.appError}`}>
    <PublicPage
      documentTitle="Page not found"
      eyebrow="404"
      title="Page not found"
      lead="This page isn't here. The address may be mistyped, or the page may have moved."
    >
      <div className={s.actions}>
        <Link className={`${site.button} ${s.appPrimary}`} to="/today">Open the app</Link>
        <Link className={`${site.ghost} ${s.appSecondary}`} to="/contact">
          Contact WMT
        </Link>
      </div>
    </PublicPage>
    </div>
  );
}
