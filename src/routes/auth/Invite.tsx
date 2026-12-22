import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { JoinError, joinSpace, rememberSpace, type JoinFailure } from '../../lib/spaces';
import { clearNext } from '../../app/next';
import { AuthScreen } from './AuthScreen';
import { NotConfigured, Reconnecting, SendToSignIn, Waiting } from './Gate';
import s from './AuthScreen.module.css';

const WHY: Record<JoinFailure, string> = {
  invite_not_found: "We couldn't find this invite. Check the link, or ask the person who sent it for a new one.",
  invite_expired: 'This invite has expired. Ask the person who sent it for a new link.',
  invite_used_up: 'This invite has been used as many times as it allows. Ask for a new link.',
  space_closed: 'This Space is not open right now.',
  space_full: "This Space is full right now. Tell the person who sent the link, so they can make room.",
  space_plan_ended: "This Space can't take new members right now. Speak to the person who sent the link.",
  removed: "You were removed from this Space, so this link can't add you back. Speak to the Space's admins.",
  deactivated: "Your membership here is inactive, so this link can't switch it back on. Contact WMT and an admin will.",
  network: 'No connection. Check your internet and try again.',
  unknown: 'Something went wrong on our side. Please try again in a moment.',
};

/** /invite/:code: sign in if needed, join the Space, land on Today (F-06). */
export function Component() {
  const { code = '' } = useParams();
  const auth = useAuth();
  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'loading') return <Waiting />;
  if (auth.status === 'reconnecting') return <Reconnecting />;
  if (auth.status === 'signed-out') return <SendToSignIn from={`/invite/${encodeURIComponent(code)}`} />;
  return <Join code={code} />;
}

function Join({ code }: { code: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState<JoinFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    // Once per attempt, even when React runs effects twice in development.
    if (started.current === attempt) return;
    started.current = attempt;
    clearNext();
    joinSpace(code)
      .then(async (spaceId) => {
        rememberSpace(spaceId);
        await queryClient.invalidateQueries({ queryKey: ['my-spaces'] });
        navigate('/today', { replace: true });
      })
      .catch((err: unknown) =>
        setFailure(err instanceof JoinError ? err.reason : err instanceof TypeError ? 'network' : 'unknown'),
      );
  }, [attempt, code, navigate, queryClient]);

  if (!failure) {
    return <AuthScreen documentTitle="Joining" title="Joining…" lead="One moment while we add you to your Space." />;
  }

  const retryable = failure === 'network' || failure === 'unknown';
  return (
    <AuthScreen documentTitle="Invite link" title="This invite link didn't work" compactTitle lead={WHY[failure]}>
      <div className={s.actions}>
        {retryable && (
          <button
            type="button"
            className={s.button}
            onClick={() => {
              setFailure(null);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        )}
        <a className={`${s.button} ${retryable ? s.glassButton : ''}`} href="/today">
          Open the app
        </a>
      </div>
    </AuthScreen>
  );
}
