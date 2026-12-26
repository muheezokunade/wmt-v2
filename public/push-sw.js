/* MAIN-ADDRESS: the old app's worker was wemovetomorrow.com/sw.js, so a phone that has it takes this one in its place. On that address
   it only ends itself: nothing is kept, whatever the old app left is deleted, and an old app still open loads the new page.
   First in the file, and it stops the event there, so the app's own worker below it never starts on that address. */
if (/^(?:www\.)?wemovetomorrow\.com$/i.test(self.location.hostname)) {
  const only = (run) => (event) => {
    event.stopImmediatePropagation();
    if (run) event.waitUntil(run());
  };
  self.addEventListener('install', only(() => self.skipWaiting()));
  self.addEventListener('activate', only(async () => {
    await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
    await self.registration.unregister();
    // Not waited for: a page's request waits until this is done.
    for (const page of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) page.navigate(page.url).catch(() => undefined);
  }));
  self.addEventListener('fetch', only());
}

/* D-08: web push in the service worker (imported by the generated service worker). */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'WMT', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || 'WMT', {
        body: data.body || '',
        tag: data.tag,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        data: { url: data.url || '/today' },
      }),
      // G-20 (audit, 6 Dec): an open app updates the bell's count now, not at its next minute check.
      self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then((windows) => windows.forEach((client) => client.postMessage({ type: 'wmt-push' }))),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/today', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if ('focus' in w) {
          w.navigate(url);
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
