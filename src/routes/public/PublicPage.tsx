import { useEffect, type ReactNode } from 'react';
import { WebsitePage } from '../website/WebsitePage';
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
    <WebsitePage>
      {eyebrow && <p className={s.eyebrow}>{eyebrow}</p>}
      <h1>{title}</h1>
      {lead && <p className={s.lead}>{lead}</p>}
      {meta && <p className={s.meta}>{meta}</p>}
      <div className={s.body}>{children}</div>
    </WebsitePage>
  );
}
