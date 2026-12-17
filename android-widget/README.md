# RINDA HOMEMADE Android Admin Widget

Native Android app and home-screen widget for reviewing submitted payment slips.

## Open in Android Studio
1. Clone the repository.
2. In Android Studio, choose **Open** and select the `android-widget` directory.
3. Allow Android Studio to sync the Gradle project.
4. Build and run the `app` configuration on an Android 8.0+ device or emulator.
5. Open the app and sign in with the existing RINDA HOMEMADE admin password.
6. Add **RINDA HOMEMADE Admin** from the Android launcher's Widgets picker.

## Current prototype
- Uses the existing production admin sign-in and signed owner session cookie.
- Stores the session cookie encrypted with an Android Keystore AES-GCM key.
- Lists up to three payments currently in `SLIP_SUBMITTED`.
- Each widget row opens a slip-review screen.
- The slip must load as an image before the confirm button is enabled.
- Confirmation requires a second explicit confirmation and calls the existing `updatePayment` API.
- The existing server-side payment-state check and Telegram notification flow remain authoritative.
- Widget refresh is manual and scheduled through WorkManager (minimum periodic interval 15 minutes).

## Important limitations
- This is an early prototype. It has not yet been compiled, installed, or end-to-end tested.
- The current slip viewer supports image slips; PDF/document rendering is not implemented.
- The widget shows at most three pending payments at a time.
- Server sessions expire after the existing eight-hour lifetime; sign in again when expired.
- Do not distribute an APK until Android build, session-expiry, slip-review, payment-confirmation, and Telegram regression tests pass.

## API and security
See `../docs/ANDROID_WIDGET_PLAN.md`. No server secrets or Apps Script credentials are embedded in the Android project.
