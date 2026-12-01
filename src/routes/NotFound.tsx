import { ButtonLink } from '../components/ui';
import { PublicPage } from './public/PublicPage';
import s from './public/PublicPage.module.css';

/** Shown for any unknown address (and if a page fails to load). */
export function NotFound() {
  return (
    <PublicPage
      documentTitle="Page not found"
      eyebrow="404"
      title="Page not found"
      lead="This page isn't here. The address may be mistyped, or the page may have moved."
    >
      <div className={s.actions}>
        <ButtonLink to="/today">Open the app</ButtonLink>
        <ButtonLink to="/contact" variant="secondary">
          Contact WMT
        </ButtonLink>
      </div>
    </PublicPage>
  );
}
