# Office displays

Office monitors and TVs that show a read-only view of the fleet: a map, today's
jobs, maintenance, and (when an administrator starts them) bus back cameras.
Set up in **Admin → Office displays**.

A display is its own screen, not a mirror of an administrator's work. It never
uses anyone's sign-in, and it receives only what its settings allow, decided on
the server (`base44/functions/officeDisplay`, rules in
`base44/shared/officeDisplay.ts`).

Screenshots below come from the automated tests with sample data. The map in them
is the basic fallback map because test runs have no map tiles; on a normal
computer the 3D map is shown.

## Two kinds of display

| | Monitor or TV on this computer | Paired screen |
|---|---|---|
| What | A TV or second monitor plugged into the office PC | Another computer, or a TV's own web browser |
| Needs | McSween Transport Desktop for Windows (0.2.8 or later) | A modern browser |
| Access | Two hours, renewed every 20 minutes while an administrator is signed in to the desktop app | 30 days, renewed to a full 30 each time the screen updates once less than half is left; ends when revoked, paired again, or the approving administrator loses their role. A screen that is off for over 30 days must be paired again |
| Ends when | The window closes, the main window closes, you sign out, or you lose administrator access | Revoked, deleted, paired to another screen, or the approving administrator loses administrator access |

## Set up a TV on the office computer

1. Connect the TV (HDMI or DisplayPort).
2. Press **Windows + P** and choose **Extend**. Duplicate would show your own work
   on the TV. The app never changes Windows display settings.
3. In McSween Transport Desktop open **Devices → Office displays** (or Admin →
   Office displays), choose **Add display**, keep **A monitor or TV on this
   computer**, pick a layout and companies, and save.
4. Under **Monitor**, choose the TV (the app suggests the screen that isn't your
   main one) and select **Open**. The display opens full screen on the TV.

![Admin → Office displays](office-displays/admin-office-displays.png)

On the display window: **F11** switches full screen, **Esc** leaves it, **F5**
reloads. From the settings page: Open / Move to this monitor, Full screen,
Refresh, Close. The app remembers each display's monitor and position. If the TV
is unplugged the window moves to a screen that is still connected, and moves back
when the TV returns. Only one window per display can be open; opening it again
moves or refreshes the existing one.

## Pair another computer or a TV browser

1. Add a display and choose **Another computer or a TV browser**.
2. On the screen, open **app.mcsweenstransport.com/display/pair**. It shows a
   6-character code that works once, for 10 minutes.
