import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { VIDEO_PARAM, howTo, type HowToId } from '../lib/howto';

/**
 * HOWTO-VIDEOS (#27, Reviewer 19 Dec). A video opens in a sheet through ?video=<id>, so the phone's back gesture
 * closes it, as does Escape, a tap outside or Close. The player is a plain <video>: inline on iPhone, the
 * browser's own controls, nothing loaded until play (preload="none"), the poster, English subtitles on by default
 * so it can be watched without sound, and no autoplay.
 */
export function useHowToVideo() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const open = howTo(params.get(VIDEO_PARAM));
  return {
    open,
    show(id: HowToId) {
      setParams((p) => { const next = new URLSearchParams(p); next.set(VIDEO_PARAM, id); return next; }, { state: { howto: id } });
    },
    close() {
      // Opened here: go back, so the back gesture and Close leave the same history. Arrived with ?video: drop it.
      if ((location.state as { howto?: string } | null)?.howto === open?.id) navigate(-1);
      else setParams((p) => { const next = new URLSearchParams(p); next.delete(VIDEO_PARAM); return next; }, { replace: true });
    },
  };
}

