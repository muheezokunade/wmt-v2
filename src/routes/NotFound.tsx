import { Link } from 'react-router-dom';
import { JoinLink } from './website/JoinLink';
import { signedInHere } from '../lib/auth/storage';
import site from './website/Website.module.css';
import { PublicPage } from './public/PublicPage';
import s from './public/PublicPage.module.css';

/** Shown for any unknown address. The website's own colours in every look, like the pages around it (UX audit N-15). */
export function NotFound() {
  const member = signedInHere();
  return (
    <PublicPage
      documentTitle="Page not found"
      title="Page not found"
      lead="This page isn’t here. The address may be mistyped, or the page may have moved."
    >
      <div className={s.actions}>
        {member
          ? <><Link className={site.button} to="/today">Open Today</Link><Link className={site.ghost} to="/contact">Contact WMT</Link></>
          : <><Link className={site.button} to="/">Home</Link><JoinLink className={site.ghost} /></>}
      </div>
    </PublicPage>
  );
}