3. Enter the code in the **Pair a screen** box that opens after saving (or the
   display's **Pair a screen** button).

![Pairing code on the screen](office-displays/pair-code.png)

Pairing never starts cameras. **Revoke access** blanks the screen straight away.
Pairing a different screen to the same display replaces the old one.

## Layouts

**Fleet overview**: map, buses live / last known, jobs under way, jobs past
their time and not started, and alerts (SOS, shift open without live location,
driver tablet not checking in, low tablet battery). On-board counts appear only
where a boarding tablet is reporting, the same rule as Admin → Fleet workspace.

![Fleet overview](office-displays/fleet-1080p.png)

**Dispatch board**: today's jobs past their time and not started, under way, next
up; exceptions recorded today; jobs done today.

![Dispatch board](office-displays/dispatch-1080p.png)

**Maintenance board**: open faults by severity, service due or overdue, failed
inspections in the last 7 days, buses out of service.

![Maintenance board](office-displays/maintenance-1080p.png)

**Cameras + map**: the map beside up to four bus back cameras.

![Cameras + map](office-displays/cameras-waiting.png)

Rotation can switch between Fleet, Dispatch and Maintenance every 30 s to 5 min.
Cameras never rotate in. On the display, Space pauses rotation and the arrow keys
step through; a Pause button appears when the mouse moves.

Appearance per display: Dark or Light, Normal / Large / Extra large text,
Comfortable or Compact. Layouts scale with the screen (1080p, 4K, Windows scaling
at 100–150%) and never scroll; when a list doesn't fit it says "+N more not
shown".

![Light theme, extra-large text](office-displays/maintenance-light-xlarge.png)

## The iPad remote

Admin → Office displays on the iPad shows a remote for each screen: tap a
layout tile to show it straight away, or use the buttons under the tiles.

| Button | What the TV does |
|---|---|
| Back / Next | Steps through the screens (Fleet, Calendar, Bookings, Staff, Drivers, Clock, Report, Dispatch, Maintenance, Notes, To-do; Cameras only where the display has cameras). Picking a screen stops rotation and the timetable; the Auto tile turns the timetable back on. |
| Scenes: Opening / Busy day / Closing | One tap for part of the day: **Opening** shows the morning briefing, **Busy day** takes turns between Dispatch, Pickups, Fleet and Calendar (60 s each), **Closing** shows the day report. |
| Playback and volume pad (wall iPad: **Remote** section) | Play/pause, previous, next, rewind, fast-forward, volume up/down and mute, pressed on the TV through its media keys, so they work inside YouTube, music and other apps. Needs the McSween TV app (a copy built after this was added). The TV app checks every second for two minutes after a press, otherwise every 4 s, so allow about a second. **Arrow keys and OK inside another app can't be pressed**: Android doesn't let one app do that. Use the TV's own remote for menus. |
| Airport boards (wall iPad **Remote**, and Admin → Office displays → Live airport boards) | **Show on TV** opens Flightradar24, FlightAware or FlightStats full screen in the McSween TV app's own web view (their sites refuse to be framed inside the office screen). Back on the TV remote closes it; it also closes itself after 2 hours and reloads every 2 minutes. The app holds the addresses; the iPad sends only the board's id. |
| YouTube link → **Show it** | Full screen (default), **Sound only** (plays unseen while the map stays up), **Small corner** (a small window over the screen) or **Behind the screens** (the video fills the screen and the panels turn see-through; the map itself stays solid). Sound needs the McSween TV app; a browser plays muted. |
| Alerts over YouTube (wall iPad **Home** → Quick controls) | For 4 hours (or until turned off) the McSween TV app floats a small panel in the top-right corner over other apps, with late buses, buses out, bookings waiting and services due. It never takes focus or touches, so the TV remote keeps working the other app. It checks every 30 s, and hides itself when the office screen is showing. Needs the "Display over other apps" permission the app already asks for, and a TV app built after this was added. |
| Low stock tile | Workshop parts at or under their minimum (set the minimum on the part), empty ones first, with bin and supplier. Prices are never sent. |
| Refresh TV | Reloads the page on the TV once, within about 15 s. |
| Show on TV | The McSween TV app comes back to the front, even if someone opened YouTube or another input app on the TV. Only for a TV running the McSween TV app (below). |
| TV home | The McSween TV app leaves the office screen for the TV's home screen, like the Home button on the TV's own remote. |
| Screen off / Turn screen on | Blanks the TV (it receives nothing but its own name) and brings it back. |
| Speak | Tap and say what you want: "show the cameras", "next screen", "go back", "refresh", "open the app", "go home", "turn the screen off", "turn it back on". Safari turns the speech into text; the words are matched on the iPad and nothing else is sent anywhere. |

Refresh TV, Show on TV and TV home are one-off commands: the TV runs each one
once, and ignores one that is more than 2 minutes old (for example if the TV
was off).

**How fast**: a tap on the iPad reaches the screen in about 1–2 seconds. After
each change the server nudges the screen's own live channel (Supabase Realtime,
a public broadcast topic named from the screen's credential and sent only to
that screen); the nudge carries nothing, and the screen then fetches its feed as
usual. At most one nudge-triggered check every 1.5 s. If the live channel can't
be reached, the screen still checks every 15 s. Show on TV while the McSween TV
app is in the background takes up to about 4 s.

**A full remote on the iPad** (Home, Back, arrows, volume and typing in any TV
app): an iPad can't act as a Bluetooth remote, but the free Google TV app (its
Remote button) or another Android TV remote app works over Wi-Fi when the iPad
and TV are on the same network.

## Wall iPad remote

