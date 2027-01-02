import { TabHeader, Tabs } from '../../components/ui';
import { useGroupWord } from '../../app/space';
import { SaveIcon } from '../../components/ui/feedIcons';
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
export function CommunityHead({ tab, onTab, unread, initials, solo = false, children }: {
  tab: CommunityTab;
  onTab: (tab: CommunityTab) => void;
  unread: number;
  initials?: string;
  /** SOLO: a solo member has a buddy, not a family. The caller asks (useMyBuddy): the sample pages have no group to ask in. */
  solo?: boolean;
  children: ReactNode;
}) {
  const group = useGroupWord();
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
