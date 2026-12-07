import { SUPPORT_EMAIL } from '@hangout/shared';

export type AuthFailure = { status?: number; code?: string };

export const GENERIC = `Something went wrong. Please try again, or contact ${SUPPORT_EMAIL}.`;
export const TOO_MANY = 'Too many attempts. Please wait a minute and try again.';
export const INVALID_CODE = 'That code is not valid or has expired.';

/** `signUp: false` is the delete-account flow, which must never create an account. */
export function sendFailureMessage(err: AuthFailure, { signUp }: { signUp: boolean }): string {
  if (err.status === 429 || err.code?.startsWith('over_')) return TOO_MANY;
  if (!signUp && (err.code === 'otp_disabled' || err.code === 'user_not_found' || err.code === 'signup_disabled')) {
    return 'No verified account uses this email.';
  }
  return GENERIC;
}

export function verifyFailureMessage(err: AuthFailure): string {
  if (err.status === 429 || err.code?.startsWith('over_')) return TOO_MANY;
  if (err.code === 'otp_expired' || err.code === 'invalid_credentials') return INVALID_CODE;
  return GENERIC;
}

/** Password sign-in and sign-up. A wrong password and an unknown email read the same. */
export function passwordFailureMessage(err: AuthFailure): string {
  if (err.status === 429 || err.code?.startsWith('over_')) return TOO_MANY;
  if (err.code === 'invalid_credentials') {
    return 'Wrong email or password. No password yet, or forgot it? Sign in with a code instead.';
  }
  if (err.code === 'weak_password') return 'Pick a stronger password: longer, and not a common one.';
  if (err.code === 'email_not_confirmed') return 'Confirm your email first: use "Create account" again to get a new code.';
  return GENERIC;
}
