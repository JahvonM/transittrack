# Advertisements

McSween Transport's ads. Main admins manage them in **Admin → Advertisements**
(other admins don't see the page; docs/main-admins.md).

## Where an ad shows

Each ad has one or more places, ticked in its form:

| Place | What people see |
| --- | --- |
| Passenger app | A quiet line at the bottom of the signed-in home screen: the picture, the title, the message and **Learn more** when the ad has a link. Passengers can hide it for that visit. |
| Bus tablets | One ad at a time on the boarding screen's side panel and on the passenger information screen. |
| Office TVs | A strip along the bottom of every office display. It steps aside while the office shows a message or a video on the TV. |

A new ad starts on the passenger app and the bus tablets; tick Office TVs to
add it there.

**Who sees it** is Everyone, or one company: then only that company's
passengers, buses and office TVs show it.

## When an ad shows

- **First day** and **last day** are optional, and count in Grenada time. An
  ad with no days shows until it's hidden or deleted. The list says whether
  each ad is Live, Starts on a later day, Ended, or Hidden.
- **Hide** stops an ad everywhere and keeps it; **Show** brings it back.
  **Delete** removes it.

## Taking turns

When more than one ad is live in a place, they take turns in the order on
the list (move one up or down with the arrows). Each shows for its own
**seconds each turn** (5 to 60, 10 to start), then the next. A single ad
just stays.

## Pictures and videos

- A **picture** (JPEG, PNG or WebP, under 8 MB) shows everywhere.
- A **video** (MP4 or WebM, under 25 MB) plays muted, on a loop, on bus tablets
  and office TVs, in place of the picture; the picture shows while it loads.
  The passenger app never plays videos: it shows the picture. Short clips of
  10 to 30 seconds work best: set the seconds each turn to match.
- Videos are stored privately. Tablets and TVs get a fresh link each time they
  check in, so a link copied off a screen stops working within a day.

## Shown and taps

Each ad's card shows how many times it was **shown**, in all and in the last 7
days, and, for the passenger app, how many **taps** (opens of Learn more). Below
that, the same by place.

- **Passenger app:** an ad counts once each time someone's home screen shows
  it, however many turns it takes while they're there, and the server skips
  a repeat from the same person within about 10 minutes. A tap counts each
  Learn more; a second tap within a minute doesn't.
- **Bus tablets and office TVs:** every turn counts, so a screen showing two
  ads for 10 seconds each counts each ad about 180 times an hour. The screen
  keeps its counts and sends them with its next check-in (tablets about every
  30 seconds, TVs about every 15); if that fails they go with the one after.
- Counts are kept per ad, per place and per day (Grenada time), so they stay
  right when two screens send at once. Deleting an ad leaves its old counts
  in the database, unused.

## For developers

- Entity: `Advertisement` (`base44/entities/Advertisement.jsonc`): `placements`,
  `starts_on`, `ends_on`, `seconds`, `video_url` and `company_id` with the
  older `title`, `message`, `image_url`, `link`, `active`, `order`.
- Rules for what an ad may hold and when it serves: `base44/shared/ads.ts`.
- Saves, the list with counts, and the passenger feed: the `ads` function.
  Bus tablets get theirs from `kioskHeartbeat` and office TVs from
  `officeDisplay` `feed`; both take the screen's counts as `ad_views`.
- Counts: table `tt_atomic.ad_count_day` behind the server-only functions
  `tt_ad_count` and `tt_ad_counts`
  (`supabase/migrations/20261229032106_ad_schedule.sql`).
