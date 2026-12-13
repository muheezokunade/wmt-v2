import { createContext, useContext, type ComponentType, type ReactNode, type ComponentProps } from 'react';

export type Props = Omit<ComponentProps<'a'>, 'href' | 'ref'> & { to: string };

// First visits follow normal anchors without downloading the app router.
function Anchor({ to, ...props }: Props) {
  return <a {...props} href={to} />;
}

const SiteNavigation = createContext<ComponentType<Props>>(Anchor);

export function SiteLink(props: Props) {
  const Link = useContext(SiteNavigation);
  return <Link {...props} />;
}

export function RoutedLinks({ link, children }: { link: ComponentType<Props>; children: ReactNode }) {
  return <SiteNavigation.Provider value={link}>{children}</SiteNavigation.Provider>;
}
