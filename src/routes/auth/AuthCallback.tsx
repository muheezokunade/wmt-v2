import { Link, Navigate, useLocation } from 'react-router-dom';
import { callbackError, useAuth } from '../../lib/auth';
import { peekNext } from '../../app/next';
import { AuthScreen } from './AuthScreen';
import { NotConfigured } from './Gate';
import s from './AuthScreen.module.css';

/** Google sends members back here. The Supabase client finishes sign-in from the address. */
export function Component() {
  const auth = useAuth();
  const location = useLocation();
  const error = callbackError(location.search, location.hash);

  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'signed-in') return <Navigate to={peekNext()} replace />;
  if (auth.status === 'loading' && !error) {
    return <AuthScreen documentTitle="Signing in" title="Signing you in…" />;
  }
  return (
    <AuthScreen
      documentTitle="Sign in"
      title="Google sign-in didn't finish"
      compactTitle
      lead="Nothing was changed. Try again, or sign in with a code sent to your email."
    >
      <div className={s.actions}>
        <Link className={s.button} to="/signin" replace>
          Back to sign in
        </Link>
      </div>
    </AuthScreen>
  );
}
