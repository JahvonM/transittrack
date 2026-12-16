# Camera system upgrade: final report

Branch: `claude/camera-upgrade`. Nothing here has been deployed to production, and nothing has been tested on a real bus.

## What was built

| Area | State |
|---|---|
| No fixed 10-minute limit | Done. Views are leases renewed every 2 minutes by the viewer (office displays: renewed while the display polls). Authorization is re-checked on every renewal. |
| Auto-reconnect | Done for cameras (5, 10, 20, 40, then 60 s). Server refusals stop retries. Views refresh themselves at 50 min, before the 1-hour relay credential expires. |
| On-demand streams stop with the last viewer | Done (session ends when the viewer leaves; tablet follows the server lease). |
| Quality profiles (6) and per-view quality | Done. Default Ultra Eco; enlarged tiles raise to Standard; data allowance can lower it. |
| Compression on the device | Done in code (bitrate and frame-rate caps, capture format). Android side not compiled here. |
| Fleet camera wall | Done: layouts 2x2 to 5x5, favourites, filters, map, enlarge, cycling, full screen, snapshot mode (always labelled with its age, never "live"), network and picture details on each tile. |
| Multi-monitor | Done: `?monitor=1` window; auto-start only there. Not tried on a real second screen. |
| Data limits | Done: 20 GB default, steps at 70/80/90/100%, plans per fleet, company or vehicle. Essential services are not touched. Camera views are what get reduced or refused. |
| Data dashboard | Done: measured vs estimated vs carrier-reported, shown separately. |
| Android data measurement | Written, not compiled or run on a tablet. |
| Recording | Protected clips capped at 60% of the store; transfers pin instead of protecting. Loop recording already existed. |
| Audio | Optional, off by default (`TT_CAMERA_AUDIO=true`), main admins only, per view, logged, shown on the tablet. Android part not compiled. |
| Security | Admins only see their own operator. New tables are server-only. Plan changes and listening are audited. |

## Not done

- **Media server on DigitalOcean.** Left out by your decision. Today each viewer is its own upload from the tablet. This is the biggest remaining data saver when several people watch one bus.
- **DigitalOcean bandwidth feed.** Needs a read-only token.
- **Automatic Wi-Fi upload of recordings.** Needs storage and a retention decision. The office still pulls clips on request.
- **Real-device and bus testing, the 8-hour soak test, a real second monitor.** Must be done on your hardware.
- **Confirmation that the two new database tables were applied** in Supabase.

## Verified here

Unit 2,235 tests, security 254, lint, production build and the fleet-workspace browser tests all pass. The Android counting and clip-store logic ran under JUnit (13 + 8 tests). The rest of the Android code (`DirectSupportPeer.kt`, `TabletSupportPlugin.kt`, `TabletDataUsage.kt`, `TabletRecordings.kt`, `RearDashcamService.kt`) has not been compiled because there is no Android SDK here.

## Data savings: no measurement exists yet

No savings have been measured. These are the encoder ceilings in the profiles, not measurements, and real use is usually lower:

| Profile | Ceiling | About per camera-hour |
|---|---|---|
| Extreme Eco | 30 kbps | 13 MB |
| Ultra Eco (default) | 50 kbps | 23 MB |
| Eco | 100 kbps | 45 MB |
| Standard | 300 kbps | 135 MB |
| High | 1,000 kbps | 450 MB |
| HD | 2,000 kbps | 900 MB |

To get real numbers: install the update on two buses, run the same route with the old and new app, and compare the dashboard's measured figures with the carrier's.

## Before production

1. Build the Android app and install on one test tablet. Check: camera view, Stop button, reconnect after a network drop, data counters appear in the dashboard, a clip transfer.
2. Confirm the migrations in Supabase.
3. Run one bus for a full shift on the default profile, then compare with the carrier's bill.
4. Decide on audio (leave off unless you have a legal basis and passenger notice) and review the privacy page wording.
5. Then the media server and Wi-Fi upload, if you want them.
