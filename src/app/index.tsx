import { Redirect } from 'expo-router';

import { useAuth } from '@/providers/AuthProvider';

/** The app always starts on Trips (or sign-in when signed out). */
export default function Index() {
  const { session } = useAuth();
  return <Redirect href={session ? '/trips' : '/sign-in'} />;
}
