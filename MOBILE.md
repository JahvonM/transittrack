# Mobile apps (iOS / Android) — Capacitor

> **Three native apps come from this repo:**
> - **McSween Kiosk** (`android/`, kiosk flavor): the managed bus tablet. Buses get the release build, `:app:assembleKioskRelease` (made on GitHub, see [docs/kiosk-apk-from-github.md](docs/kiosk-apk-from-github.md)); `:app:assembleKioskDebug` is for test tablets.
> - **McSween Driver** (`android/` store flavor + `driver-app/ios`): the Google Play / App Store app for a driver's own phone. See [docs/store-app.md](docs/store-app.md).
> - **McSween Transport**, the passenger phone app (`passenger-app/`, iPhone project in `passenger-app/ios`, and the sections below). Its screens are carried inside the app; see "How the phone app loads TransitTrack".

This project is wrapped with [Capacitor](https://capacitorjs.com), which turns the
existing web app into real native iOS and Android projects (`passenger-app/ios`, `driver-app/ios` and `android/`).
Whenever the web app changes, rebuild and re-sync those native shells (`npm run cap:sync` does Android and the passenger iPhone app):

```bash
npm run build
npx cap sync
```

## Building for each store

**Android** — can be built entirely on Linux/Windows/Mac:
1. Install [Android Studio](https://developer.android.com/studio).
2. `npx cap open android` (or open the `android/` folder directly in Android Studio).
3. Set your own `applicationId` if you don't want `com.transittrack.app`
   (Build > Edit Configuration, or `android/app/build.gradle`).
4. Build > Generate Signed Bundle/APK, upload the `.aab` to
   [Google Play Console](https://play.google.com/console) ($25 one-time fee).

**iOS — requires a Mac with Xcode** (Apple doesn't allow building/signing anywhere else).
If you don't have a Mac, a cloud Mac build service like
[Codemagic](https://codemagic.io) or [EAS Build](https://expo.dev/eas) can do this step for you.
1. `npm run cap:ios` (or open `passenger-app/ios/App/App.xcworkspace` in Xcode — note `.xcworkspace`, not `.xcodeproj`, once CocoaPods has run).
2. Run `pod install` inside `passenger-app/ios/App` the first time (requires [CocoaPods](https://cocoapods.org)).
3. Set your Bundle Identifier and Signing Team in Xcode's project settings.
4. You'll need an [Apple Developer account](https://developer.apple.com/programs/) ($99/year).
5. Product > Archive, then submit through App Store Connect.

## How the phone app loads TransitTrack

The passenger app carries its screens inside it. `passenger-app/capacitor.config.json`
has no `server.url`: `npm run build:supabase` builds the website into `dist/`, and
`npm run cap:passenger` (or `cap:ios`, which also opens Xcode) copies it into
`passenger-app/ios/App/App/public`. On the phone the screens live at
`capacitor://localhost`, so the app opens without the website, keeps working on a
weak connection, and isn't a website in a frame (App Store guideline 4.2).

- Server calls go to Supabase by its full address, as on the website. The edge
  functions allow `capacitor://localhost` (`DEFAULT_ORIGINS` in
  `supabase/functions/_shared/base44-compat.ts`); if an `ALLOWED_ORIGINS` secret is
  ever set, it must include it.
- Anything that leaves the phone points at the website: links in emails (sign-up,
  password reset), QR codes and links for other devices, and the sign-in page
  opened in the phone's browser. They use `siteOrigin()` (`src/lib/appOrigin.js`),
  which is the website inside the app and the page's own address everywhere else.
- Inside the app the website's "newer version, reload" steps are off (a reload
  brings the same screens back) and no service worker is registered.
- Newer screens reach the app without a store build: see "Newer screens"
  below.
- `npm run cap:passenger` must run from the repo root's scripts (it changes into
  `passenger-app/`); a plain `cap sync` in the repo root now only syncs Android.

The bus tablets (McSween Kiosk) and McSween Driver still open the live website
(`capacitor.config.json` in the repo root, `driver-app/capacitor.config.json`):
nothing about them changes.

GitHub Actions → **Passenger app** builds it on every pull request that touches
it: it checks the screens are inside and there is no website address, builds for
the iPhone simulator, and tests screen updates there end to end (below), keeping
screenshots and what the app said.

### Newer screens (no store build)

When the website is published, the phone app picks up the new screens itself:

1. Every build of the website writes `app-update/latest.json`: each file the app
   needs, with its SHA-256 fingerprint (`tools/passenger-app/screens-list.mjs`).
   Nothing else is hosted: the files are the website's own.
2. The app reads that list from app.mcsweenstransport.com
   (`src/lib/screenUpdates.js`). If it names screens newer than the ones open, the
   updater plugin (`@capgo/capacitor-updater`, pinned to 6.53.0) downloads only
   the files the app doesn't already have and checks each against its
   fingerprint. A typical publish is about 2 MB.
3. The new screens open the next time the app is opened or comes back from the
   background, never in the middle of something.
4. Every time the screens open they say they're ready once the first screen has
   drawn (`src/components/PhoneScreensReady.jsx`). Screens that don't within 15
   seconds are dropped and the ones before reopen, and that version is never
   tried again. A new store build always starts from the screens inside it.

How often: after a check that finds nothing new, the app waits 6 hours; right
after a download it looks again on the next open; after an error, 30 minutes.

The updater only talks to the website. Its automatic mode is off and its maker's
cloud addresses (`updateUrl`, `statsUrl`, `channelUrl`) are empty in
`passenger-app/capacitor.config.json`; the GitHub check fails if that changes.
The bus tablets and the Android app don't have it: the root
`capacitor.config.json` lists their plugins (`android.includePlugins`), so **add a
new plugin for them to that list**.

**When the screens need something new from the app itself** (a new plugin, or a
changed one): raise `minAppBuild` in `passenger-app/screens.json` to the build
number of the store version that has it. Older apps keep the screens they have
until they're updated from the App Store.

The simulator test (`tools/passenger-app/update-test.sh`) builds the app to look
at the test machine instead of the website, then: the built-in screens open and
download newer ones (B); opened again, B shows and downloads broken ones (C);
opened again, C never says it's ready and the app goes back to B by itself.

**Sign-in inside the app:** email/password signs in inside the app. Google
blocks its sign-in page inside apps' web views, so in the phone app
"Continue with Google" and "Continue with Apple" open the phone's browser
(`@capacitor/browser`: a Safari view on iPhone, a Chrome tab on Android) at
`/phone-signin`, and the browser hands the session back through the link
`com.transittrack.app://signin`, the same way TransitTrack Desktop does with
its loopback listener. Details and the safety checks are in
`src/lib/phoneSignIn.js`:

- the app makes a random state and key; the key travels only in the `#` part
  of the browser link, so no server ever sees it;
- the browser page asks the person to tap "Open TransitTrack app", then seals
  the session with that key (AES-GCM, bound to the state);
- the app accepts only its own state, once, within 10 minutes.

The link name is registered in `Info.plist` (`CFBundleURLTypes`) and in the
Android manifest (intent filter on `MainActivity`). If you change the app ID,
keep `PHONE_SIGNIN_SCHEME` in step with both. A stronger option later:
Universal Links / App Links on the site's own address (needs the Apple Team
ID and the Android signing certificate).

## Board by Bluetooth

`@capacitor-community/bluetooth-le` lets the phone app send the passenger's
boarding code to the bus tablet (TransitTrack Helper 1.13+), on iPhone and
Android. The web code (`src/lib/bluetoothBoarding.js`) uses it only when the
installed app includes the plugin; older installs and browsers fall back to
Web Bluetooth (Chrome on Android) or the "show your QR" note.

- iOS: `NSBluetoothAlwaysUsageDescription` in `Info.plist`.
- Android: the plugin adds its permissions; the app manifest marks
  `BLUETOOTH_SCAN` as `neverForLocation` so Android 12+ only asks for
  "Nearby devices".
- After pulling: `npm install`, `npx cap sync`, then `pod install` in
  `passenger-app/ios/App` on the Mac/Codemagic.

## App identity

- The passenger app's `appId` is currently `com.transittrack.app` (in `passenger-app/capacitor.config.json`
  and the Xcode project), the same id the bus tablet app uses on Android — this is
  a placeholder. Change it to whatever reverse-domain ID you want to publish under
  *before* your first store submission; it can't be changed after you publish.
- Icons/splash screens were generated from the app's existing logo
  (`assets/icon.png`). To regenerate after changing the logo:
  ```bash
  npx capacitor-assets generate
  ```

## Location permissions

Only foreground location is requested so far (`NSLocationWhenInUseUsageDescription`
on iOS, `ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION` on Android) — matching how
the web app already behaves. If drivers need location tracking to keep working
with the screen off or the app minimized, that requires *background* location
permission on both platforms, which invites significantly stricter store review
(Google requires an in-app disclosure + written justification; Apple scrutinizes
it closely too). Decide that deliberately before adding it — see the comments
next to the relevant permission blocks in `android/app/src/main/AndroidManifest.xml`
and `passenger-app/ios/App/App/Info.plist`.

## Push notifications

The website/PWA and the Trusted Web Activity in `driver-android/` use existing
Firebase web push. A Capacitor Android build now uses
`src/lib/nativePush.js`: it checks permission, installs token listeners before
registering, cleans them up, and saves the FCM token through the existing
authorized backend. Registration failures do not show “Notifications on”.

For the Capacitor Android build:

1. Register the Android package used by that build in the same Firebase project
   as the current push sender.
2. Supply its `google-services.json` at `android/app/google-services.json` during
   the native build, then rebuild/sync. It is not present in this checkout.
3. On a real device, enable notifications and verify delivery with the app
   open, in the background, and closed. Browser mocks do not verify delivery.

**iPhone.** The code side is in place; it goes through Firebase like
Android and the website, so the server needs no Apple keys:

- `passenger-app/ios/App/App/AppDelegate.swift` starts Firebase and swaps Apple's APNs
  token for this phone's Firebase token before the app sees it (Capacitor's
  "Push Notifications with Firebase" guide). Firebase starts only when
  `passenger-app/ios/App/App/firebase/GoogleService-Info.plist` is in the build; without it
  the app still runs and says notifications need setup.
- `passenger-app/ios/App/Podfile` adds `FirebaseMessaging ~> 11.15` (the last line that
  supports iOS 13, the app's minimum).
- `passenger-app/ios/App/App/App.entitlements` turns on the Push Notifications capability.
- `src/lib/nativePush.js` never saves a raw APNs token (64 hex characters),
  so a build without the swap can't claim notifications work.
- The server adds `apns.payload.aps.sound = default` (iPhone alerts are
  silent without it) and `data.link`, which the phone app opens when the
  alert is tapped (Android too).

Still to do (needs the Apple Developer account and the Firebase console):

1. Apple Developer → Certificates, IDs & Profiles → Keys → **+** → tick
   **Apple Push Notifications service (APNs)** → download the `.p8` file
   (only downloadable once). Note its **Key ID** and your **Team ID**.
2. Firebase console, project `transit-track-1e9e4` → Project settings →
   **Add app** → iOS → bundle ID (the final one, `com.transittrack.app`
   for now) → download `GoogleService-Info.plist` → put it in
   `passenger-app/ios/App/App/firebase/`. It isn't a secret and can be committed.
3. Firebase → Project settings → **Cloud Messaging** → Apple app
   configuration → upload the `.p8` with its Key ID and Team ID.
4. Build on a Mac/Codemagic (`npm install`, `npx cap sync ios`,
   `pod install`), install on a real iPhone (the simulator can't receive
   pushes), sign in as an admin, turn notifications on, then Admin →
   Notifications → **Test alert to me**. Check it arrives with the app open, in the background, and
   closed, and that tapping it opens the right page.

Keep APNs/private service-account credentials on the server or in the native
build provider's secret storage. This change does not create signing keys,
configure developer accounts, or submit either store build.

Reference: https://capacitorjs.com/docs/v6/apis/push-notifications

## Lock-screen bus countdown (iPhone)

While a passenger's bus is on its way to their pickup, the iPhone lock screen
(and Dynamic Island) shows "Bus 12 · to Harbour Road" with minutes left. It is
a Live Activity: `passenger-app/ios/App/BusCountdown/` is the small extension
that draws it (target **BusCountdown**, bundle id `com.transittrack.app.BusCountdown`),
`App/BusCountdownPlugin.swift` starts and ends it, and `src/lib/busCountdown.js`
tells it when the bus is due. The phone counts down to that time by itself, so
the app doesn't need to keep running. When the bus is due it says "Arrived", and the app clears finished countdowns each time it opens. iOS 16.2 and newer; older iPhones, Android
and the website show nothing extra.

When you archive for the App Store, Xcode signs the extension too: with
automatic signing it creates the extra App ID itself.

## Building the passenger iPhone app without a Mac

GitHub Actions → **Passenger app** → Run workflow → tick **Send the iPhone
build to TestFlight**. It builds the screens, signs the app (and its
BusCountdown extension) in the cloud and uploads it; it shows in TestFlight
10 to 30 minutes later. It needs the same four secrets as McSween Driver
(`APPSTORE_KEY_ID`, `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_P8`, `APPLE_TEAM_ID`; see
docs/store-app.md, "One-time setup: iPhone") and an app record in App Store
Connect with bundle ID `com.transittrack.app` (name *McSween Transport*). Every
pull request that touches `passenger-app/` already builds it on a Mac (unsigned).
