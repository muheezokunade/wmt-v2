import { BrowserRouter } from 'react-router-dom';
import { Home } from './Website';
import { LandingNavigation } from './WebsiteNavigation';

export function Landing() {
  return <BrowserRouter><LandingNavigation><Home /></LandingNavigation></BrowserRouter>;
}
