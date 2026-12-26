import type { ReactNode } from 'react';
import { Button, SubHeader, TextButton } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { FOCUS } from '../../lib/starterPlan';
import type { PlanAction } from '../../lib/coachPlan';
import { PlanSteps } from '../goals/CoachPlan';
import { Bubble, CoachIcon, areaIcon, type CoachIconName } from '../goals/CoachParts';
import g from '../goals/Goals.module.css';
import s from '../goals/Coach.module.css';

/**
 * COACH-RAMADAN: pictures only, with nothing behind the buttons. A plan of small daily actions that starts on 1 Ramadan and ends
 * with Ramadan. The dates are typed here for the drawing; the real ones come from private.ramadan_periods. The khatm and the last ten
 * nights are the Qur'an's own page (Claude 4), with the same crescent.
 *   /dev/coach/ramadan-way, -start, -chat, -plan, -saved
 */
const none = () => undefined;
const Row = ({ icon, title, children }: { icon: CoachIconName; title: string; children: ReactNode }) => (
  <button type="button" className={s.row}>
    <span className={s.icon}><CoachIcon name={icon} /></span><span><strong>{title}</strong><span>{children}</span></span><ChevronIcon size={18} />
  </button>
);
const Crescent = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className={s.night}><div><h2>{title}</h2><p>{children}</p></div></div>
);
const ACTIONS: PlanAction[] = [
  { title: 'Read 2 pages before suhoor', reason: 'You said you’re up by 4:30 and the house is quiet.', schedule: 'daily', days: null, anchor: 'at_time', at_time: '04:30', must: false },
  { title: 'Call my mother', reason: 'You said you’re home from work by then.', schedule: 'days', days: [0, 3, 5], anchor: 'after_asr', at_time: null, must: false },
  { title: 'Write one line about my day', reason: 'It’s small enough for a tired evening.', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null, must: false },
];

function Screen({ title = 'Ramadan', children, foot, stack }: { title?: string; children: ReactNode; foot?: ReactNode; stack?: boolean }) {
  return (
    <div className={`${s.look} ${s.page}`} style={{ maxWidth: 640, marginInline: 'auto' }}>
      <SubHeader title={title} subline="An AI, not a person. It can be wrong." onBack={none} action={{ label: 'About', onClick: none }} />
      <div className={`${g.body} ${stack ? s.stack : s.chat}`}>{children}</div>
      {foot}
    </div>
  );
}
const Box = ({ words, left }: { words: string; left?: string }) => (
  <div className={`${g.saveBar} ${s.composer}`} data-save-bar="">
    <div className={s.box}><textarea rows={left ? 1 : 2} aria-label={words} placeholder={words} /><button type="button" className={s.send} aria-label="Send" disabled><CoachIcon name="send" /></button></div>
    {left && <p className={s.left}>{left}</p>}
  </div>
);

export function CoachRamadanPreview({ state }: { state: string }) {
  if (state === 'way') return (
    <Screen title="Plan with me" foot={<Box words="What do you want, and what are your days like?" />}>
      <h2 className={s.lead}>What would you like to work on in February?</h2>
      <div className={s.areas} role="group" aria-label="Areas">{FOCUS.map((f) => <button key={f.id} type="button" className={s.area} aria-pressed={false}><CoachIcon name={areaIcon(f.id)} />{f.label}</button>)}</div>
      <Row icon="moon" title="Plan for Ramadan">Expected Monday 8 February. A few small actions for each day.</Row>
      <Row icon="goal" title="Goals I already have">Optional. Tell the coach, so it won’t repeat them.</Row>
      <Row icon="sun" title="It’s been a hard week">Start again with one small step.</Row>
    </Screen>
  );
  if (state === 'start') return (
    <Screen stack foot={<Box words="What would you like to do, and when are your days quiet?" />}>
      <Crescent title="Plan for Ramadan">Expected Monday 8 February, if the moon is seen</Crescent>
      <p className={s.text}>Your days will be different. Tell the coach about suhoor, work and your evenings, and it’ll suggest actions that fit.</p>
      <Row icon="quran" title="Reading the Qur’an?">Plan a khatm and the last ten nights on its own page.</Row>
      <p className={s.note}>The coach can’t tell you who should fast or how. If you’re ill, ask your doctor and someone of knowledge.</p>
    </Screen>
  );
  if (state === 'chat') return (
    <Screen foot={<Box words="Or type your answer" left="Up to 7 more answers in this chat" />}>
      <ol className={s.turns}><li>
        <p className={s.said}>I want to read a little and call my mother more. I work 8 to 4.</p>
        <Bubble><p>Those fit well together. When is your day quiet in Ramadan?</p></Bubble>
      </li></ol>
      <div className={s.picks}><div role="group" aria-label="Quick answers">{['Before suhoor', 'After work', 'After iftar'].map((x) => <button key={x} type="button" className={s.pick}>{x}</button>)}</div></div>
    </Screen>
  );
  if (state === 'saved') return (
    <Screen title="Plan with me" stack>
      <Crescent title="Saved, in shaa Allaah">Your Ramadan plan starts on Monday 8 February, if the moon is seen.</Crescent>
      <p className={s.text}>You’ll see its actions on Today from the first day. Until then, nothing changes, and nothing counts.</p>
      <Button block onClick={none}>See my goals</Button>
      <p className={s.under}><TextButton onClick={none}>Plan another goal</TextButton></p>
    </Screen>
  );
  return (
    <Screen title="Your plan" stack>
      <Crescent title="A steady Ramadan">“I want to stay close to my mother.”</Crescent>
      <h3 className={s.label}>Your day in Ramadan</h3>
      <div className={s.card}><PlanSteps actions={ACTIONS} unit="days" sister={false} onChange={none} /></div>
      <p className={s.note}>Taraweeh shows on Today each night of Ramadan, as a bonus.</p>
      <div className={s.two}>
        <div className={s.cell}><strong>Mon 8 Feb</strong><span>expected first day</span></div>
        <div className={s.cell}><strong>Mon 8 Mar</strong><span>expected last day</span></div>
      </div>
      <p className={s.note}>If the moon changes the dates, your plan moves with them. It ends with Ramadan, so there’s nothing to do at the end of February.</p>
      <Button block onClick={none}>Save my Ramadan plan</Button>
      <button type="button" className={s.soft}>Ask the coach to change it</button>
      <p className={s.note}>Tap anything to change it. None of these is a MUST unless you make it one.</p>
      <p className={s.under}><TextButton className={s.quiet} onClick={none}>Throw it away</TextButton></p>
    </Screen>
  );
}
