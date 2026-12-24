import { useState, type ReactNode } from 'react';
import {
  Bell,
  BottomNav,
  Button,
  EmptyState,
  Chip,
  ChipGroup,
  GoalRing,
  Hero,
  Row,
  StoryCircle,
  SubHeader,
  TabHeader,
  Tabs,
  Tag,
  TextLink,
  Toggle,
  VoiceNote,
  type PostKind,
} from '../../components/ui';
import { PostCard } from '../../components/ui/PostCard';
import s from './Components.module.css';

const noop = () => {};

function Card({ title, sub, children, flush }: { title: string; sub: string; children: ReactNode; flush?: boolean }) {
  return (
    <section className={s.card} aria-labelledby={`c-${title}`}>
      <div className={s.cardHead}>
        <h2 className={s.cardTitle} id={`c-${title}`}>
          {title}
        </h2>
        <p className={s.cardSub}>{sub}</p>
      </div>
      <div className={`${s.stage} ${flush ? s.flush : ''}`}>{children}</div>
    </section>
  );
}

const POSTS: {
  id: string;
  kind: PostKind;
  author: { name: string; initials: string } | null;
  meta: string;
  text: string;
  others: number;
  reply: { name: string; text: string };
  replies: number;
}[] = [
  { id: 'r', kind: 'rant', author: null, meta: '1h · kind replies only', text: 'Third day in a row I slept through Fajr. Starting over again feels embarrassing.', others: 31, reply: { name: 'Abdullah', text: "You're not alone in this. Starting over is the whole point." }, replies: 11 },
  { id: 'd', kind: 'dua', author: null, meta: '3h', text: "Job interview on Thursday. Please make du'a it goes well.", others: 23, reply: { name: 'Maryam', text: 'Ameen. May Allaah make it easy for you.' }, replies: 9 },
  { id: 'w', kind: 'wins', author: { name: 'Yusuf A.', initials: 'YA' }, meta: 'Ihsan family · 2h', text: 'Finished my first full juz since Ramadan. Two pages a day for three weeks.', others: 14, reply: { name: 'Zainab', text: 'Maa shaa Allaah! This is the push I needed.' }, replies: 5 },
  { id: 'g', kind: 'deeds', author: { name: 'Maryam O.', initials: 'MO' }, meta: 'Falah family · 6h', text: 'Call a grandparent today, just to ask how they are. No agenda.', others: 18, reply: { name: 'Ibrahim', text: 'Did this at lunch. She cried. Thank you.' }, replies: 3 },
];

