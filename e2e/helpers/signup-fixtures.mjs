// Pure allowlist validation; no service access and no inference from generic test prefixes.
export function selectSignupFixtures(tag, manifest) {
  if (!/^r[0-9]{1,20}a[0-9]{1,7}$/.test(tag ?? '') ||
      !new RegExp(`^qa-signup-${tag}-[a-f0-9]{12}$`).test(manifest?.invite ?? '')) {
    throw new Error('Invalid signup run marker or invite');
  }
  const seen = new Set();
  return [[manifest, ''], [manifest.moved, 'm'], [manifest.family?.member, 'f'], [manifest.family?.quiet, 'q']]
    .map(([record, suffix]) => {
      const { userId, email } = record ?? {};
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId ?? '') || seen.has(userId.toLowerCase()) ||
          !new RegExp(`^qa-signup\\+${tag}${suffix}-[a-z0-9]+@example\\.test$`).test(email ?? '')) {
        throw new Error('Invalid signup fixture for this run');
      }
      seen.add(userId.toLowerCase());
      return { userId, email, path: `/auth/v1/admin/users/${userId}` };
    });
}
