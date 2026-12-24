import type { ReactNode } from 'react';
import { BottomNav } from '../../components/ui';
import { AdminNav } from '../../app/AdminNav';
import s from '../../app/AppShell.module.css';
import { devAdminHref } from './devAdminHref';

/**
 * UX-ADMIN: with ?shell, a preview shows the laptop admin frame (the grouped menu beside the page, as the app does from
 * 1024px, and the tab bar below that). Without it, the preview stays the phone column it always was.
 */
export function DevAdminFrame({ children, maxWidth = 600 }: { children: ReactNode; maxWidth?: number }) {
  if (!new URLSearchParams(window.location.search).has('shell')) return <div data-wmt-app-main="" style={{ maxWidth, margin: '0 auto' }}>{children}</div>;
  return (
    <div className={`${s.shell} ${s.adminShell}`}>
      <AdminNav href={devAdminHref} />
      <main className={s.main} data-wmt-app-main="">{children}</main>
      {/* Hidden from 1024px, as in the app. */}
      <div className={s.nav}><BottomNav /></div>
    </div>
  );
}
