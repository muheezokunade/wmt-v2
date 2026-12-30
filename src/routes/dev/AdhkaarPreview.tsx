import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { skyEnd, BottomNav, Button, Hero, Row, SubHeader, TabHeader, Tabs } from '../../components/ui';
import { SAMPLE } from './adhkaarSample';
import q from '../quran/Quran.module.css';
import s from './AdhkaarPreview.module.css';

const Icon = ({ d }: { d: ReactNode }) => <span className={s.icon} aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg></span>;
const MOON = <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.500 10.500z" />;
const HANDS = <><path d="M4 20h16" /><path d="M6 20v-6h12v6" /><path d="M7 14c0-3 2.200-4.500 5-6.500 2.800 2 5 3.500 5 6.500" /><path d="M12 7.500V4.500" /></>;
const HOME = <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></>;
const PLUS = <><circle cx="12" cy="12" r="8" /><path d="M12 8.500v7M8.500 12h7" /></>;
const TABS = [{ id: 'quran', label: "Qur'an" }, { id: 'adhkaar', label: 'Adhkaar' }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }];

/** A sketch for Muheez, 30 Dec 2026: Adhkaar as its own part of Grow. */
export function Component() {
  const { screen, at } = useParams();
  const go = useNavigate();
  const index = Number(at ?? 1);
  const [count, setCount] = useState(index === 1 ? 1 : 0);
  const item = SAMPLE[index] ?? SAMPLE[1]!;
  if (screen === 'done') return (
    <main className={s.done}>
      <span className={s.tick}><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500" /></svg></span>
      <h1>Morning adhkaar, done</h1>
      <p>May Allaah accept it from you.</p>
      <div className={s.panel}><Row title="Morning adhkaar" subline="Ticked on your Today page" tag="done" /></div>
      <div className={s.lead}><Button block className={s.big} onClick={() => go('/dev/adhkaar')}>Back to Grow</Button></div>
    </main>
  );
  if (screen === 'read') return <>
    <SubHeader title="Morning adhkaar" backTo="/dev/adhkaar" />
    <main className={s.read}>
      <div className={s.where}><span>7 of 19</span><div className={s.track}><span style={{ width: `${7 / 19 * 100}%` }} /></div></div>
      <div className={s.words}>
        <h2>{item.title}</h2>
        <p className={s.arabic} lang="ar" dir="rtl">{item.arabic}</p>
        <p className={s.latin}>{item.latin}</p>
        <p className={s.meaning}>{item.meaning}</p>
        <p className={s.source}>{item.source}</p>
      </div>
      <div className={s.foot}>
        <button type="button" className={s.side}>Back</button>
        <button type="button" className={s.count} style={{ ['--pct' as string]: count / item.times * 100 }}
          onClick={() => count + 1 >= item.times ? go('/dev/adhkaar/done') : setCount(count + 1)}
          aria-label={`Said ${count} of ${item.times}. Tap each time you say it.`}><b>{count}</b><span>of {item.times}</span></button>
        <button type="button" className={s.side}>Skip</button>
      </div>
    </main>
  </>;
  return (
    <div className={`${s.page} ${s.tab}`}>
      <TabHeader title="Grow" subline="Qur'an, adhkaar, learning and money" unread={0} />
      <Tabs label="Grow sections" tabs={TABS} value="adhkaar" onChange={() => undefined} />
      <div data-sky-end="" ref={skyEnd} className={q.hero}><Hero tint="quran" label="MORNING ADHKAAR" value={<>6<span className={q.heroUnit}>of 19</span></>} progress={6 / 19 * 100} tone="good">
        <div className={s.lead}><Button block className={s.big} onClick={() => go('/dev/adhkaar/read')}>Carry on</Button></div>
      </Hero></div>
      <div className={s.body}>
        <section className={`${s.panel} ${s.lift}`} aria-label="All adhkaar">
          <Row leading={<Icon d={MOON} />} title="Evening adhkaar" subline="19 adhkaar" onClick={() => undefined} />
          <Row leading={<Icon d={HANDS} />} title="After Salah" subline="13 adhkaar" onClick={() => undefined} />
          <Row leading={<Icon d={HOME} />} title="Everyday du’as" subline="Eating, leaving home, travel, sleep" onClick={() => undefined} />
        </section>
        <section className={s.panel} aria-label="Your day">
          <Row leading={<Icon d={PLUS} />} title="Put it on my Today page" subline="As one of your daily actions" onClick={() => undefined} />
        </section>
      </div>
      <BottomNav at="/grow" />
    </div>
  );
}
