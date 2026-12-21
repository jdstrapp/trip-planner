// Adds the iPhone map and location plugins to app.json. The Google Maps iOS key is public by
// design (locked to this app's bundle ID and to Maps SDK for iOS); it comes from the EAS
// environment variable EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY, never from source.
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  plugins: [
    ...(config.plugins ?? []),
    ['react-native-maps', { iosGoogleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY ?? '' }],
    [
      'expo-location',
      {
        locationWhenInUsePermission: 'Trip Planner shows where you are on the map and how far your plans are.',
        // Nearby alerts (V3.3): iOS region monitoring with the app closed. Location stays on the phone.
        locationAlwaysAndWhenInUsePermission: 'For nearby alerts, Trip Planner notices when you are close to a place on your trip list, even with the app closed. Your location stays on your phone.',
        isIosBackgroundLocationEnabled: true,
      },
    ],
  ],
});
