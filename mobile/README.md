# DEIBY BARBER Mobile 2.0-alpha

## Scope
This first mobile migration uses Vue 3, Quasar 2, Vite 6 and Capacitor 7. The native shell bundles the existing authenticated UI from backend/public at build time; it is not a full component-by-component Vue rewrite. The app never loads a remote WebView URL. All API calls go to the existing HTTPS Render API. No database or R2 credentials are stored on the device. Tokens remain in memory, as in the web app. Requires internet; offline operations, push notifications and biometrics are not implemented.

## Build Android (Windows or Linux)
Install Node 22, JDK 21, Android Studio / Android SDK 35. From repository root:
```sh
cd mobile
npm install
npm test
npm run build
npx cap add android
# Copy mobile/firebase/google-services.json to mobile/android/app/google-services.json
npx cap sync android
npx cap open android
```
For subsequent builds use npm run android:sync and npm run android:open. Android Studio: Build > Generate App Bundles or APKs > Generate APKs; or from mobile/android use gradlew.bat assembleDebug (Windows), ./gradlew assembleDebug (Linux). Output app/build/outputs/apk/debug/app-debug.apk. Debug APK is only for internal testing, not commercial distribution. The native project is generated from config, not committed in this alpha. Keep any future native changes in a reproducible source step or commit native project explicitly.

## iOS
Requires macOS and compatible Xcode. From mobile, npm run build, npx cap add ios, npx cap sync ios, npx cap open ios. Signing and distribution require separate setup. Not tested.

## Tests and limitations
npm test validates the generated compatibility assets; npm run build validates bundling. Android physical-device QA must cover three roles, uploads, QR display, report share, offline/reconnect, and permission checks. Native default launcher icon and splash remain until branding assets are prepared. The status strip is Quasar; legacy screen markup is shared. Native downloads open the OS share sheet from app cache. Reports are private to the app cache until a user chooses to share. The next app startup cleans previously generated reports. Existing web and public Vercel demo are independent. No new paid services or store publication. Do not use real client data during alpha testing.

## Android 2.2: notifications
Firebase Android client configuration is in firebase/google-services.json; CI copies it into android/app before cap sync. Open the APK, sign in, enter Notificaciones / DB Connect, and activate Android notifications and alarms. Confirmed client appointments schedule local notifications 24h, 2h and 30min in advance where those times are still in the future. Android can delay delivery due to battery settings and exact alarm restrictions. Reminders are refreshed on foreground and manually; remote cancellation/reprogramming while closed is not yet implemented. Explicit logout clears local alarms and disables device registration. Device association is stored in Neon. Server-side FCM dispatch, independent scheduler and server service account are still pending; google-services.json does not authorize FCM sending. No service-account keys in GitHub. iOS notification integration is not included.

## 2.3 — Independent push scheduler
The main-branch DB Smart Notifications workflow calls a Render endpoint using short-lived GitHub OIDC authentication every 15 minutes. Scheduled runs can be delayed or disabled by GitHub; Render may cold-start. No new paid service is configured. Operational notices and confirmed appointment reminders are delivered independently of UI use. Return, reward and campaign nudges require marketing opt-in. The new APK reports locally scheduled reminder keys to avoid duplicate remote reminders. Older APKs can receive both. FCM acceptance is not proof of device receipt. Local alarms for cancelled or moved appointments may remain until the next app synchronization; native background cancellation is not yet implemented. Android power settings, permission revocations and force-stop can delay or block delivery. Test with non-production accounts before commercial use.
