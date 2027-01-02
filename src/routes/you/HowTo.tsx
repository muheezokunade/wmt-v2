import { SubHeader } from '../../components/ui';
import { HowToSheet } from '../../components/HowTo';
import { useHowToVideo } from '../../components/useHowToVideo';
import { useSpace } from '../../app/space';
import { HOWTO_SECTIONS, howToFiles, howTosFor, lengthInWords, type HowTo } from '../../lib/howto';
import { apartOn, howToApartLine, usePrayersApartFrom, usePrayersCompulsory } from '../../lib/prayersApartDay';
import { isoDate } from '../../lib/goals';
import s from './HowTo.module.css';

/**
 * You › How-to videos (HOWTO-VIDEOS, #27 Reviewer 19 Dec): every video as a poster with its title and length; a tap
 * plays it in a sheet. NEW-GUIDE (31 Dec): the guide films, under a heading for each part of WMT. The two admin videos show
 * only to the Space's owner and admins.
 */
export function Component() {
  const space = useSpace();
  const isAdmin = space.role === 'owner' || space.role === 'admin';
  const { open, show, close } = useHowToVideo();
  const videos = howTosFor(isAdmin);
  // SAYS-OTHERWISE 11 to 14 (Reviewer, c697): the videos keep their voice; from the start date, one line says what changed.
  const apartFrom = usePrayersApartFrom(space.id).data;
  const compulsory = usePrayersCompulsory(space.id);
  const apart = apartFrom && apartOn(apartFrom, isoDate(new Date())) ? apartFrom : null;
  // P-42: the admin videos under their own heading, last, and only for admins.
  const admins = videos.filter((v) => v.admins);
  const list = (items: HowTo[], label: string) => (
    <ul className={s.list} aria-label={label}>
      {items.map((v) => (
        <li key={v.id}>
          <button type="button" className={s.item} onClick={() => show(v.id)}>
            {/* N-81: a clear play mark on the poster, and "Watch" at the end of the row. */}
            <span className={v.admins ? s.tall : s.thumb} aria-hidden="true">
              <img className={s.poster} src={howToFiles(v.id).poster} alt="" width={v.admins ? 72 : 640} height={v.admins ? 128 : 360} loading="lazy" />
              <span className={s.play}><PlayIcon /></span>
            </span>
            <span className={s.text}>
              <span className={s.title}>{shownTitle(v)}</span>
              <span className={s.length}>{lengthInWords(v.seconds)}</span>
            </span>
            <span className={s.watch} aria-hidden="true">Watch</span>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <SubHeader title="How-to videos" subline="Signing in, Today, goals and more" backTo="/you" />
      <div className={s.body}>
        <p className={s.lead}>Short videos with subtitles, so you can watch without sound.</p>
        {apart && <p className={s.lead}>{howToApartLine(apart, compulsory)}</p>}
        {HOWTO_SECTIONS.map((section, i) => (
          <section key={section} aria-labelledby={`howto-${i}`}>
            <h2 id={`howto-${i}`} className={s.h2}>{section}</h2>
            {list(videos.filter((v) => v.section === section), section)}
          </section>
        ))}
        {admins.length > 0 && (
          <section aria-labelledby="howto-admins">
            <h2 id="howto-admins" className={s.h2}>For admins</h2>
            {list(admins, 'How-to videos for admins')}
          </section>
        )}
      </div>
      {open && (isAdmin || !open.admins) && <HowToSheet id={open.id} onClose={close} />}
    </>
  );
}

/** P-42: under "For admins", the "Admin:" prefix goes. */
const shownTitle = (v: HowTo) => (v.admins ? v.title.replace(/^Admin:\s*/, '').replace(/^./, (c) => c.toUpperCase()) : v.title);

const PlayIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" /></svg>
);
