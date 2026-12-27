# McSween Transport: the passenger app on Google Play and the App Store

The app passengers (hotel staff) download. It has the passenger screens: boarding pass (QR, Bluetooth and sound boarding), pickup spot, following the bus, rides, messages and help. Its screens are carried inside the app, so it opens without loading the website. That's also what Apple and Google expect of an app rather than a website in a frame (App Store guideline 4.2).

| | iPhone | Android |
|---|---|---|
| Store name | McSween Transport | McSween Transport |
| App id | `com.transittrack.app` | `com.mcsweenstransport.app` |
| Built from | `passenger-app/ios` | `android/`, the `passenger` flavor |
| Built by | GitHub, workflow **Passenger app** (a Mac in GitHub's cloud: no Mac needed) | the same workflow |

The two other apps are separate: **McSween Driver** (drivers' own phones, `docs/store-app.md`) and **McSween Kiosk** (bus tablets and boarding phones, installed from Admin, never in a store).

Each app id is permanent once the app is in a store.

## What you do (no Mac needed)

Everything below is in a web browser. Type keys and passwords into the store sites and GitHub only, never into a chat.

### Apple (App Store Connect)

1. **The API key** (once, shared with McSween Driver): App Store Connect → Users and Access → Integrations → App Store Connect API → **+**. Name it "GitHub", role **App Manager**. Download the `.p8` file (it can only be downloaded once). Note the **Key ID** and the **Issuer ID** shown above the list.
2. **Your Team ID:** developer.apple.com → Account → Membership details.
3. **Put them in GitHub:** github.com/JahvonM/transittrack → Settings → Secrets and variables → Actions → New repository secret, four times:
   - `APPSTORE_KEY_ID`: the Key ID
   - `APPSTORE_ISSUER_ID`: the Issuer ID
   - `APPSTORE_KEY_P8`: open the `.p8` file in Notepad and paste all of it, including the BEGIN and END lines
   - `APPLE_TEAM_ID`: the Team ID
4. **Create the app:** App Store Connect → Apps → **+** → New App: platform iOS, name *McSween Transport*, language English (U.S.), bundle ID `com.transittrack.app` (if it isn't in the list, run the upload below once; it registers it), SKU `mcsween-transport`.

### Google (Play Console)

1. **The upload key** (once, shared with McSween Driver: skip this if McSween Driver's `STORE_KEYSTORE_*` secrets are already in GitHub). On the office PC, in a Command Prompt:
   ```
   "C:\Program Files\Android\Android Studio\jbr\bin\keytool" -genkeypair -v -keystore mcsween-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
   ```
   It asks for a password and your name and company. Keep `mcsween-upload.jks` and its password somewhere safe (a password manager and a USB stick): every future update needs them.
   Then turn the file into text for GitHub: in PowerShell, `[Convert]::ToBase64String([IO.File]::ReadAllBytes("mcsween-upload.jks")) | Set-Clipboard`.
2. **Put it in GitHub** (as above): `STORE_KEYSTORE_BASE64` (paste the clipboard), `STORE_KEYSTORE_PASSWORD`, `STORE_KEY_ALIAS` (`upload`), `STORE_KEY_PASSWORD` (the same password, unless you gave the key its own).
3. **Create the app:** Play Console → Create app: *McSween Transport*, app, free. Use **Play App Signing** (the default): Google keeps the app's signing key; your upload key only proves an upload is yours.

## Getting a build

GitHub → Actions → **Passenger app** → Run workflow (branch `main`), tick **Send the iPhone build to TestFlight**.

- **iPhone:** about 20 minutes later the build is in App Store Connect → TestFlight (after Apple's processing). Add yourself as a tester and install it with the TestFlight app.
- **Android:** the run's **Artifacts** → `passenger-app-android` has
  - `McSween-Transport-test.apk`: a test copy you can install on any Android phone straight away (allow installing from your browser or files app when asked). It isn't the Play version and can't be updated from Play.
  - `app-passenger-release.aab`: the file for Play Console → Testing → Internal testing → Create release (only when the upload key secrets are set).
- Every run also opens the app in an iPhone simulator and an Android emulator and keeps a screenshot of the first screen. A blank screen fails the run.

## Before sending it for review

- Try it on real phones from TestFlight and internal testing: sign up, sign in (email, Google, Apple), set a pickup spot, board with QR, Bluetooth and sound, follow the bus, send a message.
- The store listing: description, screenshots, privacy answers (App Store "App Privacy", Play "Data safety"), the contact email and the privacy policy link (https://app.mcsweenstransport.com/privacy).
- **Reviewer access:** both stores need a way in. Use a test passenger account on a test company (the "Reviewer sandbox" page, `/reviewer-sandbox`), never a real passenger's account.

## Updating it later

The screens are inside the app, so a change to the passenger screens reaches phones only with a new store build (run the workflow again; raise `versionCode`/`versionName` in `android/app/build.gradle` for Android, `MARKETING_VERSION` in the iPhone project for a new version number). A later change will let the app fetch newer screens itself.

## Store listing draft (copy into App Store Connect and Play Console)

Edit the wording to taste. Keep it true: both stores compare the listing with what the app does.

**Name:** McSween Transport
**Subtitle (iPhone, max 30):** Your hotel shuttle, live
**Short description (Play, max 80):** Board your hotel shuttle with a QR code and follow the bus live.
**Category:** Travel (iPhone) / Maps & Navigation or Travel (Android)
**Age rating:** 4+ / Everyone. No user-generated public content, no web browsing, no purchases.
**Price:** Free, no in-app purchases, no ads.

**Description:**

> McSween Transport is the app for hotel staff who ride the McSween shuttle.
>
> - Board with your phone: show your QR boarding pass, or board by Bluetooth or sound.
> - Choose your pickup spot and see when the bus will arrive.
> - Follow the bus live on the map. On iPhone the countdown also shows on the lock screen.
> - See your rides, message dispatch and get help from inside the app.
>
> You need an account from your company. Sign in with email, Google or Apple. You can delete your account in the app at any time.

**Keywords (iPhone, max 100 characters):** shuttle,hotel,bus,transport,boarding,pickup,QR,tracking,staff,ride

**Support URL:** https://app.mcsweenstransport.com/privacy (or a support page you prefer)
**Privacy policy URL:** https://app.mcsweenstransport.com/privacy
**Contact email:** the one set in Admin → Settings → Business (must be a real inbox someone reads)

### Privacy answers

These match `PrivacyInfo.xcprivacy` in `passenger-app/ios/App/App` and `driver-app/ios/App/App`. If you change what the app collects, change both.

- **Tracking:** No. No advertising, no data sold or shared with data brokers.
- **Data collected, linked to the user, used for app functionality only:**
  name, email address, phone number, precise location (pickup spot and following the bus), photos (profile and help photos), messages and other content you send to dispatch.
- **Play Data safety:** the same list. Data is encrypted in transit. Users can request deletion (in the app: Account → Delete account). Location history is kept 90 days.
- **Sign in with Apple:** offered, because Google sign-in is offered.
- **Export compliance:** the app uses only standard HTTPS (`ITSAppUsesNonExemptEncryption` is false).

### Notes for the reviewer (paste into "App Review Information" / "App access")

> McSween Transport is for passengers of a hotel shuttle service. Accounts are issued by the transport company.
> Test account: [email] / [password] (a test company with sample data; no real passengers).
> To try it: sign in, open Rides, choose a pickup spot, then open "Follow the bus". Boarding by QR, Bluetooth and sound needs a bus nearby; the sample company shows a simulated bus.
> Location is used only to show your pickup spot and the bus near you. You can delete the account from Account → Delete account.

The test account belongs to the company **App Review (test)** (made-up data: Bus 1 on a short test route, no real passengers). To make it, open `https://app.mcsweenstransport.com/join#code=ZKBSZDCB3MMG` and sign up with an email you can open and a password you choose, then put both in the note above. Never reuse a real passenger's account.
