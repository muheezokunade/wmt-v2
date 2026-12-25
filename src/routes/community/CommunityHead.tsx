import { TabHeader, Tabs } from '../../components/ui';
import { useGroupWord, useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useMyBuddy } from '../../lib/buddy';
import { SaveIcon } from '../../components/ui/icons';
import type { ReactNode } from 'react';
import { TabletColumn } from './TabletColumn';
import s from './CommunityHead.module.css';

/** The four tabs (approved boards, 22 Dec). The kinds of post are filters under Feed, not tabs. */
const COMMUNITY_TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'family', label: 'Family' },
  { id: 'voices', label: 'Voice notes' },
  { id: 'seasons', label: 'Seasons' },
] as const;
export type CommunityTab = (typeof COMMUNITY_TABS)[number]['id'];

/** The top of every Community tab: the title, Saved posts, the bell, the avatar and the four tabs. */
export function CommunityHead({ tab, onTab, unread, initials, children }: {
  tab: CommunityTab;
  onTab: (tab: CommunityTab) => void;
  unread: number;
  initials?: string;
  children: ReactNode;
}) {
  const group = useGroupWord();
  // SOLO: a solo member has a buddy, not a family.
  const solo = Boolean(useMyBuddy(useSpace().id, useAuth().user?.id ?? null).data?.solo);
  return (
    <TabletColumn laptop>
      <TabHeader
        title="Community"
        subline={`${solo ? 'Your buddy' : 'Your family'} and all of ${group}`}
        unread={unread}
        initials={initials}
        link={{ label: 'Saved posts', to: '/community/saved', icon: <SaveIcon /> }}
      />
      <div className={s.tabs}>
        <Tabs label="Community sections" tabs={[...COMMUNITY_TABS]} value={tab} onChange={(id) => onTab(id as CommunityTab)} />
      </div>
      {children}
    </TabletColumn>
  );
}
