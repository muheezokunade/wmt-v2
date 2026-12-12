import { createContext, useContext, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

const StandaloneLanding = createContext(false);

// The light first-visit entry has no member router. Follow ordinary links;
// other uses of Website keep their existing client-side router navigation.
export function LandingNavigation({ children }: { children: ReactNode }) {
  return <StandaloneLanding.Provider value>{children}</StandaloneLanding.Provider>;
}
export function SiteLink(props: LinkProps) {
  const standalone = useContext(StandaloneLanding);
  return <Link {...props} reloadDocument={standalone || props.reloadDocument} />;
}
