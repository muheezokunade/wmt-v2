import { Fragment, useEffect, useRef, useState } from 'react';
import { Button, ButtonLink } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { shareCard } from '../../lib/shareCard';
import { storyWeek, useWeeklyStory, weekday, weeklyStoryCard, type WeeklyStory } from '../../lib/weeklyStory';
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

export function Story({ story, back, storageKey }: { story: WeeklyStory; back: string; storageKey?: string }) {
  const [card, setCard] = useState(0);
  const [answers, setAnswers] = useState(() => savedAnswers(storageKey));
  const [shareStatus, setShareStatus] = useState('');
  const [sharing, setSharing] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [card]);

  function move(to: number) {
    setShareStatus('');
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

  async function share() {
    setSharing(true);
    setShareStatus('');
    try {
      const result = await shareCard(weeklyStoryCard(story));
      if (result === 'saved') setShareStatus('Week summary saved as an image.');
    } catch {
      setShareStatus('Couldn’t share your week. Try again.');
    } finally {
      setSharing(false);
    }
  }

  const prayerSummary = story.prayers_total > 0 ? `${story.prayers_done} of ${story.prayers_total} prayer actions ticked` : '';
  const stepSummary = story.steps === undefined ? '' : `walked ${story.steps.toLocaleString('en-GB')} steps`;
  const range = storyWeek(story.week_start, story.week_end);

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
            <ButtonLink variant="soft" to={back} aria-label="Close weekly story">×</ButtonLink>
          </div>
        </header>
        <div className={s.content}>
          <h1 tabIndex={-1} ref={heading} className={s.kicker}>{card + 1} of 5 · {labels[card]}</h1>
          {card === 0 && (
            <>
              <p className={s.stat}><strong>{story.days_on_track}</strong> of 7 days</p>
              <p className={s.headline}>on track.{story.best_day && ` Your best day was ${weekday(story.best_day)}.`}</p>
              {story.average !== null && <p className={s.detail}>{story.average}% average across your tracked days.</p>}
              {(prayerSummary || stepSummary) && <p className={s.detail}>{[prayerSummary, stepSummary].filter(Boolean).join(' · ')}.</p>}
            </>
          )}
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
              <p className={s.detail}>{storageError ? 'Your browser couldn’t save these answers.' : 'Your answers stay on this device.'}</p>
              {(card === 3 ? [0, 1] : [2, 3]).map((index) => (
                <Fragment key={index}>
                  <label htmlFor={`story-answer-${index}`}>{questions[index]}</label>
                  <details><summary>What’s this?</summary><p>Write a short answer for yourself. You can leave it blank.</p></details>
                  <textarea id={`story-answer-${index}`} maxLength={1000} rows={3} value={answers[index]} onChange={(event) => answer(index, event.target.value)} />
                </Fragment>
              ))}
            </div>
          )}
        </div>
        <footer>
          <p className={s.detail} role="status">{shareStatus || ['Next: your family, your best moment, then a few questions', 'Next: your best moment', 'Next: reflect on the week', 'Next: make a plan for the week ahead', 'Take one small change into your week.'][card]}</p>
          <div className={s.actions}>
            <Button variant="secondary" disabled={sharing} onClick={() => void share()}>Share</Button>
            {card === labels.length - 1 ? <ButtonLink to={back}>Done</ButtonLink> : <Button onClick={() => move(card + 1)}>Next</Button>}
          </div>
        </footer>
      </div>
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
      <p role={query.isError ? 'alert' : 'status'}>{query.isError ? 'Couldn’t load your week.' : 'Loading your week…'}</p>
      {query.isError && <Button onClick={() => void query.refetch()}>Retry</Button>}
    </div>;
  }

  const key = `wmt.weekly-story.${space.id}.${user}.${story.week_start}`;
  return <Story key={key} story={story} back="/today" storageKey={key} />;
}
