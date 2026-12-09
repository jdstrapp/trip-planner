/** Turns a Supabase Auth error into a message the owner can act on. */
export function describeSignInError(error: { message?: string; status?: number; code?: string }): string {
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  if (error.status === 429 || text.includes('rate limit') || text.includes('over_email_send_rate_limit')) {
    return 'Too many sign-in emails were requested. Wait a few minutes, then try again.';
  }
  if (text.includes('signups not allowed') || text.includes('signup_disabled') || text.includes('otp_disabled')) {
    return 'This email address cannot sign in to Trip Planner.';
  }
  if (text.includes('invalid') && text.includes('email')) {
    return 'Enter a valid email address.';
  }
  if (text.includes('fetch') || text.includes('network')) {
    return 'Could not reach the server. Check your connection and try again.';
  }
  return 'Sign-in failed. Try again in a moment.';
}

export function isPlausibleEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
