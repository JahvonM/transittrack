# TransitTrack Desktop (Windows preview)

Admin and Mechanic workspaces using the existing TransitTrack website and backend.
Sign in with your existing email and password, or with Google/Apple through your web browser
(see "Google and Apple sign-in" below). Your role and backend permissions still apply.
Admin opens /admin; Mechanic opens /mechanic. Menus do not grant additional access.

## Install
Run the latest published TransitTrack Desktop installer on Windows 10/11 x64.
The installer creates desktop and Start menu shortcuts. It installs for the current user.
This preview installer is unsigned. Windows may show an unknown-publisher warning.
Only install the file you obtained from the trusted project owner.

## Build and test
Install Node.js 22 or later. From this folder:
```
npm ci
npm test
npm run build:win
```
The installer is written to release/. Development launch: npm start.
Windows CI can build the same installer from the repository's Desktop Windows workflow.
The preview has application metadata and the TransitTrack icon. Sign production
builds with an owner-controlled certificate before release.

## Office displays
Devices → Office displays (Admin → Office displays) opens a read-only display in its own
window on a monitor or TV connected to this computer, full screen, on the screen you choose.
Set Windows to Extend first (Windows + P); the app never changes display settings. Each
display window has its own in-memory session, can only show /display, and gets its access
from this app, never from your sign-in or a URL. Display windows close when you sign out or
close the main window. Details, checklist and rollback: docs/office-displays.md.

## Current scope and limitations
- Remote website updates appear when the app loads. Version 0.2.3 adds automatic Windows installer checks 15 seconds after startup and every six hours while open, plus Help → Check for updates. Checks notify once per new version per session. From 0.2.9, Help → Check for updates opens an Updates window inside the app: installed and newest version, Download update with a progress bar (also on the taskbar button and in the title), Install now, and the installers kept on this PC with Install again and Show in folder. The automatic notice's Download update opens the same window. Downloads go to the app's own folder (%APPDATA%\TransitTrack Desktop\Updates), are checked against the size and SHA-256 fingerprint GitHub publishes for the release, and are checked again just before they install. Install now closes the app and opens the normal installer. A release without a fingerprint, or a failed download, offers the browser download instead. Nothing installs without the person's choice. Website: Admin → Desktop app downloads the newest installer and, inside the desktop app, opens Updates. Offline background checks remain quiet.
- Internet is needed for live tracking and writes. The local connection screen provides retry.
- Existing web saved-work behavior is retained; no new offline guarantees are introduced.
- Email/password sign-in works inside the window. Google, Apple, Microsoft and SSO sign-in finish in the
  person's own web browser (providers block sign-in inside app windows); see below.
- Print dialogs, file selection and downloads use Electron/Chromium's default handling.
- Card pages (Admin → Passengers card tools, Card issuing, sign-up day) connect to the NFC reader by themselves from 0.2.9; nothing opens on screen. Their Reader tools button and Devices → Tablet & NFC setup still open the NFC setup view for testing. Admin → Kiosk tablets: Open tablet setup opens USB setup directly; Setup file also opens it after downloading the signed bundle. Browser users keep the existing downloads.
- Devices → Tablet & NFC setup remains available. NFC and tablet setup have separate views with buttons to switch between them. Opening a view does not install apps or change tablet settings; those actions keep their existing review prompts.
- Official Windows ADB is bundled with its NOTICE. Enable USB debugging and approve the connection on the tablet. Manufacturer USB drivers may be needed.
- Select the signed setup BAT downloaded from Admin → Kiosk Tablets. The embedded APK is extracted and its declared hash checked; the BAT is never executed. Android enforces signing-key compatibility on update installation.
- Existing-tablet mode preserves the start URL, pairing and reader/GPS settings. Installs use adb install -r. No reset, uninstall or data-clear command is provided.
- New-tablet mode requires no accounts/device owner. Check pairing and driver hotspot settings on the tablet. Failed operations report partial completion.
- The NFC helper starts hidden in the background when the desktop app opens (0.2.9; earlier versions started it from Start reader in the setup view) and stops when the app quits. It uses the existing Windows Smart Card integration on local port 8765. Use a supported reader and drivers. Card issuing still uses Admin → Card issuing → Connect reader.
- Version 0.2.6 runs a bundled compiled NFC helper. Installed builds no longer invoke PowerShell/Add-Type. Development mode retains the script. Startup allows 30 seconds and reports helper startup errors; no Windows security policy is changed.
- Build the Windows installer on Windows: build:win compiles the helper from tools/card-reader/TTCardReader.cs and checks its local status protocol in simulation before packaging. Website publishing alone cannot update this installed helper.
- Actual Windows installation, tablet setup and NFC hardware tests remain required.
- Electron web push delivery is not guaranteed; the app does not add a native push service.
- No signing credentials, backend secrets, device credentials or database keys are packaged.
- Security policy tests run in Node; installation and actual account login still need Windows testing.
- This is a desktop preview, not approval for production launch. Existing release security blockers remain.

## Publishing desktop updates

From 0.3.0 the checker reads the website's copy of the GitHub releases (https://app.mcsweenstransport.com/native-releases/desktop-releases.json, served by cloudflare/worker.js), and downloads the installer from the website too, so updates keep working with the repository private (docs/private-repository.md). Versions up to 0.2.9 read GitHub directly, so they must update to 0.3.0 while the repository is still public. Only stable, non-draft tags named desktop-vX.Y.Z with an uploaded TransitTrack-Desktop-Setup-X.Y.Z.exe asset are eligible. Other app releases and prereleases are ignored. No GitHub token is packaged; the website holds a read-only one.