An iPad fixed on the wall by the TV can be **only** that TV's remote: the whole
screen is the remote, with no sign-in, no menus and no way into the rest of the
app.

**Set it up (once):**

1. On the wall iPad open **app.mcsweenstransport.com/tv-remote** in Safari and
   immediately Share → **Add to Home Screen** (it is named **TV Remote** and
   opens straight to the remote, never the main app). Then **open it from that
   icon**: an iPad Home Screen app keeps its own storage, apart from Safari, so
   the pairing must happen inside the icon. It shows a 6-character code.
2. On a computer or phone signed in as the main admin: Admin → Office displays →
   find the TV → **Pair a wall iPad**, and enter the code.
3. On the wall iPad turn on **Guided Access** (Settings → Accessibility → Guided
   Access; triple-click the side/home button to start it) so nobody can leave
   the remote. Keep the iPad on its charger; the page keeps the screen awake
   where Safari allows.

**What it can do**: every remote button (tiles, Back/Next, Take turns, Message,
Refresh TV, Show on TV, TV home, Screen off/on, Speak), add/tick/delete notes and
to-dos, and it shows the alerts. It can't start the bus cameras, change settings,
pair or remove screens, or see any other screen. Remove it any time with
**Remove wall remote** on the display's card; pairing another iPad replaces it.
It stays paired for 90 days from its last use, and stops working if the admin
who paired it is no longer an administrator.

**How it's protected**: the iPad holds its own credential (only a hash is
stored), separate from the TV's. The server accepts it only for the wall
actions above (`officeDisplay` `wall_state`, `show`, `command`, `blank`,
`rotation`, `message`, `notes_add/update/delete`) and always for its own screen,
whatever the request says; 90 taps a minute at most.

## Take turns, messages, office hours, the pickups board and alerts

- **Take turns** (remote): pick two or more screens and how long each stays up
  (30 s, 1 min, 2 min). Any screen except the cameras can take part. Tapping a
  single tile stops taking turns.
- **Message** (remote, or say "message: bus 4 is running late"): shown big across
  the TV for 5 minutes, 15 minutes or an hour, then gone. **Take it down** ends it
  early. Plain text, up to 160 characters.
- **Office hours** (Admin → Office displays → Change): days and on/off times.
  Outside them the TV shows nothing (like Screen off) and comes back by itself.
  **Turn screen on** outside the hours keeps it on until the hours next start;
  Screen off hands it back to the hours. The remote says when it comes back.
- **Pickups** (new screen): the next pickup big, with a countdown, then the rest of
  the next 12 hours: jobs (time, client, where from, bus, driver, status) and the
  staff schedule's shift pickups (time, shift, workplace, bus, how many people).
  No addresses, phone numbers or passenger names.
- **Alerts** (the strip across the top of the TV and on the wall iPad) now also
  name buses with a service **overdue** and buses that **failed an inspection**
  in the last week, as well as late jobs, buses out of service and waiting
  booking requests. Off with the display's Alerts setting.

## Office tools

**New screens** (tiles on both remotes, in the editor, in rotation and the
timetable):

| Screen | What it shows | Where the data comes from |
|---|---|---|
| Briefing | The date, first pickup, jobs, guests, buses working, drivers in, open to-dos, what needs attention, today's birthdays and notices | Today's jobs, driver shifts, alerts, dates |
| Check-ins | Each driver with a job or shift today: In (since, bus), Not in yet (job within 30 min and no shift started), Expected, Finished; buses in service with no driver | Driver shifts started on the bus tablet or the driver's phone; jobs' drivers |
| Week ahead | The next 7 days: jobs and guests per day, the first few jobs, birthdays and holidays; services and documents due this week | Jobs, dates, documents, maintenance |
| Scoreboard | This month: jobs done, guests, % of pickups on time (arrived by 5 min after the time), cancelled; busiest buses and (with names on) drivers | Completed jobs this month |
| Notices | Today's birthdays/notices/holidays big, then the next 30 days | Dates (wall iPad → Notes → Dates) and public holidays from the staff schedule |
| Due soon | Driver documents expired or expiring in 30 days; bus services due/overdue | Driver documents' expiry dates, maintenance schedules |
| Fuel | Per bus over 30 days: litres, cost, km and litres per 100 km; a bus 20% above the fleet average is flagged | Fuel logged on the wall iPad, or by drivers from the driver tablet or their phone (Trip details → Log fuel), with the odometer |

