import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SiteNav as Navigation, Footer as SiteFooter } from './SiteNav';
import { RoutedLinks, type Props } from './WebsiteNavigation';
import s from './Website.module.css';

// The website's header, footer and page frame, apart from its pages: "Page not found" and the error screen stand in this
// frame and must be there even when nothing more can load, so they come with the app. The pages' own words don't.
export function RouterLink(props: Props) {
  return <Link {...props} />;
}

export function SiteNav() {
  const { pathname, hash } = useLocation();
  return <RoutedLinks link={RouterLink}><Navigation key={pathname + hash} /></RoutedLinks>;
}

export function Footer({ tagline }: { tagline?: boolean }) {
  return <RoutedLinks link={RouterLink}><SiteFooter tagline={tagline} /></RoutedLinks>;
}

export function WebsitePage({ children, wide, tagline }: { children: ReactNode; wide?: boolean; tagline?: boolean }) {
  return (
    <div className={s.site}>
      <SiteNav />
      <main id="main" className={wide ? s.info + ' ' + s.wide : s.info}>{children}</main>
      <Footer tagline={tagline} />
    </div>
  );
}
