import { InactiveMembership } from '../auth/InactiveMembership';

/** /dev/inactive (DEACTIVATE): what a deactivated member sees when they open the app. */
export function Component() {
  return <InactiveMembership space={{ id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow' }} onRefresh={() => undefined} />;
}
