import { Redirect } from 'expo-router';

/** Only the iPhone app takes shares (share.ios.tsx); on the website this goes to Trips. */
export default function Share() {
  return <Redirect href="/trips" />;
}
