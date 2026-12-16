# Camera system audit (phase 0)

Branch: `claude/camera-upgrade`. Findings from reading the code at `5e47712`. Nothing here was run on a device, and no bandwidth was measured.

## What exists today
- **Streaming model: one-to-one WebRTC, no media server.** A viewer asks, the tablet (`DirectSupportPeer.kt`) publishes an SDP offer, the browser (`createSupportViewer` in `base44/shared/tabletStreaming.ts`) answers. Signalling goes through the `tabletSupport` and `officeDisplay` Supabase functions. Each viewer is a separate peer connection, so each extra viewer is a separate upload from the bus.
- **DigitalOcean's role: coturn TURN/STUN relay only** (`infra/turn/`, `docs/tablet-remote-support.md`). Short-lived HMAC TURN credentials are minted per session. There is no SFU such as MediaMTX or LiveKit.
- **Video-only by design.** SDP validation rejects audio, data channels and multi-track offers (`validateSupportSdp`). The microphone is therefore not part of the live path today; item 10 of the brief needs new work.
- **Encoding:** `DefaultVideoEncoderFactory(egl, true, true)` on the tablet, so hardware encoding is used where available. No quality profiles, bitrate caps or adaptive settings were found in the Kotlin peer.
- **Recording:** separate direct-recording path (`DirectRecordingPeer.kt`, `tabletRecordings.ts`, `TabletRecordingsViewer.jsx`).
- **Dashboard:** `src/components/admin/fleet/CameraWall.jsx` and `LiveFleetPage.jsx`, plus office displays (`displays/`, `components/display/DisplayCameras.jsx`).

## The 10-minute limit is enforced in several places
It is not a single constant. Removing it means changing all of these together:
- `base44/shared/tabletSupportPolicy.ts`: `SUPPORT_MAX_MS = 10 * 60 * 1000`
- `base44/functions/tabletSupport/entry.ts:55`: session `expires_at` check, ends the session as `expired`
- `base44/functions/officeDisplay/entry.ts:165,310`: `camera_ms: 10 * 60_000`
- `base44/shared/tabletStreaming.ts`: TURN credential expiry is derived from `session.expires_at` (+60 s). Open-ended viewing needs credential renewal, not a long-lived credential.
- UI copy in `TabletRemoteViewer.jsx`, `CameraWall.jsx`, `BusPanel.jsx`, `OfficeDisplaysTab.jsx`, `OfficeDisplayEditor.jsx`, `DisplayCameras.jsx`
- Tests: `security-tests/tablet-streaming.test.js`, `office-display.test.js`, and the e2e specs

## Hard-coded limits that conflict with the brief
- `src/lib/fleetWorkspace.js`: `MAX_LIVE_VIEWS = 4`, `CAMERAS_PER_TABLET = 2`
- `officeDisplay.ts`: `MAX_CAMERAS`, `MAX_DISPLAYS`
- `CameraWall.jsx` text: "Live cameras are a trial until they're tested on a bus."

## Not measured
Mobile data per camera, encoder capability per device (Telpo T10, phones, tablets), DigitalOcean CPU/RAM/bandwidth. None of these can be measured from the repository. They need real devices and the live droplet.

## Key architectural decision needed (blocks most of the brief)
The brief asks for one upstream per camera shared by many viewers, 25+ tile walls and fleet growth. That is not possible with one-to-one WebRTC: N viewers means N uploads per bus, and a wall of M buses means M peer connections in one browser plus M TURN allocations.

Options:
1. **Add an SFU on the existing droplet** (MediaMTX is light; LiveKit is heavier). Tablets publish once, viewers subscribe. Needs droplet capacity checks, and possibly an upgrade (requires approval).
2. **Stay one-to-one**, and add quality profiles, data policy and the wall UI on top. Lowest risk and cost, but extra viewers still multiply the bus's data use, so the wall stays small.
