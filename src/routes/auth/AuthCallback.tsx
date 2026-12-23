import { Link, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useMemo } from 'react';
import { callbackError, callbackFailure, forgetGoogleStart, useAuth } from '../../lib/auth';
import { peekNext } from '../../app/next';
import { AuthScreen } from './AuthScreen';
import { NotConfigured, Reconnecting } from './Gate';
import { warmJoin } from './warmJoin';
import s from './AuthScreen.module.css';

/** Google (and any old email link) sends members back here. The Supabase client finishes sign-in from the address. */
export function Component() {
  const auth = useAuth();
  const location = useLocation();
  const error = callbackError(location.search, location.hash);
  // #27 item 7: say which sign-in failed and what to do next.
  const failure = useMemo(() => callbackFailure(location.search, location.hash), [location.search, location.hash]);
  useEffect(() => () => forgetGoogleStart(), []);
  useEffect(() => warmJoin(), []);

  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'signed-in') return <Navigate to={peekNext()} replace />;
  if (auth.status === 'reconnecting' && !error) return <Reconnecting />;
  if (auth.status === 'loading' && !error) {
    return <AuthScreen documentTitle="Signing in" title="Signing you in…" />;
  }
  return (
    <AuthScreen
      documentTitle="Sign in"
      title={failure.title}
      compactTitle
      lead={failure.lead}
    >
      <div className={s.actions}>
        <Link className={s.button} to="/signin" replace>
          {failure.method === 'google' ? 'Sign in with an email code' : 'Get a new code'}
        </Link>
      </div>
    </AuthScreen>
  );
}
