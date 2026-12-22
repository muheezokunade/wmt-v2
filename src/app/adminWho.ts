import type { AdminWho } from '../lib/adminPages';
import { useOwnerSettingsOpen } from '../lib/ownerSettings';
import { usePlatformConsoleOpen } from '../lib/platform';
import { useShopFlag } from '../lib/shop';
import { WMT_SLUG } from '../lib/seasonSignups';
import { useSpace } from './space';

/** Who can open which admin page, from what the app already knows (role, the group, and its switches). */
export function useAdminWho(): AdminWho {
  const space = useSpace();
  const admin = space.role === 'owner' || space.role === 'admin';
  const ownerSettings = useOwnerSettingsOpen(space.id, space.role === 'owner').data === true;
  const platform = usePlatformConsoleOpen(space).data === true;
  // G-05: the coin shop's page is listed only once the shop is open.
  const shop = useShopFlag(space.id, admin).data === true;
  return { admin, owner: space.role === 'owner', moderator: space.role === 'moderator', ownerSettings, platform, shop, wmt: space.slug === WMT_SLUG };
}
