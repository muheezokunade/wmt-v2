import { matchRoutes } from 'react-router-dom';
import { titleFor } from './routeTitle';
import { routes } from './routes';

/** "/today" → "Today": the name the screen gives itself. A path the app no longer has stays as it is. */
export function screenName(path: string): string {
  return titleFor(matchRoutes(routes, path)?.map((m) => ({ handle: m.route.handle as unknown, params: m.params })) ?? []) || path;
}
