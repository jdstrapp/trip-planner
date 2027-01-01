// Adds the iPhone map and location plugins to app.json. The Google Maps iOS key is public by
// design (locked to this app's bundle ID and to Maps SDK for iOS); it comes from the EAS
// environment variable EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY, never from source.
import type { ConfigContext, ExpoConfig } from 'expo/config';

// iOS shows one text for Photos, whichever part of the app asks.
const PHOTOS = 'Trip Planner puts the photos you take in it in an album for the trip, so Google Photos can back them up. It does not look at your other photos.';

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
    // V3.4: What's here? and the journal use the camera and Photos; the widget and Share are their
    // own small iOS targets that share an app group with the app.
    [
      'expo-image-picker',
      {
        cameraPermission: "Trip Planner takes a photo when you ask What's here? or add to your journal.",
        photosPermission: PHOTOS,
        microphonePermission: false,
      },
    ],
    [
      'expo-media-library',
      {
        photosPermission: PHOTOS,
        savePhotosPermission: 'Trip Planner saves the photos you take in it to Photos, so Google Photos can back them up.',
      },
    ],
    [
      'expo-widgets',
      {
        widgets: [
          {
            name: 'NextUp',
            displayName: 'Next up',
            description: 'The next thing on your trip, when to leave, and tonight’s hotel.',
            ios: { supportedFamilies: ['systemMedium', 'accessoryRectangular', 'accessoryInline'], initialLayout: './src/widgets/NextUp.tsx' },
          },
        ],
      },
    ],
    ['expo-sharing', { ios: { enabled: true, activationRule: { supportsText: true, supportsWebUrlWithMaxCount: 1 } } }],
  ],
});
