import { useEffect, type ReactNode } from 'react';
import { Logo } from '../../components/Logo';
import s from './AuthScreen.module.css';
import { BuildBadge } from '../../components/ui/BuildBadge';

type AuthScreenProps = {
  documentTitle: string;
  title: string;
  /** Smaller title, as on the "Check your email" screen. */
  compactTitle?: boolean;
  lead?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
};

/**
 * The photo screens before the app: sign in, the code, and the invite and no-Space messages
 * (07 C20; canvas SignIn and SignInCode). The coloured logo sits top left on the photo (Logo board).
 */
export function AuthScreen({ documentTitle, title, compactTitle, lead, children, footer }: AuthScreenProps) {
  useEffect(() => {
    document.title = `${documentTitle} · We Move Tomorrow`;
  }, [documentTitle]);
  return (
    <div className={s.screen}>
      <div className={s.photo} aria-hidden="true" />
      <div className={s.shade} aria-hidden="true" />
      <div className={s.column}>
        <header className={s.header}>
          <Logo variant="coloured" height={40} />
          <BuildBadge onPhoto />
        </header>
        <main className={s.content} id="main">
          <h1 className={[s.title, compactTitle ? s.titleSmall : ''].filter(Boolean).join(' ')}>{title}</h1>
          {lead && <p className={s.lead}>{lead}</p>}
          {children}
          <div className={s.spacer} />
          {footer && <div className={s.footer}>{footer}</div>}
        </main>
      </div>
    </div>
  );
}
