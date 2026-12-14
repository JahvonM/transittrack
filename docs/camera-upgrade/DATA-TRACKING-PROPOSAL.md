# Mobile data tracking (approved, built)

Status: approved. The two tables, the `vehicleData` function, server-side limits and the Data usage dashboard are built. Still to do: the tablet reporting its own measured bytes (Android), and a read-only DigitalOcean bandwidth feed. Until tablets report, camera use is an estimate from how long views ran, and the dashboard says so.

Original proposal below.

Nothing in this folder is applied. Files in `supabase/migrations/` are applied to the Supabase project automatically when they reach GitHub, so these two entity schemas are kept in `docs/camera-upgrade/proposed/` until you approve them.

## What it adds
- `VehicleDataPlan`: per fleet, company or vehicle allowance, restriction percentages, billing day and camera profile. The most specific row wins. With no rows, the built-in defaults apply (20 GB, 70/80/90/100%), as coded in `base44/shared/dataPolicy.ts`.
- `VehicleDataUsage`: one row per vehicle per day with measured camera, audio and other app bytes, plus an optional, separate carrier-reported figure.

## If you approve
1. Move both files to `base44/entities/`, set the operator field convention to match the other entities, then run `node tools/supabase/gen-schema.mjs --name vehicle_data` and `node tools/data-model.mjs`.
2. Add access rules (`base44/functions/entityAccess`): company admins read and edit only their own company; main admins see all; tablets can write only their own vehicle's usage through a server function, never directly.
3. Add the server function that receives usage reports from the tablet and returns the current restriction.
4. Tablet: count bytes sent per category (WebRTC sender stats for camera and audio) and report every few minutes, queued so a bad signal loses nothing. Enforce the returned restriction locally; essential traffic is never blocked.
5. Admin dashboard: daily and monthly use, remaining allowance, camera and audio share, end-of-month estimate, and the current restriction, per vehicle, company and fleet. DigitalOcean bandwidth needs its own read-only API token, which would be requested separately.

## Honest limits
- Measured figures count only what the app itself sends. They cannot see other apps, system updates or carrier overhead, so they will be lower than the carrier's number. The dashboard must say so.
- Enforcement on the tablet depends on the tablet reporting. A tablet that is off or has no signal cannot be limited remotely.