Bump desktop/package.json and its lockfile together, then push a matching desktop-vX.Y.Z tag for the intended commit. The Desktop Windows workflow tests, builds and publishes that installer to GitHub Releases. Manual workflow runs still produce an artifact without publishing it. An unpublished installer is not listed. The workflow has been prepared; no release is published merely by editing these files.

Older installations require one manual upgrade to 0.2.3 before automatic checks exist; 0.2.3 to 0.2.8 offer each new release as a browser download, and 0.2.9 onwards download it inside the app. Installs still go through the normal installer window when the person chooses Install now; there is no silent binary replacement. The in-app download is refused unless its size and SHA-256 match the GitHub release asset, and a kept installer that has changed on the PC is not installed. After an update, installers older than the installed version and unfinished downloads are removed at the next start; the installed version's own installer is kept for reinstalling. Actual Windows checks and upgrade installation still need testing. Future signed automatic installation requires owner-controlled signing and a verified installation mechanism.

## Update-check verification — 9 October 2026

All 22 desktop Node tests passed, including version ordering, stable release filtering, rejected foreign downloads, explicit download choice, quiet offline checks, duplicate-request suppression and startup/periodic timer cleanup. Package and lockfile both report 0.2.3. Linux packaging failed at Wine's NSIS uninstaller-generation step. The Windows workflow then succeeded at https://github.com/JahvonM/transittrack/actions/runs/37955123328 using tested commit c7caca827a834d255cc0b4e73674e5eaad80d01d and published desktop-v0.2.3. Installer: https://github.com/JahvonM/transittrack/releases/download/desktop-v0.2.3/TransitTrack-Desktop-Setup-0.2.3.exe (116039165 bytes; GitHub SHA256 bfa486c272ede58e8f717856ab67311e9a25e9d2af8d7e7998f91f43dfca3e09). The live release feed recognizes the installer for 0.2.2 and offers no downgrade for 0.2.3. Actual Windows notifications and upgrade installation on a user's PC remain unverified.

## Google and Apple sign-in
Choosing "Continue with Google" (or Apple) in the desktop window does not load the provider inside the app.
Instead `browser-signin.cjs`:
1. starts a one-time listener on `127.0.0.1` (random port) with a random 256-bit `state`;
2. opens `https://app.mcsweenstransport.com/desktop-signin?port=…&state=…&provider=google`
   in the default browser, where the person signs in normally;
3. after they choose "Open TransitTrack Desktop" on that page, it POSTs the session to
   `http://127.0.0.1:<port>/callback` (`src/pages/DesktopSignIn.jsx`, `src/lib/desktopSignIn.js`);
4. the listener checks the Host, Origin and `state`, then closes; the desktop window loads the app
   with that session (the same `access_token` hand-off the website's own sign-in uses).
The listener closes after success, cancel or 10 minutes. If the browser asks to let the site connect
to apps on this device, choose Allow. The /desktop-signin page must be published on the website.

The site URL is fixed in policy.cjs to https://app.mcsweenstransport.com.

- Startup restores the saved session through the home route. The published login page also resumes valid sessions for older desktop versions that open /login?returnTo=/. Explicit account switching and server-rejected sessions still show sign-in.


## Cloudflare switch — desktop 0.2.7

Opens the independent Cloudflare site at app.mcsweenstransport.com, which uses Supabase. Browser sign-in and local NFC/tablet setup use that exact origin. The compiled helper already permits this address; its Windows build smoke test now checks the new origin. Package identity, user-data directory and Electron partition stay the same. Browser sessions and localStorage belong to each origin, so expect to sign in again; old-origin storage is not automatically copied. Do not uninstall or clear application data to change hosts.

Build on the existing Windows PC with npm ci, npm test, then npm run build:win in desktop/. Close the existing desktop application before the helper protocol test, which needs local port 8765. The output is desktop/release/TransitTrack-Desktop-Setup-0.2.7.exe. Install over the existing desktop app. No GitHub release is published by these build commands.

After installation verify About/version, email/password sign-in, Google browser sign-in returning to the app, People/Fleet/photos, NFC card issuing and tablet setup detection. This development environment can run the Node tests; the Windows compiler, installer and physical NFC reader require Windows validation. Keep Base44 active until all remaining installed clients are updated and checked.

## Background NFC reader — desktop 0.2.9

The installed app starts the card reader helper itself, hidden, as soon as its window opens (`reader-service.cjs`); run from the source folder (`npm start`, and the tests) it waits for Start reader in the setup view. Card pages on the website see `transittrackDesktop.reader` and connect without anyone pressing Connect reader or opening the setup view. If the helper can't start it tries again after 5, 15 and 60 seconds, then the card page says why in one line and offers Try again, which starts it over. A helper that stops by itself is started again the same way; one that keeps stopping within a minute of starting gets the same three tries and then says so. If another copy of the helper is already answering on port 8765 (for example the downloaded BAT), the app uses it instead of starting a second one.

Only the main window, on the TransitTrack site, can ask for the reader's status or ask it to start again (`nfc-reader`); card taps still come from the helper, which answers only the TransitTrack site. The setup view's Start reader uses the same helper and shows the full start-up details. Older desktop versions keep the previous behaviour: the website feature-detects `transittrackDesktop.reader`.

Needs a Windows build and a real ACR122U to verify: start-up with the reader plugged in and unplugged, card taps on Admin → Passengers, Try again after unplugging, and quitting the app ending the helper.

