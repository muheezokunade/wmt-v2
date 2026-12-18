import type { RouteObject } from 'react-router-dom';

/** The merch store's pages under a base: /store for members, /dev/store for its sample (not in production). */
export const storeRoutes = (base: string): RouteObject[] => [
  { path: base, lazy: () => import('../routes/store/Store') },
  { path: `${base}/bag`, lazy: () => import('../routes/store/Bag') },
  { path: `${base}/order/:code`, lazy: () => import('../routes/store/Order') },
  { path: `${base}/:slug`, lazy: () => import('../routes/store/Product') },
];