/** Every 07 A3 component, with the same samples as the WMT Design System previews (F-03). */
export function Components() {
  const [goalTab, setGoalTab] = useState('month');
  const [communityTab, setCommunityTab] = useState('dua');
  const [pillar, setPillar] = useState('faith');
  const [focus, setFocus] = useState<Record<string, boolean>>({ pray: true, study: true });
  const [share, setShare] = useState(false);
  const [lock, setLock] = useState(true);
  const [reacted, setReacted] = useState<Record<string, boolean>>({ d: true });

  return (
    <main className={s.page}>
      <h1 className={s.title}>Components</h1>
      <p className={s.intro}>
        The 14 components from 07 App Spec A3, built on tokens.css from the design package. Samples match the WMT Design
        System previews; names and numbers are placeholders.
      </p>
      <div className={s.grid}>
        <Card title="TabHeader" sub="Today, Goals with +, You with the gear" flush>
          <TabHeader title="Today" subline={<>Monday 30 November · <span style={{ color: 'var(--accent)' }}>On track</span></>} unread={3} initials="MO" />
          <TabHeader title="Goals" subline="4 goals this month" unread={3} initials="MO" add={{ label: 'Add a goal', onClick: noop }} />
          <TabHeader title="You" subline="Ihsan family · with WMT since May 2026" unread={3} settingsTo="/you/settings" />
        </Card>

        <Card title="Bell" sub="With an unread count, and with none">
          <div className={s.row}>
            <Bell unread={3} />
            <Bell unread={12} />
            <Bell unread={0} />
          </div>
        </Card>

        <Card title="SubHeader" sub="Back, title, subline and an optional text action" flush>
          <SubHeader title="Notifications" backTo="/dev/components" action={{ label: 'Mark all read', onClick: noop }} />
          <SubHeader title="Ihsan family" subline="10 members · check-ins Mon and Thu, 7pm" backTo="/dev/components" />
        </Card>

        <Card title="Tabs" sub="Goals views and the Community feed (scrolls sideways)" flush>
          <div style={{ paddingTop: 8 }}>
            <Tabs label="Goal views" value={goalTab} onChange={setGoalTab} tabs={[{ id: 'month', label: 'This month' }, { id: 'year', label: 'Year' }, { id: 'archive', label: 'Archive' }]} />
          </div>
          <div style={{ paddingBottom: 8 }}>
            <Tabs
              label="Community sections"
              value={communityTab}
              onChange={setCommunityTab}
              tabs={[{ id: 'rant', label: 'Rant' }, { id: 'dua', label: "Du'a" }, { id: 'seasons', label: 'Seasons' }, { id: 'wins', label: 'Wins' }, { id: 'deeds', label: 'Deeds' }, { id: 'family', label: 'Ihsan family' }]}
            />
          </div>
        </Card>

        <Card title="Hero" sub="Today tint with progress and a button, then each area tint" flush>
          <Hero label="This week" value="74" unit="%" line="Family target 80% · 6 points to go by Sunday" progress={74} progressLabel="Family this week">
            <Button block>Plan December</Button>
          </Hero>
          <Hero tint="quran" label="Qur'an · Juz 12" value="38" unit=" pages" line="this month · goal 60" />
          <Hero tint="learn" label="Your 2027" value="3 goals" line="Set at Goal-Setting Night" />
          <Hero tint="money" label="November" value="₦184,500" line="left to spend" />
          <Hero tint="rewards" label="Live season · 9 days left" value="2nd" unit=" of 7 families" />
          <Hero tint="neutral" label="Membership" value="₦5,000" line="a month · next payment 14 December" />
        </Card>

        <Card title="Button" sub="Primary, secondary, soft and a text link">
          <Button block>Close my day</Button>
          <div className={s.pair}>
            {/* P-27: side by side, a label is two words at most, so it stays on one line. */}
            <Button>Voice note</Button>
            <Button variant="soft">Later</Button>
          </div>
          <div className={s.row} style={{ alignItems: 'center' }}>
            <Button variant="secondary">Save as draft</Button>
            <TextLink to="/dev/components">Read the full rulebook</TextLink>
          </div>
        </Card>

        <Card title="Row" sub="Opens a screen, with a value, with a tag; the tags" flush>
          <div className={s.padX}>
            <Row title="Leave and grace" subline="1 leave day left this month" to="/dev/components" />
            <Row title="October" subline="3 of 4 goals hit · Steps Challenge" value="82%" />
            <Row title="Pray all five on time" subline="132 of 150 prayers" tag="hit" />
            <Row title="Launch my portfolio site" subline="3 of 10 pages built" tag="missed" />
            <div className={s.row} style={{ padding: '18px 0' }}>
              <Tag kind="must" />
              <Tag kind="hit" />
              <Tag kind="missed" />
              <Tag kind="done" />
            </div>
          </div>
        </Card>

        <Card title="StoryCircle" sub="Family, on track, missed, quiet; list sizes">
          <div className={s.row} style={{ flexWrap: 'nowrap', overflowX: 'auto' }}>
            <StoryCircle name="Family" face="74%" status="family" />
            <StoryCircle name="You" face="MO" status="onTrack" />
            <StoryCircle name="Abdullah" face="AB" status="onTrack" />
            <StoryCircle name="Halimah" face="HA" status="missed" />
            <StoryCircle name="Zainab" face="ZA" status="quiet" />
          </div>
          <div className={s.row}>
            <StoryCircle name="Yusuf" face="YU" status="onTrack" size="sm" />
            <StoryCircle name="Halimah" face="HA" status="missed" size="sm" />
            <StoryCircle name="Abdullah" face="AB" status="onTrack" size="xs" />
          </div>
        </Card>

        <Card title="Chip" sub="Single choice, and several with pillar dots">
          <ChipGroup label="Pillar" single>
            {(['faith', 'health', 'learning', 'work'] as const).map((p) => (
              <Chip key={p} mode="radio" selected={pillar === p} onClick={() => setPillar(p)}>
                {p[0]!.toUpperCase() + p.slice(1)}
              </Chip>
            ))}
          </ChipGroup>
          <ChipGroup label="What you want to work on">
            {([['pray', 'Pray on time', 'faith'], ['fitness', 'Fitness', 'health'], ['study', 'Study', 'learning'], ['career', 'Career', 'work']] as const).map(([id, label, p]) => (
              <Chip key={id} pillar={p} selected={!!focus[id]} onClick={() => setFocus((f) => ({ ...f, [id]: !f[id] }))}>
                {label}
              </Chip>
            ))}
          </ChipGroup>
        </Card>

        <Card title="Toggle" sub="Off and on, in a labelled row" flush>
          <div className={s.padX}>
            <Toggle title="Share my reflection with Ihsan family" subline="Only your family sees it" checked={share} onChange={setShare} />
            <Toggle title="Lock reminder at 10pm" subline="Push, even in quiet hours" checked={lock} onChange={setLock} />
          </div>
        </Card>

        <Card title="GoalRing" sub="One per pillar" flush>
          <div className={s.padX}>
            <Row leading={<GoalRing pillar="faith" percent={88} label="Pray all five on time" />} title="Pray all five on time" subline="132 of 150 prayers" />
            <Row leading={<GoalRing pillar="health" percent={64} label="Walk 150,000 steps" />} title="Walk 150,000 steps" subline="96k of 150k steps" />
            <Row leading={<GoalRing pillar="learning" percent={45} label="Finish Python course" />} title="Finish Python course" subline="Week 4 of 8" />
            <Row leading={<GoalRing pillar="work" percent={30} label="Launch my portfolio site" />} title="Launch my portfolio site" subline="3 of 10 pages built" />
          </div>
        </Card>

        <Card title="VoiceNote" sub="In a family check-in thread">
          <div style={{ display: 'flex', gap: 10 }}>
            <StoryCircle name="Abdullah" face="AB" status="onTrack" size="xs" showName={false} />
            <div>
              <div style={{ fontSize: 13, lineHeight: '18px' }}>
                <b>Abdullah</b> <span style={{ color: 'var(--ink-muted)' }}>8:40pm</span>
              </div>
              <div style={{ marginTop: 6 }}>
                <VoiceNote from="Abdullah" seconds={48} onPlay={noop} />
              </div>
            </div>
          </div>
        </Card>

        <Card title="BottomNav" sub="Five text-only tabs" flush>
          <div style={{ paddingTop: 24 }}>
            <BottomNav />
          </div>
        </Card>

        <Card title="EmptyState" sub="Nothing here yet: a drawing, a sentence, and the next step when there is one">
          <EmptyState art="posts" action={<Button onClick={noop}>Write the first post</Button>}>Nothing has been posted here yet.</EmptyState>
          <EmptyState art="saved" action={<Button variant="secondary" onClick={noop}>Go to Community</Button>}>Nothing saved yet. Tap Save on a post to keep it here.</EmptyState>
          <EmptyState art="bell">Nothing yet. Your reminders and family news will show here.</EmptyState>
          <EmptyState art="family">We’ll match you with a buddy family within 24 hours.</EmptyState>
          <EmptyState art="coins">No coins yet. Your first come when a day closes on track.</EmptyState>
        </Card>

        <Card title="PostCard" sub="Rant, Du'a, Win and Deed" flush>
          {POSTS.map((p) => (
            <PostCard
              key={p.id}
              kind={p.kind}
              author={p.author}
              meta={[p.meta]}
              text={p.text}
              reacted={!!reacted[p.id]}
              othersCount={p.others}
              onReact={() => setReacted((r) => ({ ...r, [p.id]: !r[p.id] }))}
              onReply={noop}
              onShare={noop}
              onMore={noop}
              topReply={p.reply}
              replyCount={p.replies}
              onViewReplies={noop}
            />
          ))}
        </Card>
      </div>
    </main>
  );
}
