import { notLoaded } from '../../lib/loaded';
import { Fragment, useEffect, useRef, useState } from 'react';
import { LoadError, Button, ButtonLink, ScreenSkeleton } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useShareCard } from '../../components/useShareCard';
import { myDays } from '../../lib/cardData';
import { storyDays, storyWeek, useWeeklyStory, weekday, type WeeklyStory } from '../../lib/weeklyStory';
import { weeklyStoryCard } from '../../lib/weeklyStoryCard';
import type { CardPerson } from '../../lib/cardCanvas';
import { onTrack, type CardDay } from '../../lib/shareCard';
import s from './Story.module.css';

const labels = ['The week', 'Your family', 'Your best moment', 'What happened', 'Your next week'];
const questions = [
  'What worked?',
  'Where did you fall short?',
  'What pattern did you notice?',
  'What is one change you’ll make next week?',
];

function savedAnswers(key: string | undefined): string[] {
  if (key) {
    try {
      const found: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
      if (Array.isArray(found) && found.length === questions.length && found.every((value) => typeof value === 'string')) return found;
    } catch {
      // The story still works if browser storage is unavailable.
    }
  }
  return questions.map(() => '');
}

export function Story({ story, back, storageKey, loadDays, sample }: {
  story: WeeklyStory; back: string; storageKey?: string;
  loadDays?: () => Promise<CardDay[]>;
  /** A made-up member, for the preview page. */
  sample?: CardPerson;
}) {
  const [card, setCard] = useState(0);
  const [answers, setAnswers] = useState(() => savedAnswers(storageKey));
  const { share, sheet } = useShareCard(sample);
  const [storageError, setStorageError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [card]);

  function move(to: number) {
    setCard(to);
  }

  function answer(index: number, value: string) {
    const updated = answers.map((previous, i) => i === index ? value : previous);
    setAnswers(updated);
    if (!storageKey) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(updated));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  // STORY-APART: from the prayers' start date they aren't actions.
  const prayerSummary = story.prayers_total > 0 ? `${story.prayers_done} of ${story.prayers_total} ${story.prayers_apart ? 'prayers' : 'prayer actions'} ticked` : '';
  const stepSummary = story.steps === undefined ? '' : `walked ${story.steps.toLocaleString('en-GB')} steps`;
  const range = storyWeek(story.week_start, story.week_end);
  // N-19: a week with no tracked day. From the prayers' start date a tracked week can have no average (every day missed for a
  // prayer), so the story says how many days it tells.
  const empty = (story.days_tracked ?? (story.average === null ? 0 : 1)) === 0;
  // A week that closed at 0% is said, but not offered as something to share.
  const worthSharing = !empty && (story.average ?? 0) > 0;
  const inWeek = (d: CardDay) => d.day >= story.week_start && d.day <= story.week_end;
  // N-28: the seven days, drawn in the gap under the headline.
  const [weekDays, setWeekDays] = useState<CardDay[] | null>(null);
  // Once per week shown: the loader is a new function on every render.
  const loader = useRef(loadDays);
  loader.current = loadDays;
  useEffect(() => {
    if (!loader.current || empty) return undefined;
    let gone = false;
    loader.current().then((d) => { if (!gone) setWeekDays(d); }, () => undefined);
    return () => { gone = true; };
  }, [story.week_start, empty]);

  // Null until her days are read, or if they don't agree with the figure (the Sunday still open).
  const good = weekDays?.filter((d) => inWeek(d) && onTrack(d.status)).length ?? 0;
  const tracked = weekDays && good === story.days_on_track ? good + weekDays.filter((d) => inWeek(d) && d.status === 'missed').length : 0;
  return (
    <section className={s.screen} aria-label="Weekly story">
      <div className={s.frame}>
        <header>
          <nav className={s.progress} aria-label="Story cards">
            {labels.map((label, index) => (
              <button key={label} type="button" data-filled={index <= card} aria-label={`Card ${index + 1}: ${label}`}
                aria-current={index === card ? 'step' : undefined} onClick={() => move(index)} />
            ))}
          </nav>
          <div className={s.top}>
            <strong>Your week · {range}</strong>
            {/* N-19, N-28: a 44 px close with a 20 px mark, not a 10 px glyph. */}
            <ButtonLink variant="soft" to={back} aria-label="Close weekly story" className={s.close}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </ButtonLink>
          </div>
        </header>
        <div className={s.content}>
          <h1 tabIndex={-1} ref={heading} className={s.kicker}>{card + 1} of 5 · {labels[card]}</h1>
          {card === 0 && (empty ? (
            // N-19: nothing tracked is said plainly, not shown as a result to share.
            <>
              <p className={s.headline}>Nothing was tracked this week.</p>
              <p className={s.detail}>Your next week starts fresh.</p>
            </>
          ) : (
            <>
              {/* N-28: "5 of 6 days on track" in one style, then the best day as its own sentence. */}
              {/* TEN-DAYS: out of the days that counted. Someone who started on Thursday has done 3 of 4, not 3 of 7. */}
              <p className={s.stat}><strong>{story.days_on_track}</strong> {tracked ? `of ${tracked} ` : ''}{(tracked || story.days_on_track) === 1 ? 'day' : 'days'} on track</p>
              {story.best_day && <p className={s.headline}>Your best day was {weekday(story.best_day)}.</p>}
              {weekDays && <WeekDots days={weekDays} start={story.week_start} end={story.week_end} />}
              {story.average !== null && <p className={s.detail}>{story.average}% average across your tracked days.</p>}
              {(prayerSummary || stepSummary) && <p className={s.detail}>{[prayerSummary, stepSummary].filter(Boolean).join(' · ')}.</p>}
            </>
          ))}
          {card === 1 && (
            <>
              <p className={s.headline}>{story.has_family ? 'You showed up together.' : 'Your family will show here.'}</p>
              <p className={s.detail}>{story.family_average !== null ? `Your family averaged ${story.family_average}%.` : 'Your family average will appear once there are shared results.'}</p>
            </>
          )}
          {card === 2 && (
            <>
              <p className={s.headline}>{story.best_moment ?? 'What moment are you grateful for?'}</p>
              <p className={s.detail}>{story.best_moment ? 'From your evening reflection.' : 'You can write a gratitude line when you close your day.'}</p>
            </>
          )}
          {card >= 3 && (
            <div className={s.questions}>
              {storageError && <p className={s.detail}>Your browser couldn’t save these answers.</p>}
              {(card === 3 ? [0, 1] : [2, 3]).map((index) => (
                <Fragment key={index}>
                  <label htmlFor={`story-answer-${index}`}>{questions[index]}</label>
                  <textarea id={`story-answer-${index}`} placeholder="You can leave this blank" maxLength={1000} rows={3} value={answers[index]} onChange={(event) => answer(index, event.target.value)} />
                </Fragment>
              ))}
            </div>
          )}
        </div>
        <footer>
          <p className={s.detail} role="status">{['Next: your family, your best moment, then a few questions', 'Next: your best moment', 'Next: reflect on the week', 'Next: make a plan for the week ahead', 'Take one small change into your week.'][card]}</p>
          <div className={s.actions}>
            {worthSharing && <Button variant="secondary" onClick={() => share(async () => weeklyStoryCard(story, loadDays ? await loadDays() : []))}>Share</Button>}
            {card === labels.length - 1 ? <ButtonLink to={back}>Done</ButtonLink> : <Button onClick={() => move(card + 1)}>Next</Button>}
          </div>
        </footer>
      </div>
      {sheet}
    </section>
  );
}

