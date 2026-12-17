import { Redirect } from 'expo-router';
import { Platform } from 'react-native';

import { readPendingConsent } from '@/lib/pendingConsent';
import { useAuth } from '@/providers/AuthProvider';

/**
 * The app always starts on Trips (or sign-in when signed out), except when the owner has just
 * signed in to finish approving the Claude connector.
 */
export default function Index() {
  const { session } = useAuth();
  const pending = session && Platform.OS === 'web' ? readPendingConsent() : null;
  if (pending) return <Redirect href={{ pathname: '/oauth/consent', params: { authorization_id: pending } }} />;
  return <Redirect href={session ? '/trips' : '/sign-in'} />;
}
