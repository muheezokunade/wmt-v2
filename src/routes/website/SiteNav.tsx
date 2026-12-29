import { useEffect, useRef, useState } from 'react';
import { SiteLink as Link } from './WebsiteNavigation';
import { Logo } from '../../components/Logo';
import { signedInHere } from '../../lib/auth/storage';
import { joinSoon, useJoinOpen } from '../../lib/joinOpen';
import s from './Website.module.css';

const nav = [
  ['How it works', '/how-it-works'],
  ['Families', '/how-it-works#families'],
  ['Seasons', '/how-it-works#seasons'],
  ['Belts', '/how-it-works#belts'],
  ['Rules', '/rules'],
] as const;
function NavLinks() {
  return (
    <>
      {nav.map(([label, to]) => (
        <Link key={label} to={to}>
          {label}
        </Link>
      ))}
    </>
  );
}
/**
 * UI audit 6 Dec, finding 11: on a phone the menu is a full-screen sheet (56px rows, a 44px close
 * button, and Join pinned at the bottom), not a small floating box of links.
 */
function MenuSheet({ member, join }: { member: boolean; join: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);
  return (
    <div className={s.menu}>
      <button type="button" className={s.menuButton} aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(true)}>
        Menu
      </button>
      {open && (
        <div id="site-menu" className={s.menuSheet} role="dialog" aria-modal="true" aria-label="Menu">
          <div className={s.menuTop}>
            <Logo height={36} variant="black" alt="We Move Tomorrow" />
            <button ref={close} type="button" className={s.menuClose} aria-label="Close menu" onClick={() => setOpen(false)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <nav className={s.menuRows} aria-label="Website menu">
            {nav.map(([label, to]) => (
              <Link key={label} to={to}>{label}</Link>
            ))}
            <Link to="/manifesto">Our manifesto</Link>
            {!member && <Link to="/signin">Sign in</Link>}
          </nav>
          {member
            ? <Link to="/today" className={s.menuJoin}>Open Today</Link>
            : <Link to="/join/2027" className={s.menuJoin}>{join ? 'Join WMT 2027' : joinSoon()}</Link>}
        </div>
      )}
    </div>
  );
}

export function SiteNav() {
  const join = !useJoinOpen().closed;
  const [member] = useState(signedInHere);
  return (
    <header className={s.nav}>
      <Link to="/" aria-label="We Move Tomorrow home">
        <Logo height={44} variant="coloured" alt="" />
      </Link>
      <nav className={s.links} aria-label="Website">
        <NavLinks />
      </nav>
      {/* EVENTS (onboarding): a new person always sees how to sign up. 21 Dec (a member): someone already
          signed in on this device sees the way back to Today instead of Join and Sign in. */}
      {member ? (
        <Link to="/today" className={s.joinNav}>Open Today</Link>
      ) : (
        <>
          <Link to="/join/2027" className={s.joinNav}>{join ? 'Join WMT' : joinSoon().replace('December', 'Dec')}</Link>
          <Link to="/signin" className={s.signIn}>Sign in</Link>
        </>
      )}
      <MenuSheet member={member} join={join} />
    </header>
  );
}
export function Footer({ tagline = true }: { tagline?: boolean }) {
  return (
    <footer className={s.footer}>
      {tagline && <p>One day. One goal. One another.</p>}
      <nav aria-label="Footer">
        <Link to="/about">About</Link>
        <Link to="/how-it-works">How it works</Link>
        <Link to="/rules">Rules</Link>
        <Link to="/how-it-works#seasons">Seasons</Link>
        <Link to="/contact">Help</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </nav>
    </footer>
  );
}
