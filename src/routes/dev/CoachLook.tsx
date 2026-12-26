import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { BackIcon, ChevronIcon, PlusIcon } from '../../components/ui/icons';
import s from './CoachLook.module.css';

const I = ({ d }: { d: ReactNode }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const spark = <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 16.5v4M16.5 18.5h4" />;
const sun = <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></>;
const moon = <path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" />;
const dusk = <><path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M5.5 9.5l1.6 1.6M18.5 9.5l-1.6 1.6M7 21h10" /></>;
const send = <path d="M12 19V5M6 11l6-6 6 6" />;
const lock = <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>;
const out = <><path d="M4 12h12M11 7l5 5-5 5" /><path d="M20 4v16" /></>;
const pen = <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />;
const book = <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.500 2-1.5 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500V19.500" />;
const run = <path d="M3 12h4l2.500-6 4 12 2.500-6h5" />;
const cap = <path d="M2.500 9.500L12 5l9.500 4.500L12 14zM6.500 11.500V16c3 2.500 8 2.500 11 0v-4.500" />;
const bag = <><rect x="3.500" y="8" width="17" height="11.500" rx="2.500" /><path d="M9 8V5.500h6V8M3.500 13h17" /></>;
const shop = <path d="M4 10v9.500h16V10M3 10l2-5.500h14L21 10M9.500 19.500V14h5v5.500M3 10h18" />;
const coin = <><circle cx="12" cy="12" r="8" /><path d="M12 8v8M9.500 10h5M9.500 14h5" /></>;
const home = <path d="M4 11l8-6.500 8 6.500v8.500H4zM10 19.500V14h4v5.500" />;
const heart = <path d="M12 19.500S4 14.500 4 9.200A4.200 4.200 0 0 1 12 7.500a4.200 4.200 0 0 1 8 1.700c0 5.300-8 10.300-8 10.300z" />;
const goalIcon = <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.500" /></>;

const Top = ({ title, about = true }: { title: string; about?: boolean }) => (
  <header className={s.top}><button className={s.back} aria-label="Back"><BackIcon /></button><div><h1>{title}</h1>{about && <p>An AI, not a person. It can be wrong.</p>}</div>{about && <button className={s.ghost}>About</button>}</header>
);
const Fact = ({ d, b, children }: { d: ReactNode; b: string; children: ReactNode }) => <div className={s.fact}><span className={s.icon}><I d={d} /></span><div><b>{b}</b><span className={s.t}>{children}</span></div></div>;
const Step = ({ d, when, b, r }: { d: ReactNode; when: string; b: string; r: string }) => <div className={s.step}><span className={s.icon}><I d={d} /></span><div><span className={s.when}>{when}</span><b>{b}</b><span className={s.r}>{r}</span></div><span className={s.chev}><ChevronIcon /></span></div>;
const Coach = ({ children }: { children: ReactNode }) => <div className={s.coach}><span className={s.face}><I d={spark} /></span><p>{children}</p></div>;
const Box = ({ children }: { children: ReactNode }) => <div className={s.box}><p>{children}</p><button className={s.send} aria-label="Send"><I d={send} /></button></div>;

export function CoachLook() {
  const { screen = 'first' } = useParams();
  if (screen === 'first') return (
    <div className={s.page}>
      <Top title="Plan with me" about={false} />
      <div className={s.cover}><div className={s.words}><h2>Say what you want. Leave with a plan.</h2><p>The coach asks about your days, then suggests small actions. You decide what to keep.</p></div></div>
      <h3 className={s.label}>Before you start</h3>
      <div className={s.card}>
        <Fact d={spark} b="It’s an AI, not a person">It can be wrong. It gives no religious rulings, and no medical, legal or money advice.</Fact>
        <Fact d={out} b="What you type goes to Anthropic">Their AI writes the replies, outside Nigeria. They delete it within 30 days, or up to 2 years if their safety checks flag it.</Fact>
        <Fact d={lock} b="In WMT, only you see it">Admins can’t open it in the app. We delete each chat after 30 days, or at once when you tap Stop.</Fact>
        <Fact d={pen} b="Leave out names and health details">We take out the emails, phone numbers and links we recognise. A name you type is sent.</Fact>
        <button className={s.more}>Read all of it</button>
      </div>
      <div className={s.card}>
        <label className={s.tick}><input type="checkbox" defaultChecked /><span>I’m 18 or older.</span></label>
        <label className={s.tick}><input type="checkbox" defaultChecked /><span>I agree that what I type here, including anything I say about my religion or my health, is sent to Anthropic outside Nigeria.</span></label>
      </div>
      <button className={s.main}>Agree and start</button>
      <p className={s.under}>No thanks, I’ll write my own goal</p>
    </div>
  );
  if (screen === 'start') return (
    <div className={`${s.page} ${s.full}`}>
      <Top title="Plan with me" />
      <div className={s.talk}>
        <h2 className={s.h}>What would you like to work on in January?</h2>
        <div className={s.areas}>
          {([['Pray on time', dusk], ['Qur’an', book], ['Fitness', run], ['Study', cap], ['Career', bag], ['Business', shop], ['Finances', coin], ['Family', home], ['Sleep', moon], ['Character', heart]] as const).map(([n, d]) => <button key={n} className={`${s.area} ${n === 'Study' ? s.on : ''}`}><I d={d} />{n}</button>)}
        </div>
        <div className={s.row}><span className={s.icon}><I d={goalIcon} /></span><div><b>Goals I already have</b><span className={s.t}>Optional. Tell the coach, so it won’t repeat them.</span></div><ChevronIcon /></div>
      </div>
      <div className={s.foot}><Box>What do you want, and what are your days like?</Box></div>
    </div>
  );
  if (screen === 'chat') return (
    <div className={`${s.page} ${s.full}`}>
      <Top title="Plan with me" />
      <div className={s.talk}>
        <p className={s.me}>I want to read more. I work 8 to 6 and by night I’m too tired.</p>
        <Coach>That’s a full day. Is there a quiet moment before work, or on the way there?</Coach>
        <p className={s.me}>On the bus. Nobody needs me there.</p>
        <Coach>Good, let’s use the bus. What usually gets in the way in the evenings?</Coach>
        <div className={s.picks}>{['My phone', 'I’m tired', 'The children'].map((x) => <button key={x} className={s.pick}>{x}</button>)}</div>
      </div>
      <div className={s.foot}><Box>Or type your answer</Box><p className={s.tiny}>Up to 6 more answers in this chat</p></div>
    </div>
  );
  return (
    <div className={s.page}>
      <Top title="Your plan" />
      <div className={`${s.cover} ${s.low}`}><div className={s.words}><h2>Read more this month</h2><p>“I want my evenings back”</p></div></div>
      <h3 className={s.label}>Your day</h3>
      <div className={s.card}>
        <div className={s.steps}>
          <Step d={sun} when="Morning · weekdays" b="Read for 10 minutes on the bus" r="You said the bus to work is the one time nobody needs you." />
          <Step d={dusk} when="Evening · Sunday and Wednesday" b="Write one line about what I read" r="A small way to see it adding up." />
          <Step d={moon} when="After Isha · every day" b="Put my phone in another room" r="You said it eats your evenings. This makes room for the book." />
        </div>
        <button className={s.soft}><PlusIcon />Add an action</button>
      </div>
      <div className={s.two}><div className={s.cell}><strong>61</strong><span>actions to tick in January</span></div><div className={s.cell}><strong>Fri 1 Jan</strong><span>the day it starts</span></div></div>
      <button className={s.main}>Save to January</button>
      <button className={s.soft}>Ask the coach to change it</button>
      <p className={s.note}>Tap anything to change it. None of these is a MUST unless you make it one.</p>
    </div>
  );
}
