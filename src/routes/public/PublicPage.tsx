import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import s from './PublicPage.module.css';

type PublicPageProps = {
  /** The browser tab title. */
  documentTitle: string;
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
};

/** Layout for public pages (privacy, terms, contact, not found): logo, one column, footer links. */
export function PublicPage({ documentTitle, eyebrow, title, lead, meta, children }: PublicPageProps) {
  useEffect(() => {
    document.title = `${documentTitle} · We Move Tomorrow`;
  }, [documentTitle]);
  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link to="/" className={s.logoLink} aria-label="We Move Tomorrow home">
          <Logo variant="coloured-on-light" height={44} alt="" />
        </Link>
        <Link to="/today" className={s.headerLink}>
          Open the app
        </Link>
      </header>
      <main className={s.main} id="main">
        {eyebrow && <p className={s.eyebrow}>{eyebrow}</p>}
        <h1 className={s.title}>{title}</h1>
        {lead && <p className={s.lead}>{lead}</p>}
        {meta && <p className={s.meta}>{meta}</p>}
        <div className={s.body}>{children}</div>
      </main>
      <footer className={s.footer}>
        <span>© 2026 We Move Tomorrow · One day. One goal. One another.</span>
        <nav className={s.footerLinks} aria-label="Legal">
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/contact">Contact</Link>
        </nav>
      </footer>
    </div>
  );
}

