import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Sheet } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import type { CoachAction, stepDay } from '../../lib/coachPlan';
import { ANCHORS, clock, type Goal } from '../../lib/goals';
import { Bubble, CoachIcon, Quiet, Sky, partIcon, type CoachIconName } from './CoachParts';
import g from './Goals.module.css';
import s from './Coach.module.css';

/**
 * COACH-BACK, "Back on track": after a hard week, one small step to start again. The member starts it. The app never offers it
 * because of what their days were like, and it's told nothing about them: not here, and not to the coach.
 */

const Row = ({ icon, title, children }: { icon: CoachIconName; title: string; children: ReactNode }) => (
  <>
    <span className={s.icon}><CoachIcon name={icon} /></span>
    <span><strong>{title}</strong><span>{children}</span></span>
    <ChevronIcon size={18} />
  </>
);

/** On the coach's first screen, for everybody, always in the same words. */
export const BackRow = () => <Link to="/goals/coach?back" className={s.row}><Row icon="sun" title="It’s been a hard week">Start again with one small step.</Row></Link>;

/** The first screen: what the coach can't see, and one goal's name if they want to say which. */
export function StartBack({ goals, about, onAbout }: { goals: Goal[]; about: string | null; onAbout: (id: string | null) => void }) {
  const [choosing, setChoosing] = useState(false);
  const chosen = goals.find((x) => x.id === about);
  return (
    <>
      <h2 className={s.lead}>Let’s start again, with one small step</h2>
      <p className={s.text}>Say as much or as little as you like. The coach can’t see how your week went, only what you type here.</p>
      {goals.length > 0 && <button type="button" className={s.row} onClick={() => setChoosing(true)}><Row icon="goal" title={chosen ? `About “${chosen.title}”` : 'Is it about one goal?'}>{chosen ? 'Only its name is sent.' : 'Optional. Only its name is sent.'}</Row></button>}
      {choosing && (
        <Sheet title="Is it about one goal?" closeLabel="Done" closeRow onClose={() => setChoosing(false)}><div className={s.look}>
          <p className={s.text}>Only the name you pick is sent.</p>
          <div className={s.titles} role="radiogroup" aria-label="Your goals">
            {[{ id: null, title: 'No, it’s everything' }, ...goals].map((x) => (
              <label key={x.id ?? 'none'} className={s.include}><input type="radio" name="coach-back-goal" checked={about === x.id} onChange={() => onAbout(x.id)} /><span>{x.title}</span></label>
            ))}
          </div>
        </div></Sheet>
      )}
    </>
  );
}

type Day = ReturnType<typeof stepDay>;
const when = (step: Pick<CoachAction, 'anchor' | 'at_time'>, day: Day) => [
  day === 'tomorrow' ? 'Tomorrow' : day === 'today' ? 'Today' : '',
  step.anchor === 'any_time' && day ? '' : step.anchor === 'at_time' && step.at_time ? clock(step.at_time) : ANCHORS.find((a) => a.id === step.anchor)?.label ?? '',
].filter(Boolean).join(' · ');

/** The end: one step, and nothing added to a goal. Both ways on are the app's own, and theirs to choose. */
export function BackStep({ step, day, heavy, say, canTalk, onTalk, onAdd, onDone, report }: {
  step: CoachAction; /** Which day it's for, as they read it now. */ day: Day; /** They said they're tired of everything. */ heavy: boolean; /** What the coach says about a change they asked for. */ say?: string; canTalk: boolean; onTalk: () => void;
  /** Not there when no goal of theirs can take an action. */ onAdd?: () => void; onDone: () => void; report?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div className={`${g.body} ${s.stack}`}>
      <Sky headingRef={heading} title="One small step"><p>{day ? `A place to begin ${day}.` : 'A place to begin.'}</p></Sky>
      {say && <Bubble><p>{say}</p></Bubble>}
      <div className={s.card}>
        <div className={`${s.step} ${s.only}`}>
          <span className={s.icon}><CoachIcon name={partIcon(step)} /></span>
          <div>
            <span className={s.when}>{when(step, day)}</span>
            <p className={s.stepName}>{step.title}</p>
            <p className={s.reason}>{step.reason}</p>
          </div>
        </div>
      </div>
      <Button block onClick={onDone}>Okay, I’ll start there</Button>
      {canTalk && <button type="button" className={s.soft} onClick={onTalk}>Ask the coach to change it</button>}
      <p className={s.note}>This isn’t added to your goals, so there’s nothing extra to tick.</p>
      <h3 className={s.label}>If it would help</h3>
      <div className={s.ways}>
        <Link to="/you/grace/comeback" className={s.row}><Row icon="goal" title="Put up to three actions first">Comeback mode, for three days. Everything else still counts as normal.</Row></Link>
        {onAdd && <button type="button" className={s.row} onClick={onAdd}><Row icon="pen" title="Add this step to a goal">It becomes an action for every day.</Row></button>}
      </div>
      {heavy && <Quiet />}
      {report}
    </div>
  );
}

/** A death, an illness, a very hard time: a few kind words, and no step. */
export function BackRest({ say, onDone, report }: { say: string; onDone: () => void; report?: ReactNode }) {
  return (
    <div className={`${g.body} ${s.stack} ${s.rest}`} role="status">
      <Bubble><p>{say}</p></Bubble>
      <Button block onClick={onDone}>Close the coach</Button>
      <Link to="/you/grace" className={s.row}><Row icon="moon" title="Leave and pauses">If you need some days off from WMT.</Row></Link>
      <Quiet />
      {report}
    </div>
  );
}

/** Which goal the step goes on. The next screen shows it before anything is added. */
export const ChooseGoal = ({ goals, onChoose, onClose }: { goals: Goal[]; onChoose: (goal: Goal) => void; onClose: () => void }) => (
  <Sheet title="Which goal?" closeLabel="Close" closeRow onClose={onClose}><div className={s.look}>
    <div className={s.ways}>
      {goals.map((x) => <button key={x.id} type="button" className={s.row} onClick={() => onChoose(x)}><Row icon="goal" title={x.title}>{x.actions.length === 1 ? '1 action now' : `${x.actions.length} actions now`}</Row></button>)}
    </div>
  </div></Sheet>
);
