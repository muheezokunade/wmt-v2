import type { Params } from 'react-router-dom';

/** A route's screen name for the page title: a string, or one made from the route's params. */
export type RouteTitle = string | ((params: Params) => string);
export type RouteHandle = { title?: RouteTitle };

export function titleFor(matches: ReadonlyArray<{ handle: unknown; params: Params }>): string {
  for (const match of [...matches].reverse()) {
    const title = (match.handle as RouteHandle | undefined)?.title;
    if (title) return typeof title === 'function' ? title(match.params) : title;
  }
  return '';
}