export function Component() {
  const space = useSpace();
  const user = useAuth().user?.id;
  const query = useWeeklyStory(space.id, user);
  const story = query.data;
  if (!story) {
    return <div className={s.status}><ButtonLink to="/today" variant="secondary">Back to Today</ButtonLink>
      {notLoaded(query) ? <LoadError what="your week" reads={[query]} /> : <ScreenSkeleton label="Loading your week" rows={3} />}
    </div>;
  }

  const key = `wmt.weekly-story.${space.id}.${user}.${story.week_start}`;
  return <Story key={key} story={story} back="/today" storageKey={key}
    loadDays={() => myDays(space.id, user ?? null, story.week_start, story.week_end)} />;
}

/** N-28: the week's days as dots (seven; six the first week from the prayers' start date): filled on track, a ring for a missed
 * day, faint for the rest. */
function WeekDots({ days, start, end }: { days: CardDay[]; start: string; end: string }) {
  const byDay = new Map(days.map((d) => [d.day, d.status]));
  const seven = storyDays(start, end);
  const word = (status: string | undefined) => (status && onTrack(status) ? 'on track' : status === 'missed' ? 'missed' : 'not tracked');
  return (
    <ul className={s.dots} aria-label={`Your ${['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][seven.length] ?? seven.length} days`}>
      {seven.map((day) => {
        const status = byDay.get(day);
        const kind = status && onTrack(status) ? 'on' : status === 'missed' ? 'missed' : 'off';
        return (
          <li key={day} data-day={kind} aria-label={`${weekday(day)}: ${word(status)}`}>
            <span className={s.dot} aria-hidden="true" />
            <span className={s.dotDay} aria-hidden="true">{weekday(day).slice(0, 1)}</span>
          </li>
        );
      })}
    </ul>
  );
}
