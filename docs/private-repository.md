# Making the GitHub repository private

The code is McSween Transport's product. While the repository is public, anyone
can read and copy it (no passwords or keys are in it). Making it private hides it.
Before that, nothing may download from GitHub without signing in, or it would
break. Three things did:

| What | Before | Now |
|---|---|---|
| Tablet app updates | The website passed the file through from the public GitHub release | The website reads it through GitHub's API with a read-only key (`GITHUB_RELEASES_TOKEN`) |
| Desktop app updates (Updates window) | The desktop app asked GitHub directly | From 0.3.0 the desktop app asks the website (`/native-releases/desktop-releases.json`) and downloads from it |
| Admin → Desktop app | The page asked GitHub directly | The page asks the website |

All of it is in `cloudflare/worker.js`. Without the key it reads the public
release addresses exactly as before, so nothing changes until the key is added.
The key goes only to GitHub's API: never to a browser, a tablet or the desktop app.
The website serves only tablet builds (`kiosk-build-N.apk`), desktop installers
(`desktop-vX.Y.Z/TransitTrack-Desktop-Setup-X.Y.Z.exe`) and the desktop release
list. Nothing else in the repository can be reached through it. Tablets and the
desktop app still check each file's size and SHA-256 fingerprint before
installing it.

The tablet setup tool downloads FreeKiosk from FreeKiosk's own public GitHub
page, not from this repository, so it is not affected.

## Steps, in this order

1. **Merge the change** that adds the above, so the website serves the files.
2. **Create the read-only key** on GitHub: your picture → Settings → Developer
   settings → Personal access tokens → Fine-grained tokens → Generate new token.
   - Name: `McSween website releases`
   - Expiration: 1 year (set a reminder to renew it)
   - Repository access: Only select repositories → `JahvonM/transittrack`
   - Permissions → Repository permissions → **Contents: Read-only** (Metadata
     read-only is added by itself). Nothing else.
   - Generate, and copy it. It is shown once.
3. **Give it to the website** in Cloudflare: Workers & Pages → `transittrack` →
   Settings → Variables and Secrets → Add → Type **Secret**, name
   `GITHUB_RELEASES_TOKEN`, paste the key → Deploy. Never paste it anywhere else.
   (Without the key the website asks GitHub without signing in, which GitHub
   limits, so the key goes in before desktop apps start asking the website.)
4. **Check** (Claude can do this): the website serves the newest tablet build and
   the desktop release list through the key.
5. **Release desktop 0.3.0** (push the tag `desktop-v0.3.0` on the merged commit).
   The Desktop Windows workflow builds and publishes it. Desktop apps up to 0.2.9
   ask GitHub directly, so they must update to 0.3.0 **while the repository is
   still public**: on each office PC, McSween Transport Desktop → Help → Check for
   updates → Download → Install now. From 0.3.0, updates come from the website.
6. **Choose how build minutes are paid.** Public repositories build for free.
   Private ones include 2,000 minutes a month on GitHub Free, or 3,000 on GitHub
   Team ($4 per user a month). Mac builds (the iPhone app) use minutes faster
   than Linux. Over the last 30 days this repository used about 6,200 Linux, 290
   Mac and 27 Windows minutes, mostly the full test run on each change. Add a
   payment method or a spending limit in GitHub → Settings → Billing and plans
   before switching, or builds stop when the minutes run out.
7. **Switch the repository to private**: the repository → Settings → General →
   Danger Zone → Change repository visibility → Make private.
8. **Check after switching** (Claude can do this): a tablet build and a desktop
   installer still download from the website; the Supabase deploy and the
   Cloudflare website build still run on the next merge (their GitHub apps already
   have access to the repository).

## Undoing it

Making the repository public again restores everything; the website keeps working
either way. Removing the `GITHUB_RELEASES_TOKEN` secret while the repository is
private stops tablet and desktop updates until it is added back.
