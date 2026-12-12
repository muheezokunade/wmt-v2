import s from './BuildBadge.module.css';

/** True on every build that isn't the production launch: PR previews, staging-test and local dev. */
export const isStagingBuild = import.meta.env.VITE_WMT_BUILD !== 'production';

/**
 * #27 (12 Dec): a small "Staging" badge in the header and on the sign-in page of every build that
 * isn't production, so nobody tests on the wrong build. `onPhoto` is for the dark sign-in screens.
 */
export function BuildBadge({ onPhoto = false }: { onPhoto?: boolean }) {
  if (!isStagingBuild) return null;
  return (
    <span className={`${s.badge} ${onPhoto ? s.onPhoto : ''}`} title="A test build that talks to staging, not the live app">
      Staging
    </span>
  );
}
