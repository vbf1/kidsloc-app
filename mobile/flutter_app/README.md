# KidsLoc Flutter app

## Android

- Application ID: `br.com.kidsloc.app`
- Flutter SDK: `3.47.9`

### Notification branding

Android notifications use the dedicated monochrome status-bar icon at
`android/app/src/main/res/drawable/ic_stat_kidsloc.xml`.

- Firebase-delivered notifications use the `com.google.firebase.messaging.default_notification_icon` application metadata.
- Notifications displayed while the app is open use the same drawable through `flutter_local_notifications`.
- Android status-bar notification icons must be monochrome; Android applies the system notification tint.

### Build a release APK

The repository workflow **Mobile - build Android APK** validates formatting, analyzes the Flutter app,
runs Flutter tests, builds the release APK, and uploads it as the `KidsLoc-Android` artifact.

The workflow can be started manually from GitHub Actions or is triggered by changes under
`mobile/flutter_app/` on `main`.

Install dependencies without changing the committed dependency lock:

```bash
flutter pub get --enforce-lockfile
```

Run on an Android device or emulator:

```bash
flutter run \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  --dart-define=SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Build a debug APK for internal testing:

```bash
flutter build apk --debug
```

The APK is generated at `build/app/outputs/flutter-apk/app-debug.apk`.

Use only the Supabase publishable key in the client. Never embed a service-role or secret key in the app.