**Morning briefing** (editor → Morning briefing: off, 15 min, 30 min, 1 hour):
from the office hours' start time (on open days, if office hours are on) the TV
shows the Briefing for that long, then its usual screens.

**Late buses**: a job 10+ minutes past its time and not started flashes in red
across the TV once (20 seconds), stays first in the alerts strip, and shows on
the wall iPad with a **Call** button for the driver (the phone saved on the
driver's profile; phone numbers are only sent to the wall iPad, never the TV).

**Read alerts aloud** (editor): the TV says new messages, welcomes and late
buses. In the McSween TV app it uses the TV's own text-to-speech; in a browser,
the browser's voice. Needs the TV's sound on. Things already showing when the
screen starts aren't repeated.

**Visitor welcome** (remote → Message → Welcome a visitor): a full-screen
"Welcome, the Coyaba Resort team" with the company logo, for an hour by default.

**Wall iPad, Office panel** (beside the remote): **Notes** (to-do, notes and
**Dates**: birthdays and notices, optionally every year), **Jobs** (today's jobs
not yet done: assign a bus and driver of that job's company, or mark it done;
booking requests waiting are listed, accepted in Admin → Bookings because that
sets the price and emails the customer), **Buses** (tap for driver, phone, job,
speed and last position), **Message drivers** (to one bus or every bus in
service; it goes to that bus's dispatch chat on the driver tablet), **Fuel**
(bus, litres, cost, odometer; a higher odometer moves the bus's mileage on) and
**Parts** (find a part, say how many and which bus it went on, and what for:
it comes off the stock and is kept as a `PartUse` record; **Undo** on the list
of recent uses puts it back; it can't take more than is on the shelf).
All of these are wall actions (`drivers_message`, `job_assign`, `job_done`,
`fuel_add`, `part_use`, `part_use_undo`, `tv_key`, `tv_overlay`), checked on the server against the screen's companies and buses.

The wall iPad is laid out like a smart-home app: a bar along the bottom with
**Home** (what the TV shows now, Back/Next, screen on/off, scenes, quick
controls), **Screens** (every screen, grouped: Operations, People, Workshop,
Reports, Office), **Remote** (playback pad, apps, YouTube link, message, airport
boards) and **Office** (notes, jobs, buses, drivers, fuel, parts). It is laid
out for the 9.7-inch iPad, upright or sideways.

## McSween TV app (Android TV)

An Android TV can run the office screen as its own app instead of a browser
tab. It appears on the TV's home row as **McSween TV**, fills the screen, keeps
the TV awake, opens by itself when the TV is turned on, and listens for the
iPad's **Show on TV**. It has no camera, microphone, location or Bluetooth
access; it only shows app.mcsweenstransport.com/display.

**Install it (once, about 5 minutes, with the TV remote):**

1. On the TV open the **Google Play Store**, search for **Downloader** (by
   AFTVnews) and install it.
2. Open Downloader. When it asks, allow it to access files.
3. In the address box type **mcsweenstransport.com/tv** and press **Go**.
4. Android asks whether Downloader may install apps: choose **Settings**, turn
   on **Allow from this source**, press Back, then **Install**. (No Developer
   options are needed.)
5. Press **Open**. McSween TV shows a 6-character code: on the iPad add a
   display, choose **Another computer or a TV browser**, save, and enter the code.
6. The TV then shows **So this app opens by itself when the TV turns on** with an
   **Open the setting** button: press it and allow **Display over other apps**
   for McSween TV. Without it the app still works, but you open it yourself
   after turning the TV on, and Show on TV can't bring it forward.
7. Back in Downloader you can delete the downloaded file when it offers.

**Updates**: every change to the app on `main` builds a new copy
(`.github/workflows/tv-app.yml`) and replaces the file behind
mcsweenstransport.com/tv. Most changes are to the website, which the app loads
fresh, so the TV usually needs nothing. When the app itself changes, repeat
steps 2–4; it installs over the old copy and keeps its pairing.

**How Show on TV works**: while the app is in the background, a small service
asks the server every 4 s whether the iPad sent Show on TV (`officeDisplay`
`remote`, with the screen's own credential, counted in the screen's 40-a-minute
limit). While the office screen is showing it makes no calls: the page hears
the iPad itself. Android lets a background app come to the front only with Display over
other apps allowed. The TV shows a quiet "Listening for the iPad remote"
notification while that service runs.

## McSween home screen, apps and YouTube (McSween TV app)

**Home screen** (`/tv-home`): a big **Office screen** tile, **TV settings**, **Get
apps** (Play Store), then the TV's apps on shelves: **Watch** (YouTube, Prime
Video, Netflix, Apple TV…), **Music** (YouTube Music, Spotify, Amazon Music…),
**Play from your phone** (AirPlay receivers) and **All apps**. Arrow keys on the
TV remote move between tiles; OK opens one. An empty shelf says which app to get.

- The McSween TV app can be the TV's home screen: press Home on the TV remote;
  if the TV asks which app to use, choose **McSween TV** and **Always**. Some TVs
  don't let you choose; then the app still opens when the TV turns on, and the
  iPad's **TV home** shows this screen.
- At power-on the office screen shows; Home shows this home screen.

**From the iPad remote**:
- **Open on the TV**: one button per app the TV has (it reports names and
  package ids only, `officeDisplay` `tv_apps`). Works even while another app is
  showing (needs Display over other apps). Voice: "open YouTube", "play Spotify".
- **YouTube**: paste a YouTube or YouTube Music link (a song, playlist or video);
  it plays over the office screen for 1–8 hours, with sound in the McSween TV
  app (a browser starts it muted). **Stop the video** ends it. Only the video or
  playlist id is kept.
- Choosing a screen, a message, a video or Take turns also brings the McSween TV
  app back if someone left it for YouTube or another app.

**Music from a phone**: iPhone (Apple Music, anything): install an AirPlay
receiver on the TV from the Play Store (AirPlay Server, AirScreen or AirBack);
it shows under Play from your phone. On the iPhone open Control Centre → AirPlay
(or the AirPlay button in Apple Music) and pick the TV. Android phone: the cast
button in YouTube Music or Spotify (if the TV has Chromecast built in), or
Spotify Connect from the Spotify app on the TV. Apple Music has no Android TV
app; AirPlay from the iPhone is the way. Films from Netflix, Apple TV+ or
Disney+ can't be AirPlayed (they block it); use their TV apps.

## What a display is sent

Never: phone numbers, home or pickup addresses, signatures, notes, prices, card
numbers, PINs, entry codes, company access codes, Wi-Fi details, emails, or
passenger photos. Boardings arrive only as a count per bus, never who.

By setting: driver names (on by default), client names (on), guest and
passenger names (off by default; turn on only where only staff can see the
screen). A blanked screen receives nothing but its own name.

Nothing is invented: no ETAs, delays or occupancy estimates. "Past its time,
not started" is a fact from the job's scheduled time and status.

## Cameras

- Choose up to four driver tablets in the display's settings. This starts nothing.
- **Start viewing (10 min)** on the display's card starts the views. They use the
  existing direct viewing (Admin → Fleet uses the same), video only, muted.
- Each view ends after 10 minutes on the server and on the tablet, even if the
  screen keeps asking. The panel then says **Viewing session ended**; the map and
  everything else stay.
- Nothing restarts a view by itself: not a reconnect, a reload, rotation or an app
  restart. A reloaded screen can't pick a view back up; an administrator starts a
  new one.
- Views stop when the display is blanked, revoked, closed, deleted, its layout or
  buses change, or the administrator who started them loses access.
- Every start, viewer connection and stop is in the audit log. Nothing is recorded.

## When the connection drops

The screen keeps the last update with a warning ("Not updating. Showing the last
update from 3:41 PM; reconnecting"), retries (5 s, 10 s, 20 s, 30 s, then every
minute) and checks again straight away when the computer wakes or comes back
online. After 15 minutes without an update it hides everything and says
"Connection lost" until it reconnects.

![Not updating warning](office-displays/not-updating.png)

## Compatibility

- Tested automatically in Chromium at 1920×1080, 3840×2160 and 1280×720 (a 1080p
  screen at 150% scaling). See "Testing" for what that does and doesn't cover.
- Paired screens: up-to-date Chrome, Edge and Firefox on a computer should work.
  Smart-TV browsers vary a lot and haven't been tested. Many lack the 3D map
  (they get the basic map) or live video. If a TV struggles, plug it into a small
  computer and use a monitor display instead. There is no claim that every TV works.

## Testing

Automated (simulated: no real monitors, TVs or tablets):

| Suite | What it covers |
|---|---|
| `security-tests/office-display.test.js` (24) | Admin-only management; a display credential can't call admin actions; credentials stored only as hashes; refused when unknown, closed, revoked, expired or the issuer lost access; what a feed contains and leaves out; blanking; partial failures; pairing (single use, expiry, rate limit, re-pairing); cameras (explicit start, own display only, no resume, 10-minute server expiry, stops on blank/revoke/close/layout change/lost access, busy camera refused) |
| `src/lib/__tests__/officeDisplay.test.js` (11), `officeDisplayDesktop.test.js` (2) | Screen scaling, connection states, retry back-off, rotation rules, stored credential, fleet rows and alerts, dispatch columns; the desktop app renews display windows and closes only those whose access is gone |
| `e2e/office-display.spec.js` (13) | Pairing in a browser, all four layouts at 1080p, 4K and 150% scaling with no cut-off rows, rotation and pause, stopping updates / hiding after 15 min / recovering, access ending, blanking, camera panels, the Windows bridge, light theme and extra-large text |
| `e2e/office-displays-admin.spec.js` (4) | Every button on Admin → Office displays: add, validation, open on a chosen monitor, full screen, refresh, close, pair (wrong and right code), revoke, start and stop cameras, blank, change, delete, phone width |
| `security-tests/office-display.test.js` → "the wall iPad remote" (4), "office hours, the pickups board and alerts" (3), `officeDisplayHours.test.js` (6), `e2e/wall-remote.spec.js` (3) | Pairing with its own codes, only its own screen and only wall actions (no cameras, settings or other screens), notes/rotation/messages, removal and re-pairing, nudges; office hours incl. overnight and turning on by hand; pickups without addresses; overdue service and failed inspection alerts; the wall page end to end |
| `security-tests/office-display.test.js` → "the iPad remote and the McSween TV app", `src/lib/__tests__/tvVoice.test.js` (5), `TvRemotePolicyTest` (Android, 3), `cloudflareWorker.test.js` → "the McSween TV app download" (3) | Back/Next stepping and wrap-around, Refresh and Show on TV delivered once and ignored after 2 minutes, admin-only commands, what a TV can ask; spoken phrases to actions; when the TV app comes to the front; the /tv download |
| `desktop/displays.test.cjs` (8) + `desktop/main.test.cjs` | Isolated display windows (own in-memory session, sandboxed, locked to /display, no permissions), credential only to its own window, no duplicates, closing ends camera views first, monitor unplugged and back, resolution change, only the main window can control displays |

### Manual checklist (real hardware)

None of these have been checked on real hardware yet. Each needs doing on the
office PC after the merge.

| Check | Simulated result | Real hardware |
|---|---|---|
| Add, rename, change, open, full screen, refresh, close | Passed | Not yet checked |
| Layout changes and company/bus limits show on the TV within 15 s | Passed | Not yet checked |
| One monitor (display opens over the main window) | Not simulated | Not yet checked |
| Two monitors: display opens on the TV, main window stays usable | Passed (fake screens) | Not yet checked |
| Two display windows on two TVs | Passed (fake screens) | Not yet checked |
| Unplug the TV, plug it back in | Passed (fake screens) | Not yet checked |
| Change the TV's resolution or Windows scaling | Passed (fake screens) | Not yet checked |
| Navigate the main window while a display stays open | Not simulated | Not yet checked |
| Minimize, restore; sleep and wake the PC | Partly (wake recheck) | Not yet checked |
| Restart the app (displays close; reopen from settings) | Not simulated | Not yet checked |
| Unplug the network, plug it back | Passed (browser) | Not yet checked |
| No buses, stale GPS, server errors | Passed | Not yet checked |
| Camera: starts, plays muted, ends at 10 minutes, "Viewing session ended" | Server and panels passed; no live video in tests | Not yet checked (needs a driver tablet with direct viewing) |
| Camera: start again after it ends | Passed (server) | Not yet checked |
| Sign out: display windows close | Passed (unit) | Not yet checked |
| Revoke a paired screen while it's showing | Passed | Not yet checked |
| Pairing code expiry, wrong code, too many codes | Passed | Not yet checked |
| A TV's own browser pairs and shows a layout | Not simulated | Not yet checked |
| Leave a display running overnight: no growing memory, one request per 15 s | Not simulated | Not yet checked (Task Manager → memory) |
| iPad remote: Back, Next, Refresh TV, TV home, Screen off/on, Speak | Passed (browser) | Not yet checked |
| Office tools screens on the real TV (briefing, check-ins, week, scoreboard, notices, due soon, fuel) | Passed (browser, made-up data) | Not yet checked |
| McSween home screen as the TV's Home; apps open from it and from the iPad | Not simulated (needs the TV) | Not yet checked |
| YouTube link from the iPad plays with sound in the TV app | Browser (muted) | Not yet checked |
| Late bus flashes and is spoken in the McSween TV app | Flash passed (browser); speech not simulated | Not yet checked |
| Wall iPad: assign, done, message drivers reach the tablet, fuel | Passed (browser + server tests) | Not yet checked |
| Wall iPad: pair with a code, Guided Access, controls the TV, notes | Passed (browser) | Not yet checked |
| Office hours: TV goes dark at closing and comes back in the morning | Server tests | Not yet checked |
| Message from the wall iPad shows big on the TV and disappears | Passed (browser) | Not yet checked |
| A tap on the iPad shows on the TV within about 2 s | Live channel checked against the real project (0.3 s) | Not yet checked |
| McSween TV: installs from mcsweenstransport.com/tv with Downloader, pairs, fills the screen | Build checks only | Not yet checked |
| McSween TV: opens by itself after the TV is turned off at the wall and back on | Not simulated | Not yet checked |
| McSween TV: Show on TV brings it forward from YouTube / another input | Not simulated | Not yet checked |
| Main admin pages, NFC, kiosk flows still work | Route smoke test passed for every admin page | Not yet checked |

## Rollback

- **Before the merge**: close the pull request. Nothing is live.
- **After the merge, web and server**: on GitHub open the merged pull request and
  choose **Revert**, then merge the revert. The website goes back within a few
  minutes. The `officeDisplay` function stays on Supabase but nothing calls it;
  removing it (Supabase → Edge Functions) is your call. The two new tables
  (`office_display`, `office_display_pairing`) and the new `display_id` column on
  camera sessions are harmless if left; to remove them later, ask for a cleanup
  migration rather than dropping them by hand.
- **Displays already set up**: revoke or delete them first so screens go blank
  straight away; after a revert they stop updating and hide their content within
  15 minutes.
- **Desktop app**: reinstall 0.2.7 from GitHub Releases (Desktop Windows). Your
  sign-in and settings are kept.
- **McSween TV app**: uninstall it on the TV (Settings → Apps → McSween TV →
  Uninstall) or just stop opening it; the screen can go back to the TV's
  browser at app.mcsweenstransport.com/display/pair.
- **Wall iPad remote**: Remove wall remote on the display's card; the iPad
  stops working at once. Office hours: turn them off in Change.
