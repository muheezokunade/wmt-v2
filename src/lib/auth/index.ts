// Sign-in (F-06), kept in one module so it can be swapped (F-11).
export { AuthProvider } from './AuthProvider';
export { AuthContext, useAuth, type AuthState } from './context';
export {
  SignInError,
  accessToken,
  callbackError,
  currentUser,
  freshAccessToken,
  sendCode,
  signInWithGoogle,
  signOut,
  verifyCode,
  type AuthFailure,
  type AuthUser,
} from './session';
export { REMEMBER_DAYS } from './storage';
