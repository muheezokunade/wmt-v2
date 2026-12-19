import { SubHeader } from '../../components/ui';
import { HowToSheet } from '../../components/HowTo';
import { useHowToVideo } from '../../components/useHowToVideo';
import { useSpace } from '../../app/space';
import { howToFiles, howTosFor, lengthLabel } from '../../lib/howto';
import s from './HowTo.module.css';

/**
 * You › How-to videos (HOWTO-VIDEOS, #27 Reviewer 19 Dec): every video as a poster with its title and length; a tap
 * plays it in a sheet. The two admin videos show only to the Space's owner and admins.
 */
export function Component() {
  const space = useSpace();
  const isAdmin = space.role === 'owner' || space.role === 'admin';
  const { open, show, close } = useHowToVideo();
  const videos = howTosFor(isAdmin);
  return (
    <>
      <SubHeader title="How-to videos" subline="Signing in, Today, goals and more" backTo="/you" />
      <div className={s.body}>
        <p className={s.lead}>Short videos with subtitles, so you can watch without sound.</p>
        <ul className={s.list} aria-label="How-to videos">
          {videos.map((v) => (
            <li key={v.id}>
              <button type="button" className={s.item} onClick={() => show(v.id)}>
                <img className={s.poster} src={howToFiles(v.id).poster} alt="" width={72} height={128} loading="lazy" />
                <span className={s.text}>
                  <span className={s.title}>{v.title}</span>
                  <span className={s.length}>{lengthLabel(v.seconds)}{v.admins ? ' · admins' : ''}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {open && (isAdmin || !open.admins) && <HowToSheet id={open.id} onClose={close} />}
    </>
  );
}
