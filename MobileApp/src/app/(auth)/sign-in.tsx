import { AuthGate } from '@/screens/auth/AuthScreens';

/** Sign-in, first PIN, unlock and "connect and sign in" (MOB-AUTH-01..06). */
export default function SignInRoute() {
  return <AuthGate />;
}
