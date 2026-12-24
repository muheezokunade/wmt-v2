import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { onboardingRead } from '../../lib/onboardingState';
import { JoinError, joinSpace, rememberSpace, type JoinFailure } from '../../lib/spaces';
import { clearNext } from '../../app/next';
import { AuthScreen } from './AuthScreen';
import { WHY } from './inviteWords';
import { NotConfigured, Reconnecting, SendToSignIn, Waiting } from './Gate';
import s from './AuthScreen.module.css';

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
  const userId = useAuth().user?.id ?? null;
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
        // JOIN-ANSWERS: joining may have filled in the name from a saved place, so read the profile again too.
        // The welcome step too, as NoSpace does, so the gate knows where they go and no empty Today shows on the way.
        await Promise.all([
          userId && queryClient.prefetchQuery(onboardingRead(spaceId, userId)),
          queryClient.invalidateQueries({ queryKey: ['profile'], refetchType: 'all' }),
          queryClient.invalidateQueries({ queryKey: ['my-spaces'] }),
        ]);
        navigate('/today', { replace: true });
      })
      .catch((err: unknown) =>
        setFailure(err instanceof JoinError ? err.reason : err instanceof TypeError ? 'network' : 'unknown'),
      );
  }, [attempt, code, navigate, queryClient, userId]);

  if (!failure) {
    return <AuthScreen documentTitle="Joining" title="Joining…" lead="One moment while we add you to your group." />;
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
