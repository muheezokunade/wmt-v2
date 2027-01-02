/** Where each admin page lives in the sample-data previews; anything else keeps its real address. */
const DEV_PAGES: Record<string, string> = {
  '/admin': '/dev/you/admin', '/you': '/dev/you', '/admin/members': '/dev/you/members', '/admin/free-days': '/dev/you/free-days', '/admin/goal-setting': '/dev/you/goal-setting',
  '/admin/missed-days': '/dev/you/missed-days', '/admin/extensions': '/dev/you/extensions', '/admin/slept-off': '/dev/you/slept-off',
  '/admin/pause-requests': '/dev/you/pause-requests', '/admin/requests': '/dev/you/requests', '/admin/shop': '/dev/you/shop-admin', '/admin/store': '/dev/you/store-admin',
  '/admin/invites': '/dev/you/invites-admin', '/admin/space': '/dev/you/space', '/admin/platform': '/dev/you/platform',
  '/admin/payments': '/dev/admin-payments', '/admin/events': '/dev/admin-events', '/admin/signed-up': '/dev/signed-up',
};

/** The preview's own address for an admin page, keeping ?shell and the rest of the query. */
export function devAdminHref(to: string) {
  // ADMIN-WAITING: a link may carry its own query (/admin/members?show=unpaired); it goes after the preview's.
  const [path, own] = to.split('?') as [string, string | undefined];
  const query = [window.location.search.replace(/^\?/, ''), own].filter(Boolean).join('&');
  return `${DEV_PAGES[path] ?? path}${query ? `?${query}` : ''}`;
}
