# How app updates go out

After a change is merged to main, each app updates like this:

| App | What happens |
| --- | --- |
| Website, admin, office displays | Live within a few minutes (Cloudflare Workers Builds). |
| Bus and driver tablets (McSween Kiosk) | Screens come from the website, so they update straight away. A change inside the tablet app itself (`android/` versionCode raised) builds `kiosk-build-<n>`; a second pull request approves that exact file before tablets install it. |
| McSween Driver (Play Store) | Screens come from the website. A change in `android/` builds a signed .aab and sends it to Google Play **internal testing** (`.github/workflows/store-app.yml`). |
| McSween Transport, passengers (Play Store) | Screens are inside the app, so every screen change builds a signed .aab and sends it to Google Play **internal testing** (`.github/workflows/passenger-app.yml`). |
| McSween Transport, passengers (iPhone) | Downloads newer screens by itself. Changes inside the app go to TestFlight. |
| PC app | Raise `version` in `desktop/package.json` (and `desktop/package-lock.json`). The merge builds the installer and publishes `desktop-v<version>`; PCs offer it at their next check. |

Moving a Play build from internal testing to the public store is one button in Play Console: **Testing → Internal testing → Promote release → Production**.

## Version numbers

- Store apps number themselves: `versionCode` is the workflow run number + 1, and `versionName` is `1.0.<that number>`. Every upload is higher than the one before.
- The tablet app keeps its own versionCode in `android/app/build.gradle`. It's raised by hand, because each tablet build needs approving.

## One-time setup for automatic Play uploads

Until this is done, every build still makes the signed .aab and keeps it in the run's **Artifacts**, ready to upload by hand.

1. **Upload the first .aab of each app by hand.** Google requires this once: Play Console → the app → **Testing → Internal testing → Create release**.
2. **Make a service account.**
   1. In Google Cloud Console, open (or create) a project.
   2. Enable the **Google Play Android Developer API**.
   3. Go to **IAM & Admin → Service accounts → Create service account**, for example `github-releases`. It needs no Cloud roles.
   4. Open the account and choose **Keys → Add key → JSON**. A .json file downloads.
3. **Let it release in Play.** In Play Console → **Users and permissions → Invite new users**, enter the service account's email. Under App permissions, add both apps and tick **Release to testing tracks**.
4. **Give it to GitHub.** In GitHub → Settings → Secrets and variables → Actions → **New repository secret**: name it `PLAY_SERVICE_ACCOUNT_JSON` and paste the whole .json file. Then delete the downloaded file.

`tools/play/upload.py` does the upload through the Google Play Developer API, together with R8's mapping file (Play's "deobfuscation file") so crash reports for that version show real names. R8 is on for the store apps only (`android/app/proguard-rules.pro`); the kiosk tablets don't use it (`proguard-kiosk.pro`). If an app has never been published, the release is saved as a draft; roll it out in Play Console once the store listing is complete.

## Signing

The Play upload key is `STORE_KEYSTORE_BASE64` + `STORE_KEYSTORE_PASSWORD`. The build reads the key's name from the file itself (it is `upload`), so `STORE_KEY_ALIAS` is optional.
